import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BENCHMARKS,
  generateFormalHarness,
  parseVerilogModule,
  runCoverClosure,
  runFormalCheck,
  runMutationQualification,
} from "@openveriff/browser-formal-kit";

describe("Auto-Harness, Functional Cover Closure, and Formal Mutation Qualification", () => {
  it("auto-detects AXI-Stream ports and synthesizes a real non-vacuous formal harness with 4/4 cover closure", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const parsed = parseVerilogModule(bench.fixedRtl);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.detectedProtocol, "axi_stream");
    assert.equal(parsed.clockPort, "clk");
    assert.equal(parsed.resetPort, "rst_n");

    const gen = generateFormalHarness(bench.fixedRtl);
    assert.equal(gen.ok, true);
    assert.equal(gen.coverPoints.length, 4);

    const formalFail = await runFormalCheck({
      rtl: bench.buggyRtl,
      harness: gen.harness,
      formalTop: gen.formalTop,
      proveSignal: gen.proveSignal,
      reachSignal: gen.reachSignal,
      resetSignal: gen.resetSignal,
      resetActiveLow: gen.resetActiveLow,
      seqDepth: gen.seqDepth,
    });
    assert.equal(formalFail.status, "FAIL", formalFail.rawLog);

    const formalPass = await runFormalCheck({
      rtl: bench.fixedRtl,
      harness: gen.harness,
      formalTop: gen.formalTop,
      proveSignal: gen.proveSignal,
      reachSignal: gen.reachSignal,
      resetSignal: gen.resetSignal,
      resetActiveLow: gen.resetActiveLow,
      seqDepth: gen.seqDepth,
    });
    assert.equal(formalPass.status, "PASS", formalPass.rawLog);

    const cover = await runCoverClosure({
      rtl: bench.fixedRtl,
      harness: gen.harness,
      formalTop: gen.formalTop,
      coverPoints: gen.coverPoints,
      resetSignal: gen.resetSignal,
      resetActiveLow: gen.resetActiveLow,
      seqDepth: gen.seqDepth,
    });
    assert.equal(cover.status, "PASS");
    assert.equal(cover.coveredPoints, 4);
    assert.equal(cover.coveragePercent, 100);
  });

  it("auto-detects Sync FIFO ports and proves 4/4 functional cover points", async () => {
    const bench = BENCHMARKS.sync_fifo;
    const gen = generateFormalHarness(bench.fixedRtl);
    assert.equal(gen.protocol, "sync_fifo");

    const cover = await runCoverClosure({
      rtl: bench.fixedRtl,
      harness: gen.harness,
      formalTop: gen.formalTop,
      coverPoints: gen.coverPoints,
      resetSignal: gen.resetSignal,
      resetActiveLow: gen.resetActiveLow,
      seqDepth: gen.seqDepth,
    });
    assert.equal(cover.status, "PASS");
    assert.equal(cover.coveragePercent, 100);
  });

  it("kills 100% of injected RTL mutants via real @yowasp/yosys formal mutation qualification", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const gen = generateFormalHarness(bench.fixedRtl);
    const mutRes = await runMutationQualification({
      rtl: bench.fixedRtl,
      mode: "formal",
      harness: gen.harness,
      formalTop: gen.formalTop,
      proveSignal: gen.proveSignal,
      reachSignal: gen.reachSignal,
      resetSignal: gen.resetSignal,
      resetActiveLow: gen.resetActiveLow,
      seqDepth: gen.seqDepth,
    });
    assert.equal(mutRes.status, "PASS");
    assert.ok(mutRes.totalMutants >= 2);
    assert.equal(mutRes.killedMutants, mutRes.totalMutants);
    assert.equal(mutRes.mutationScorePercent, 100);
  });

  it("kills 100% of ALU mutants via real formal equivalence mutation qualification", async () => {
    const bench = BENCHMARKS.alu_equiv;
    const mutRes = await runMutationQualification({
      rtl: bench.fixedRtl,
      mode: "equivalence",
      goldenRtl: bench.goldenRtl,
      topModule: bench.topModule,
    });
    assert.equal(mutRes.status, "PASS");
    assert.equal(mutRes.totalMutants, 2);
    assert.equal(mutRes.mutationScorePercent, 100);
  });
});
