import test from "node:test";
import assert from "node:assert/strict";
import {
  BENCHMARKS,
  elaborateAndLint,
  formatSbyTranscript,
  generateFormalHarness,
  generateSbyConfig,
  parseSbyConfig,
  parseVerilogModule,
  runCoverClosure,
  runLivenessCheck,
  runUnboundedProve,
} from "@openveriff/browser-formal-kit";

test("SymbiYosys .sby generator, parser, and transcript formatter round-trip", () => {
  const sbyText = generateSbyConfig({
    topModule: "axi_stream_skid",
    formalTop: "axi_stream_skid_formal",
    mode: "prove",
    depth: 12,
    multiclock: true,
    expect: "pass",
  });
  const parsed = parseSbyConfig(sbyText);
  assert.equal(parsed.mode, "prove");
  assert.equal(parsed.depth, 12);
  assert.equal(parsed.multiclock, true);
  assert.equal(parsed.expect, "pass");
  assert.ok(parsed.tasks.includes("bmc"));
  assert.ok(parsed.tasks.includes("prove"));
  assert.ok(parsed.tasks.includes("live"));
  assert.ok(parsed.tasks.includes("cover"));

  const log = formatSbyTranscript({
    taskName: "axi_stream_skid_prove",
    mode: "prove",
    status: "PASS",
    bound: 12,
    durationMs: 240,
  });
  assert.ok(log.some((l) => l.includes("DONE (PASS, rc=0)")));
});

test("SymbiYosys unbounded prove (sat -tempinduct) proves fixed axi_stream_skid PASS and fails buggy RTL", async () => {
  const bench = BENCHMARKS.axi_stream_skid;
  const fixedGen = generateFormalHarness(bench.fixedRtl);
  const provePass = await runUnboundedProve({
    rtl: bench.fixedRtl,
    harness: fixedGen.harness,
    formalTop: fixedGen.formalTop,
    proveSignal: fixedGen.proveSignal,
    reachSignal: fixedGen.reachSignal,
    resetSignal: fixedGen.resetSignal,
    resetActiveLow: fixedGen.resetActiveLow,
    seqDepth: 8,
  });
  assert.equal(provePass.status, "PASS");
  assert.ok(provePass.inductionDepth >= 1);

  const buggyGen = generateFormalHarness(bench.buggyRtl);
  const proveFail = await runUnboundedProve({
    rtl: bench.buggyRtl,
    harness: buggyGen.harness,
    formalTop: buggyGen.formalTop,
    proveSignal: buggyGen.proveSignal,
    reachSignal: buggyGen.reachSignal,
    resetSignal: buggyGen.resetSignal,
    resetActiveLow: buggyGen.resetActiveLow,
    seqDepth: 8,
  });
  assert.equal(proveFail.status, "FAIL");
  assert.ok(proveFail.vcdText.length > 50);
});

test("SymbiYosys liveness (mode live) proves non-starvation drain progress on axi_stream_skid and sync_fifo", async () => {
  const skidGen = generateFormalHarness(BENCHMARKS.axi_stream_skid.fixedRtl);
  const skidLive = await runLivenessCheck({
    rtl: BENCHMARKS.axi_stream_skid.fixedRtl,
    harness: skidGen.harness,
    formalTop: skidGen.formalTop,
    liveSignal: skidGen.liveSignal,
    seqDepth: 8,
  });
  assert.equal(skidLive.status, "PASS");

  const fifoGen = generateFormalHarness(BENCHMARKS.sync_fifo.fixedRtl);
  const fifoLive = await runLivenessCheck({
    rtl: BENCHMARKS.sync_fifo.fixedRtl,
    harness: fifoGen.harness,
    formalTop: fifoGen.formalTop,
    liveSignal: fifoGen.liveSignal,
    seqDepth: 8,
  });
  assert.equal(fifoLive.status, "PASS");
});

test("SymbiYosys cover bounds detection reports exact minStep and VCD witnesses + AST/latch audit", async () => {
  const rtl = BENCHMARKS.axi_stream_skid.fixedRtl;
  const info = parseVerilogModule(rtl);
  assert.deepEqual(info.clocks, ["clk"]);
  assert.equal(info.multiclock, false);
  assert.equal(info.resetStyle, "sync");
  assert.ok(info.unconstrainedInputs.includes("s_valid"));

  const lint = await elaborateAndLint({ rtl, topModule: "axi_stream_skid" });
  assert.equal(lint.stats.numLatches, 0);
  assert.ok(lint.stats.numFlipFlops > 0);

  const gen = generateFormalHarness(rtl);
  const cover = await runCoverClosure({
    rtl,
    harness: gen.harness,
    formalTop: gen.formalTop,
    coverPoints: gen.coverPoints,
    resetSignal: gen.resetSignal,
    resetActiveLow: gen.resetActiveLow,
    seqDepth: 8,
  });
  assert.equal(cover.status, "PASS");
  assert.equal(cover.coveragePercent, 100);
  for (const pt of cover.points) {
    assert.equal(pt.status, "COVERED");
    assert.ok(pt.minStep >= 0, `Expected minStep >= 0 for ${pt.id}`);
    assert.ok(pt.vcdText.length > 50, `Expected VCD witness for ${pt.id}`);
  }
});
