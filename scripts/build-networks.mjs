import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUILDER = path.resolve(ROOT, "../agentic-web/skills/agentify-website/scripts/build_network.mjs");
const checkOnly = process.argv.includes("--check");

const SITES = [
  { dir: "sites/studio/public", network: "openveriff_studio" },
  { dir: "sites/openip-foundry", network: "openip_foundry" },
  { dir: "sites/silicongate-desk", network: "silicongate_desk" },
  { dir: "sites/roguesilicon-lab", network: "roguesilicon_testbed" },
];

for (const site of SITES) {
  const base = path.join(ROOT, site.dir);
  const hocon = path.join(base, `${site.network}.hocon`);
  const manifest = path.join(base, "agent-manifest.json");
  const args = [BUILDER, hocon, "--manifest", manifest];
  if (checkOnly) {
    args.push("--check");
  }
  console.log(`\n=== ${checkOnly ? "Checking" : "Building"} ${site.network} ===`);
  execFileSync(process.execPath, args, { stdio: "inherit" });
}
