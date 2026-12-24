import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { generateIpContractSite } from "@openveriff/ip-contract-site-kit";

describe("@openveriff/ip-contract-site-kit generator", () => {
  it("generates a valid Open Agentic Website IP contract peer scaffold", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "openveriff-kit-"));
    try {
      const result = await generateIpContractSite({
        outDir: tmp,
        brand: "Acme Silicon IP",
        networkName: "acme_ip_foundry",
        description: "Publishes SPI and UART formal contracts.",
        contracts: [{ id: "spi-v1", name: "SPI Controller", version: "1.0" }],
      });
      assert.equal(result.networkName, "acme_ip_foundry");
      const manifest = JSON.parse(await readFile(path.join(tmp, "agent-manifest.json"), "utf8"));
      assert.equal(manifest.networks[0].front_man, "acme_ip_foundry_specialist");
      assert.equal(manifest.peer_policy.mode, "closed");
      const bridge = await readFile(path.join(tmp, "bridge", "bridge-actions.js"), "utf8");
      assert.ok(bridge.includes("list_ip_blocks"));
      assert.ok(bridge.includes("get_interface_contract"));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
