import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../integrations/hp-crew/index.js";
const dir = mkdtempSync(join(tmpdir(), "hp-test-"));
process.env.HOME = dir;
try {
  let factory;
  plugin.register({ registerTool: (f) => (factory = f) });
  assert.equal(factory({ senderIsOwner: false }), null);
  assert.equal(
    factory({ senderIsOwner: true, sessionKey: "agent:main:chat:group:10" }),
    null,
  );
  const owner = { senderIsOwner: true, agentId: "main" };
  const [read, write] = factory(owner);
  assert.match((await read.execute("1", {})).details.error, /setup/);
  const key = "hpella_" + "0".repeat(64);
  mkdirSync(join(dir, ".hp-crew"));
  writeFileSync(
    join(dir, ".hp-crew", "ella.json"),
    JSON.stringify({ key, agent: "main" }),
  );
  assert.match(
    (await factory({ ...owner, agentId: "other" })[0].execute("1", {})).details
      .error,
    /setup/,
  );
  let request;
  globalThis.fetch = async (url, opt) => {
    assert.equal(new URL(url).hostname, "imxaxbkjpmwqfrqofkko.supabase.co");
    assert.equal(opt.headers.Authorization, "Bearer " + key);
    request = JSON.parse(opt.body);
    return Response.json({ status: "pending" });
  };
  await read.execute("1", { action: "change" });
  assert.equal(request.action, "read");
  assert.equal(
    (await write.execute("2", { changes: [] })).details.status,
    "pending",
  );
  assert.equal(request.action, "change");
  const id = request.request_id;
  await write.execute("2", { changes: [] });
  assert.equal(request.request_id, id);
  console.log("Owner, agent, key, request and retry checks passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
