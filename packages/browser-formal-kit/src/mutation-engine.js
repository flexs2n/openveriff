import { runEquivalenceCheck, runFormalCheck } from "./yosys-engine.js";

export function generateRtlMutants(rtlSource) {
  const source = String(rtlSource || "");
  const lines = source.split(/\r?\n/);
  const mutants = [];

  const rules = [
    {
      id: "MUT-STALL-OVERWRITE",
      description: "Inject m_data <= s_data overwrite during downstream backpressure stall",
      match: (line) => /^\s*skid_data\s*<=\s*s_data\s*;/.test(line),
      mutate: (line) => `${line}\n          m_data     <= s_data;`,
    },
    {
      id: "MUT-RESET-VALID",
      description: "Break reset initialization by forcing m_valid <= 1'b1 on reset",
      match: (line) => /^\s*m_valid\s*<=\s*1'b0\s*;/.test(line),
      mutate: (line) => line.replace("1'b0", "1'b1"),
    },
    {
      id: "MUT-DROP-FULL-GUARD",
      description: "Remove !full guard from FIFO write enable",
      match: (line) => /wr_en\s*&&\s*!full/.test(line),
      mutate: (line) => line.replace(/wr_en\s*&&\s*!full/, "wr_en"),
    },
    {
      id: "MUT-FIFO-RESET-COUNT",
      description: "Corrupt FIFO reset count from 3'd0 to 3'd1",
      match: (line) => /^\s*count\s*<=\s*3'd0\s*;/.test(line),
      mutate: (line) => line.replace("3'd0", "3'd1"),
    },
    {
      id: "MUT-ALU-DROP-CARRY",
      description: "Drop +is_sub carry-in on shared ALU adder datapath",
      match: (line) => /\+\s*\{8'd0,\s*is_sub\}/.test(line),
      mutate: (line) => line.replace(/\s*\+\s*\{8'd0,\s*is_sub\}/, ""),
    },
    {
      id: "MUT-ALU-INVERT-ZERO",
      description: "Invert zero flag polarity (y != 8'd0)",
      match: (line) => /\(y\s*==\s*8'd0\)/.test(line),
      mutate: (line) => line.replace("==", "!="),
    },
  ];

  for (const rule of rules) {
    const idx = lines.findIndex((line) => rule.match(line));
    if (idx !== -1) {
      const copy = [...lines];
      copy[idx] = rule.mutate(copy[idx]);
      mutants.push({
        id: rule.id,
        line: idx + 1,
        description: rule.description,
        mutatedRtl: copy.join("\n"),
      });
    }
  }

  return mutants;
}

export async function runMutationQualification({
  rtl,
  mode = "formal",
  goldenRtl = "",
  topModule = "",
  harness = "",
  formalTop = "",
  proveSignal = "prop_ok",
  reachSignal = "",
  resetSignal = "rst_n",
  resetActiveLow = true,
  seqDepth = 8,
  runYosysFn,
} = {}) {
  const startedAt = Date.now();
  const mutants = generateRtlMutants(rtl);
  if (mutants.length === 0) {
    return {
      engine: "@yowasp/yosys",
      method: "yosys_formal_mutation",
      status: "NOT RUN",
      totalMutants: 0,
      killedMutants: 0,
      survivedMutants: 0,
      mutationScorePercent: 0,
      results: [],
      durationMs: Date.now() - startedAt,
    };
  }

  const results = [];
  let killed = 0;

  for (const mut of mutants) {
    let checkRes;
    if (mode === "equivalence") {
      checkRes = await runEquivalenceCheck({
        goldenRtl: goldenRtl || rtl,
        candidateRtl: mut.mutatedRtl,
        topModule,
        runYosysFn,
      });
    } else {
      checkRes = await runFormalCheck({
        rtl: mut.mutatedRtl,
        harness,
        formalTop,
        proveSignal,
        reachSignal,
        resetSignal,
        resetActiveLow,
        seqDepth,
        runYosysFn,
      });
    }
    const isKilled = checkRes.status === "FAIL";
    if (isKilled) killed += 1;
    results.push({
      id: mut.id,
      line: mut.line,
      description: mut.description,
      outcome: isKilled ? "KILLED" : "SURVIVED",
      solverStatus: checkRes.status,
      durationMs: checkRes.durationMs,
    });
  }

  const survived = mutants.length - killed;
  const mutationScorePercent = Math.round((killed / mutants.length) * 100);
  const status = survived === 0 ? "PASS" : "FAIL";

  return {
    engine: "@yowasp/yosys",
    method: "yosys_formal_mutation",
    status,
    totalMutants: mutants.length,
    killedMutants: killed,
    survivedMutants: survived,
    mutationScorePercent,
    results,
    durationMs: Date.now() - startedAt,
  };
}
