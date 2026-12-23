import assert from "node:assert/strict";
import { createHash } from "node:crypto";
let serve;
globalThis.Deno = {
  serve: (fn) => (serve = fn),
  env: {
    get: (name) =>
      name === "SUPABASE_URL" ? "https://test.invalid" : "service",
  },
};
await import("../supabase/functions/ella-schedule/index.ts");
const key = "hpella_" + "0".repeat(64);
const req = (token = key, body = '{"action":"read"}') =>
  serve(
    new Request("https://example.com", {
      method: "POST",
      body,
      headers: { Authorization: "Bearer " + token },
    }),
  );
assert.equal((await req("wrong")).status, 401);
assert.equal((await req(key, "bad")).status, 400);
assert.equal((await req(key, "a".repeat(33000))).status, 413);
globalThis.fetch = async (url, opt) => {
  assert.equal(url, "https://test.invalid/rest/v1/rpc/hp_ella_api");
  assert.deepEqual(JSON.parse(opt.body), {
    body: { action: "read" },
    digest_hex: createHash("sha256").update(key).digest("hex"),
  });
  return Response.json({ mode: "read" });
};
assert.deepEqual(await (await req()).json(), { mode: "read" });
globalThis.fetch = async () =>
  Response.json({ code: "P0001", message: "Access denied." }, { status: 400 });
assert.equal((await req()).status, 401);
console.log("Endpoint validation passed");
