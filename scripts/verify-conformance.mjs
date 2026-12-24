import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const AGENTIC_ROOT = path.resolve(ROOT, "../agentic-web");
const SERVER = path.join(AGENTIC_ROOT, "skills/agentify-website/scripts/serve_site.mjs");
const PARTNER_CHECK = path.join(AGENTIC_ROOT, "skills/agentify-website/scripts/check_partner.mjs");
const CONFORMANCE_CHECK = path.join(AGENTIC_ROOT, "conformance/check_site.mjs");

const TARGETS = [
  { name: "openveriff_studio", dir: path.join(ROOT, "sites/studio/dist"), host: "127.0.0.1", port: "4173", openAs: "127.0.0.1", url: "http://127.0.0.1:4173/" },
  { name: "openip_foundry", dir: path.join(ROOT, "sites/openip-foundry"), host: "127.0.0.1", port: "4174", openAs: "localhost", url: "http://localhost:4174/" },
  { name: "silicongate_desk", dir: path.join(ROOT, "sites/silicongate-desk"), host: "::1", port: "4175", openAs: "[::1]", url: "http://[::1]:4175/" },
  { name: "roguesilicon_testbed", dir: path.join(ROOT, "sites/roguesilicon-lab"), host: "127.0.0.1", port: "4176", openAs: "127.0.0.1", url: "http://127.0.0.1:4176/" },
];

async function waitUntilUp(url, retries = 30) {
  for (let i = 0; i < retries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const servers = [];
let failed = false;

try {
  for (const t of TARGETS) {
    const proc = spawn(
      process.execPath,
      [SERVER, t.dir, "--host", t.host, "--port", t.port, "--open-as", t.openAs],
      { stdio: "ignore" },
    );
    servers.push(proc);
  }

  for (const t of TARGETS) {
    await waitUntilUp(`${t.url}agent-manifest.json`);
  }

  const partnerPairs = [
    ["http://localhost:4174/openip_foundry", "http://127.0.0.1:4173"],
    ["http://[::1]:4175/silicongate_desk", "http://127.0.0.1:4173"],
    ["http://127.0.0.1:4176/roguesilicon_testbed", "http://127.0.0.1:4173"],
    ["http://127.0.0.1:4173/openveriff_studio", "http://localhost:4174"],
  ];

  for (const [partnerUrl, callerOrigin] of partnerPairs) {
    console.log(`\n=== check_partner: ${partnerUrl} from ${callerOrigin} ===`);
    execFileSync(process.execPath, [PARTNER_CHECK, partnerUrl, "--origin", callerOrigin], { stdio: "inherit" });
  }

  for (const t of TARGETS) {
    console.log(`\n=== Stage 1 Conformance Check (Chrome + Files): ${t.url} ===`);
    execFileSync(process.execPath, [CONFORMANCE_CHECK, t.url, "--local-site"], { stdio: "inherit" });
  }
} catch (err) {
  failed = true;
  console.error(`Conformance verification failed: ${err.message}`);
} finally {
  for (const proc of servers) {
    proc.kill();
  }
}

if (failed) {
  process.exit(1);
}
console.log("\nALL 4 ORIGINS PASSED PARTNER CHECKS AND STAGE 1 CONFORMANCE.");
