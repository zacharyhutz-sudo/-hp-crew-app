import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, writeFileSync, renameSync, chmodSync } from "node:fs";
import { randomUUID } from "node:crypto";
if (!process.stdin.isTTY)
  throw Error("Run in an interactive terminal on the gateway.");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const agent =
  (
    await rl.question("Ella agent ID from openclaw agents list [main]: ")
  ).trim() || "main";
rl.close();
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(agent)) throw Error("Invalid agent ID");
process.stdout.write("Paste HP Crew key (hidden) and press Enter: ");
process.stdin.setRawMode(true);
let key = "";
await new Promise((resolve) => {
  function read(chunk) {
    for (const ch of chunk.toString()) {
      if (ch === "\x03") {
        process.stdin.setRawMode(false);
        process.exit(1);
      }
      if (ch === "\r" || ch === "\n") {
        process.stdin.off("data", read);
        resolve();
        return;
      }
      key = ch === "\x7f" ? key.slice(0, -1) : key + ch;
    }
  }
  process.stdin.on("data", read);
  process.stdin.resume();
});
process.stdin.setRawMode(false);
process.stdin.pause();
console.log();
key = key.trim();
if (!/^hpella_[a-f0-9]{64}$/.test(key))
  throw Error("Invalid key format. Nothing saved.");
const dir = join(homedir(), ".hp-crew");
mkdirSync(dir, { recursive: true, mode: 0o700 });
chmodSync(dir, 0o700);
const tmp = join(dir, randomUUID());
writeFileSync(tmp, JSON.stringify({ agent, key }), { mode: 0o600, flag: "wx" });
renameSync(tmp, join(dir, "ella.json"));
console.log(
  "Saved locally for " +
    agent +
    ". Keep this account private. Restart the OpenClaw gateway.",
);
