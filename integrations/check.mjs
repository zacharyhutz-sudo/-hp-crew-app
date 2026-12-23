// Read-only smoke test. Never prints the key, names, addresses or assignment details.
import plugin from "./hp-crew/index.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
let agent;
try {
  agent = JSON.parse(
    readFileSync(join(homedir(), ".hp-crew", "ella.json"), "utf8"),
  ).agent;
} catch {}
if (!agent) {
  console.error("Run node setup.mjs first.");
  process.exit(1);
}
let factory;
plugin.register({ registerTool: (f) => (factory = f) });
const [read] = factory({ senderIsOwner: true, agentId: agent });
const { details } = await read.execute("local-check", {});
if (!details?.mode) {
  console.error(details?.error || "Check the HP Crew connection.");
  process.exit(1);
}
console.log(
  "Connected to HP Crew for " +
    agent +
    ". Access: " +
    details.mode +
    ". Read check passed.",
);
