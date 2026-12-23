// Gateway JWT verification is replaced by a scoped bearer key, checked inside the transaction.
export async function handle(req: Request) {
  const reply = (status: number, data: unknown) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  const token = req.headers
    .get("authorization")
    ?.match(/^Bearer (hpella_[0-9a-f]{64})$/)?.[1];
  if (!token) return reply(401, { error: "Access denied." });
  if (!req.body || Number(req.headers.get("content-length")) > 32768)
    return reply(400, { error: "Invalid body." });
  let body;
  try {
    let size = 0,
      raw = "";
    const decoder = new TextDecoder();
    const reader = req.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32768) {
        await reader.cancel();
        return reply(413, { error: "Request too large." });
      }
      raw += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(raw + decoder.decode());
  } catch {
    return reply(400, { error: "Invalid JSON." });
  }
  try {
    const digest_hex = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const response = await fetch(
      Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/hp_ella_api",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          apikey: secret,
          Authorization: "Bearer " + secret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ digest_hex, body }),
      },
    );
    const data = await response.json();
    if (response.ok) return reply(200, data);
    if (data.code === "P0001")
      return reply(data.message === "Access denied." ? 401 : 409, {
        error: data.message,
      });
    if (data.code?.startsWith("22"))
      return reply(400, { error: "Check IDs, times and dates." });
  } catch {
    /* Never log tokens, schedule contents or raw database errors. */
  }
  return reply(503, { error: "Check the schedule before retrying." });
}
Deno.serve(handle);
