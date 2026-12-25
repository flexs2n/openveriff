import { runVacuityGuard } from "./yosys-engine.js";

export async function runCoverClosure({
  rtl,
  harness,
  formalTop,
  coverPoints = [],
  resetSignal = "rst_n",
  resetActiveLow = true,
  seqDepth = 8,
  runYosysFn,
} = {}) {
  const startedAt = Date.now();
  if (!Array.isArray(coverPoints) || coverPoints.length === 0) {
    return {
      engine: "@yowasp/yosys",
      method: "yosys_cover_closure",
      status: "NOT RUN",
      totalPoints: 0,
      coveredPoints: 0,
      coveragePercent: 0,
      points: [],
      durationMs: Date.now() - startedAt,
    };
  }

  const points = [];
  let coveredCount = 0;

  for (const cp of coverPoints) {
    const probe = await runVacuityGuard({
      rtl,
      harness,
      formalTop,
      reachSignal: cp.signal,
      resetSignal,
      resetActiveLow,
      seqDepth,
      dumpVcd: true,
      runYosysFn,
    });
    const covered = probe.status === "PASS" && probe.reachable === true;
    if (covered) coveredCount += 1;
    points.push({
      id: cp.id,
      signal: cp.signal,
      description: cp.description,
      status: covered ? "COVERED" : probe.status === "ERROR" ? "ERROR" : "UNREACHABLE",
      minStep: probe.minStep ?? -1,
      vcdText: probe.vcdText || "",
      parsedVcd: probe.parsedVcd || null,
      durationMs: probe.durationMs,
    });
  }

  const coveragePercent = Math.round((coveredCount / coverPoints.length) * 100);
  const hasError = points.some((p) => p.status === "ERROR");
  const status = hasError ? "ERROR" : coveredCount === coverPoints.length ? "PASS" : "FAIL";

  return {
    engine: "@yowasp/yosys",
    method: "yosys_cover_closure",
    status,
    totalPoints: coverPoints.length,
    coveredPoints: coveredCount,
    coveragePercent,
    points,
    durationMs: Date.now() - startedAt,
  };
}
