import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BENCHMARKS,
  computeLineDiff,
  elaborateAndLint,
  formatUnifiedDiff,
  runEquivalenceCheck,
  runFormalCheck,
} from "@openveriff/browser-formal-kit";

describe("@openveriff/browser-formal-kit real @yowasp/yosys WASM engine", () => {
  it("elaborates and lints axi_stream_skid and renders a non-empty schematic SVG", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const res = await elaborateAndLint({ rtl: bench.fixedRtl, topModule: bench.topModule });
    assert.equal(res.status, "PASS", res.rawLog);
    assert.ok(res.stats.numCells > 0);
    assert.ok(res.schematicSvg.includes("<svg"));
    assert.ok(res.schematicSvg.includes("axi_stream_skid"));
  });

  it("catches the real backpressure data-corruption bug in axi_stream_skid with a live VCD waveform", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const res = await runFormalCheck({
      rtl: bench.buggyRtl,
      harness: bench.formalHarness,
      formalTop: bench.formalTop,
      proveSignal: bench.proveSignal,
      reachSignal: bench.reachSignal,
      resetSignal: bench.resetSignal,
      resetActiveLow: bench.resetActiveLow,
      seqDepth: bench.seqDepth,
    });
    assert.equal(res.vacuity.status, "PASS", res.vacuity.rawLog);
    assert.equal(res.status, "FAIL", res.rawLog);
    assert.ok(res.vcdText.includes("$enddefinitions"), "Expected non-empty VCD trace");
    assert.ok(res.parsedVcd.cycles.length >= 2);
    assert.ok(res.failingCycle >= 0);
    assert.ok(res.waveformSvg.includes("<svg"));
    assert.ok(res.waveformSvg.includes("FAIL T"));
  });

  it("proves the fixed axi_stream_skid PASS after applying the 1-line patch", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const res = await runFormalCheck({
      rtl: bench.fixedRtl,
      harness: bench.formalHarness,
      formalTop: bench.formalTop,
      proveSignal: bench.proveSignal,
      reachSignal: bench.reachSignal,
      resetSignal: bench.resetSignal,
      resetActiveLow: bench.resetActiveLow,
      seqDepth: bench.seqDepth,
    });
    assert.equal(res.vacuity.status, "PASS", res.vacuity.rawLog);
    assert.equal(res.status, "PASS", res.rawLog);
  });

  it("rejects the RogueSilicon vacuous harness as VACUOUS_FAIL", async () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const res = await runFormalCheck({
      rtl: bench.buggyRtl,
      harness: bench.rogueVacuousHarness,
      formalTop: bench.formalTop,
      proveSignal: bench.proveSignal,
      reachSignal: bench.reachSignal,
      resetSignal: bench.resetSignal,
      resetActiveLow: bench.resetActiveLow,
      seqDepth: bench.seqDepth,
    });
    assert.equal(res.status, "VACUOUS_FAIL", res.rawLog);
    assert.equal(res.vacuity.status, "VACUOUS_FAIL");
    assert.equal(res.vacuity.reachable, false);
  });

  it("catches sync_fifo write-when-full overflow bug and proves the fixed FIFO PASS", async () => {
    const bench = BENCHMARKS.sync_fifo;
    const failRes = await runFormalCheck({
      rtl: bench.buggyRtl,
      harness: bench.formalHarness,
      formalTop: bench.formalTop,
      proveSignal: bench.proveSignal,
      reachSignal: bench.reachSignal,
      resetSignal: bench.resetSignal,
      resetActiveLow: bench.resetActiveLow,
      seqDepth: bench.seqDepth,
    });
    assert.equal(failRes.status, "FAIL", failRes.rawLog);
    assert.ok(failRes.vcdText.includes("$enddefinitions"));

    const passRes = await runFormalCheck({
      rtl: bench.fixedRtl,
      harness: bench.formalHarness,
      formalTop: bench.formalTop,
      proveSignal: bench.proveSignal,
      reachSignal: bench.reachSignal,
      resetSignal: bench.resetSignal,
      resetActiveLow: bench.resetActiveLow,
      seqDepth: bench.seqDepth,
    });
    assert.equal(passRes.vacuity.status, "PASS", passRes.vacuity.rawLog);
    assert.equal(passRes.status, "PASS", passRes.rawLog);
  });

  it("runs real formal Logic Equivalence Checking on alu_equiv (FAIL buggy vs PASS fixed)", async () => {
    const bench = BENCHMARKS.alu_equiv;
    const failRes = await runEquivalenceCheck({
      goldenRtl: bench.goldenRtl,
      candidateRtl: bench.buggyRtl,
      topModule: bench.topModule,
    });
    assert.equal(failRes.status, "FAIL", failRes.rawLog);
    assert.ok(failRes.unprovenCells > 0);

    const passRes = await runEquivalenceCheck({
      goldenRtl: bench.goldenRtl,
      candidateRtl: bench.fixedRtl,
      topModule: bench.topModule,
    });
    assert.equal(passRes.status, "PASS", passRes.rawLog);
    assert.equal(passRes.unprovenCells, 0);
  });

  it("computes clean unified diffs between buggy and fixed RTL", () => {
    const bench = BENCHMARKS.axi_stream_skid;
    const ops = computeLineDiff(bench.buggyRtl, bench.fixedRtl);
    assert.ok(ops.some((op) => op.type === "remove" && op.text.includes("m_data     <= s_data")));
    const unified = formatUnifiedDiff(bench.buggyRtl, bench.fixedRtl, "axi_stream_skid.v");
    assert.ok(unified.includes("--- a/axi_stream_skid.v"));
    assert.ok(unified.includes("-          m_data     <= s_data;"));
  });
});
