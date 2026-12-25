import test from "node:test";
import assert from "node:assert/strict";
import { StudioController } from "../sites/studio/src/studio-controller.js";
import { VerificationHistoryStore } from "../sites/studio/src/history-store.js";

test("StudioController persists past verification runs, restores exact state, and imports signed passports", async () => {
  const sharedStore = new VerificationHistoryStore();
  const ctrl1 = new StudioController({ historyStore: sharedStore });
  await ctrl1.init();

  const buggyFormal = await ctrl1.runFormalAction({ useRogueHarness: false });
  assert.equal(buggyFormal.status, "FAIL");
  assert.ok(buggyFormal.failingCycle >= 0);
  const buggyRunId = ctrl1.activeRunId;
  assert.ok(buggyRunId);

  await ctrl1.applyReviewedFix();
  await ctrl1.runLintAction();
  const fixedFormal = await ctrl1.runFormalAction({ useRogueHarness: false });
  assert.equal(fixedFormal.status, "PASS");
  const cover = await ctrl1.runCoverClosureAction();
  assert.equal(cover.coveragePercent, 100);
  const seal = await ctrl1.sealPassportAction({ reviewer: "History QA", disclosureLevel: "zero_rtl_customer" });
  assert.equal(seal.ok, true);
  const exportedPassportJson = JSON.stringify(ctrl1.sealedPassport);

  const ctrl2 = new StudioController({ historyStore: sharedStore });
  await ctrl2.init();
  const summaries = ctrl2.listHistorySummaries();
  assert.ok(summaries.length >= 4);

  const restored = await ctrl2.restoreHistoryRun(buggyRunId);
  assert.equal(restored.ok, true);
  assert.equal(restored.formalStatus, "FAIL");
  assert.equal(ctrl2.formalResult.failingCycle, buggyFormal.failingCycle);
  assert.ok(ctrl2.formalResult.vcdText.length > 50);

  const imported = await ctrl2.importPassportJsonAction(exportedPassportJson);
  assert.equal(imported.ok, true);
  assert.equal(imported.accepted, true);
  assert.equal(imported.verdict, "ACCEPTED");
  assert.equal(ctrl2.sealedPassport.passport_id, seal.passportId);

  const del = await ctrl2.deleteHistoryRun(buggyRunId);
  assert.equal(del.ok, true);
  assert.equal(ctrl2.listHistorySummaries().some((r) => r.id === buggyRunId), false);
});
