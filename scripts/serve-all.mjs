import { spawn } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SERVER = path.resolve(ROOT, "../agentic-web/skills/agentify-website/scripts/serve_site.mjs");

const TARGETS = [
  { name: "OpenVeriff Studio (Origin 1)", dir: path.join(ROOT, "sites/studio/dist"), host: "127.0.0.1", port: "4173", openAs: "127.0.0.1" },
  { name: "OpenIP Foundry (Origin 2)", dir: path.join(ROOT, "sites/openip-foundry"), host: "127.0.0.1", port: "4174", openAs: "localhost" },
  { name: "SiliconGate Desk (Origin 3)", dir: path.join(ROOT, "sites/silicongate-desk"), host: "::1", port: "4175", openAs: "[::1]" },
  { name: "RogueSilicon Lab (Origin 4)", dir: path.join(ROOT, "sites/roguesilicon-lab"), host: "127.0.0.1", port: "4176", openAs: "127.0.0.1" },
];

const children = [];

for (const t of TARGETS) {
  const child = spawn(
    process.execPath,
    [SERVER, t.dir, "--host", t.host, "--port", t.port, "--open-as", t.openAs],
    { stdio: "inherit" },
  );
  children.push(child);
  console.log(`Started ${t.name} at http://${t.openAs}:${t.port}/`);
}

function shutdown() {
  for (const child of children) {
    child.kill();
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
