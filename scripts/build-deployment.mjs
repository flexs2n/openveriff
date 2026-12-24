import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUILDER = path.resolve(ROOT, "../agentic-web/skills/agentify-website/scripts/build_network.mjs");

function parseHosts(argv) {
  const opts = {
    out: path.join(ROOT, "deploy-out"),
    studioHost: "openveriff-studio.pages.dev",
    openipHost: "openip-foundry.pages.dev",
    silicongateHost: "silicongate-desk.pages.dev",
    roguesiliconHost: "roguesilicon-lab.pages.dev",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (arg === "--studio" && argv[i + 1]) opts.studioHost = argv[++i];
    else if (arg === "--openip" && argv[i + 1]) opts.openipHost = argv[++i];
    else if (arg === "--silicongate" && argv[i + 1]) opts.silicongateHost = argv[++i];
    else if (arg === "--roguesilicon" && argv[i + 1]) opts.roguesiliconHost = argv[++i];
  }
  return opts;
}

function makeHeaders(network) {
  const corsFiles = [
    "/agent-manifest.json",
    `/${network}.network.json`,
    "/links.json",
    "/agent-mcp.json",
    "/.well-known/nsdeploy.json",
    "/.well-known/nsdeploy-agent.json",
    "/.well-known/agent-card.json",
    "/.well-known/agent-facts.json",
    "/bridge/agent-manifest.json",
    "/bridge/action-bridge.html",
    "/bridge/bridge-actions.js",
    "/contracts.json",
    "/rogue-contract.json",
  ];
  return corsFiles.map((file) => `${file}\n  Access-Control-Allow-Origin: *\n`).join("") +
    "/runtime/sandbox-worker.js\n" +
    "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n" +
    "/assets/*.wasm\n" +
    "  Content-Type: application/wasm\n";
}

async function rewriteTextFiles(dir, replacements) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "runtime" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await rewriteTextFiles(full, replacements);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (![".html", ".js", ".mjs", ".json", ".hocon", ".css"].includes(ext)) continue;
    let content = await readFile(full, "utf8");
    let changed = false;
    for (const [from, to] of replacements) {
      if (content.includes(from)) {
        content = content.replaceAll(from, to);
        changed = true;
      }
    }
    if (changed) {
      await writeFile(full, content, "utf8");
    }
  }
}

const opts = parseHosts(process.argv.slice(2));
const replacements = [
  ["http://127.0.0.1:4173", `https://${opts.studioHost}`],
  ["http://localhost:4174", `https://${opts.openipHost}`],
  ["http://[::1]:4175", `https://${opts.silicongateHost}`],
  ["http://127.0.0.1:4176", `https://${opts.roguesiliconHost}`],
];

const SITES = [
  { src: path.join(ROOT, "sites/studio/dist"), host: opts.studioHost, network: "openveriff_studio" },
  { src: path.join(ROOT, "sites/openip-foundry"), host: opts.openipHost, network: "openip_foundry" },
  { src: path.join(ROOT, "sites/silicongate-desk"), host: opts.silicongateHost, network: "silicongate_desk" },
  { src: path.join(ROOT, "sites/roguesilicon-lab"), host: opts.roguesiliconHost, network: "roguesilicon_testbed" },
];

await rm(opts.out, { recursive: true, force: true });
await mkdir(opts.out, { recursive: true });

for (const site of SITES) {
  const dest = path.join(opts.out, site.host);
  await cp(site.src, dest, { recursive: true });
  await rewriteTextFiles(dest, replacements);
  const hoconPath = path.join(dest, `${site.network}.hocon`);
  const manifestPath = path.join(dest, "agent-manifest.json");
  execFileSync(process.execPath, [BUILDER, hoconPath, "--manifest", manifestPath], { stdio: "inherit" });
  await rm(hoconPath, { force: true });
  await writeFile(path.join(dest, "_headers"), makeHeaders(site.network), "utf8");
}

console.log(`Production static HTTPS roots built in ${opts.out}`);
