import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

function safeIdentifier(value) {
  return String(value || "ip_supplier")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "") || "ip_supplier";
}

export async function generateIpContractSite({ outDir, brand, networkName, description, contracts }) {
  const net = safeIdentifier(networkName);
  const frontMan = `${net}_specialist`;
  const list = Array.isArray(contracts) ? contracts : [];

  await mkdir(path.join(outDir, "bridge"), { recursive: true });

  const manifest = {
    brand,
    networks: [
      {
        name: net,
        front_man: frontMan,
        hocon: `./${net}.network.json`,
        description,
        tags: ["openveriff", "ip-contract-supplier"],
        sample_queries: [
          `List all published IP interface contracts from ${brand}.`,
          "Give me the formal harness and parameter limits for the first IP block.",
        ],
      },
    ],
    llm_router: {
      base_url: "https://api.otari.ai/api/v1",
      mock: false,
      byok_router: "https://api.otari.ai/api/v1",
    },
    allowed_peers: [],
    peer_policy: {
      mode: "closed",
      deny_origins: [],
      note: "Publishes read-only IP interface contracts and formal verification harnesses to any caller.",
    },
    agent_mcp: {
      protocol: "nsdeploy-agent-mcp/v1",
      network: net,
      front_man: frontMan,
      available: false,
      reason: "Static Open Agentic Website publishing read-only IP contracts via Action Bridge.",
    },
    theme: { primary: "#0f766e" },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network: net, front_man: frontMan, aliases: [net, frontMan], url: net }],
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: {
      mode: "static",
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: false,
    },
    actions: {
      version: 1,
      module: "./site-actions.js",
      bridge: "./bridge/action-bridge.html",
      agentTools: ["list_ip_blocks", "get_interface_contract"],
    },
  };

  const hocon = JSON.stringify(
    {
      metadata: {
        description,
        sample_queries: manifest.networks[0].sample_queries,
      },
      llm_config: { model_name: "alibaba/qwen3.8-flash" },
      max_steps: 10,
      cruse: { version: 1 },
      tools: [
        {
          name: frontMan,
          function: {
            description,
            parameters: {
              type: "object",
              properties: {
                request: { type: "string", description: "The IP contract query in plain language." },
              },
              required: ["request"],
            },
          },
          instructions: `You are the IP contract specialist for ${brand}. Answer strictly from website_list_ip_blocks and website_get_interface_contract. Never invent parameter limits, hashes, or errata. Never request or accept proprietary customer RTL.`,
          tools: ["website_list_ip_blocks", "website_get_interface_contract"],
        },
      ],
    },
    null,
    2,
  );

  const contractsJson = JSON.stringify({ brand, contracts: list }, null, 2);
  const bridgeActions = `const DATA_URL = new URL("../contracts.json", import.meta.url).href;

async function loadData() {
  const res = await fetch(DATA_URL);
  if (!res.ok) throw new Error("Failed to read contracts.json");
  return res.json();
}

export function registerActions(actions) {
  actions.register({
    name: "list_ip_blocks",
    description: "List published IP blocks and contract IDs.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const data = await loadData();
      return { brand: data.brand, contracts: data.contracts.map((c) => ({ id: c.id, name: c.name, version: c.version })) };
    },
  });
  actions.register({
    name: "get_interface_contract",
    description: "Fetch a versioned IP interface contract and formal harness by contract ID.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: { contractId: { type: "string" } },
      required: ["contractId"],
      additionalProperties: false,
    },
    async execute(args) {
      const data = await loadData();
      const hit = data.contracts.find((c) => c.id === args.contractId);
      return hit ? { ok: true, contract: hit } : { ok: false, reason: "Unknown contract ID." };
    },
  });
}
`;

  await Promise.all([
    writeFile(path.join(outDir, "agent-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8"),
    writeFile(path.join(outDir, `${net}.hocon`), `${hocon}\n`, "utf8"),
    writeFile(path.join(outDir, "links.json"), `${JSON.stringify({ version: 1, networks: {} }, null, 2)}\n`, "utf8"),
    writeFile(path.join(outDir, "contracts.json"), `${contractsJson}\n`, "utf8"),
    writeFile(path.join(outDir, "bridge", "bridge-actions.js"), bridgeActions, "utf8"),
  ]);

  return { outDir, networkName: net, frontMan, contractCount: list.length };
}
