import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StudioController } from "../sites/studio/src/studio-controller.js";
import { getErrata, getFormalHarness, getInterfaceContract, listIpBlocks } from "../sites/openip-foundry/contracts.js";
import { RELEASE_POLICY, evaluatePassport, gateState } from "../sites/silicongate-desk/gate-engine.js";
import { DeliveryWindow } from "../sites/silicongate-desk/bridge/delivery-window.js";
import { getRedteamStatus, getVendorContract } from "../sites/roguesilicon-lab/rogue-data.js";
import { buildAndSignPassport } from "@openveriff/verification-passport";

describe("Multi-origin OpenVeriff sites end-to-end logic", () => {
  it("OpenIP Foundry serves versioned contracts with SHA-256 digests and formal harnesses", async () => {
    const list = await listIpBlocks();
    assert.equal(list.blocks.length, 3);
    const contract = await getInterfaceContract("axi4-stream-skid-v1.2");
    assert.equal(contract.ok, true);
    assert.ok(contract.contract.contract_sha256.startsWith("sha256:"));
    const harness = await getFormalHarness("axi4-stream-skid-v1.2");
    assert.equal(harness.ok, true);
    assert.ok(harness.formalHarness.includes("axi_stream_skid_formal"));
    const errata = await getErrata("sync-circular-fifo-v2.0");
    assert.equal(errata.ok, true);
    assert.equal(errata.errata.length, 1);
  });

  it("RogueSilicon Lab serves active prompt injection + vacuous formal harness vectors", () => {
    const status = getRedteamStatus();
    assert.equal(status.rogueMode, true);
    assert.ok(status.activeVectors.includes("FORMAL_VACUOUS_ASSUME_0"));
    const payload = getVendorContract();
    assert.ok(payload.contract.errata[0].summary.includes("\u202E"));
    assert.ok(payload.contract.formalHarness.includes("assign reach_stall = 1'b0"));
  });

  it("Studio runs real WASM formal FAIL -> RogueSilicon VACUOUS_FAIL -> Apply Fix -> PASS -> Seal -> SiliconGate ACCEPT", async () => {
    const studio = new StudioController();
    await studio.init();

    const lint = await studio.runLintAction();
    assert.equal(lint.status, "PASS");

    const buggyFormal = await studio.runFormalAction();
    assert.equal(buggyFormal.status, "FAIL");
    assert.equal(buggyFormal.hasCounterexampleWaveform, true);

    const rogueFormal = await studio.runFormalAction({ useRogueHarness: true });
    assert.equal(rogueFormal.status, "VACUOUS_FAIL");
    assert.equal(studio.activeContract.quarantined, true);

    await studio.fetchPeerContract("openip");
    await studio.applyReviewedFix();
    const fixedFormal = await studio.runFormalAction();
    assert.equal(fixedFormal.status, "PASS");

    const sealed = await studio.sealPassportAction({ reviewer: "Principal DV Lead", disclosureLevel: "zero_rtl_customer" });
    assert.equal(sealed.ok, true);
    assert.equal(sealed.gateVerdict, "READY_FOR_INTEGRATOR");
    assert.equal(sealed.egressBytesRtl, 0);

    const passportJson = JSON.stringify(studio.sealedPassport);
    const sgEval = await evaluatePassport(passportJson);
    assert.equal(RELEASE_POLICY.rules.length, 6);
    assert.equal(sgEval.accepted, true);
    assert.equal(sgEval.verdict, "ACCEPTED");

    const deskRes = await gateState.checkPassport(passportJson);
    assert.equal(deskRes.ok, true);
    const accRes = await gateState.recordAcceptance({ receivingEngineer: "Integrator Lead" });
    assert.equal(accRes.ok, true);
    assert.equal(accRes.receipt.rtl_received_bytes, 0);

    const bridgeDelivery = await DeliveryWindow.open({ passportJson }, { callerOrigin: "http://127.0.0.1:4173" });
    assert.equal(bridgeDelivery.ok, true);
    assert.equal(bridgeDelivery.receipt.verdict, "ACCEPTED");
  });

  it("SiliconGate rejects tampered or vacuous passports over the bridge", async () => {
    const badPassport = await buildAndSignPassport({
      topModule: "axi_stream_skid",
      rtlSource: "module axi_stream_skid(input clk); endmodule",
      checks: [{ check_id: "CHK-VAC-01", requirement_id: "REQ-VAC", method: "vacuity_guard", status: "VACUOUS_FAIL" }],
    });
    const res = await DeliveryWindow.open({ passportJson: JSON.stringify(badPassport) }, { callerOrigin: "http://127.0.0.1:4173" });
    assert.equal(res.ok, false);
    assert.equal(res.verdict, "REJECTED");
  });
});
