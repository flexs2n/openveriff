import { parseVcd } from "./vcd-parser.js";
import { renderWaveformSvg } from "./waveform-svg.js";
import { renderSchematicSvg } from "./schematic-svg.js";

const TOOL_ENGINE = "@yowasp/yosys";

function decodeFile(entry) {
  if (typeof entry === "string") {
    return entry;
  }
  if (entry instanceof Uint8Array) {
    return new TextDecoder().decode(entry);
  }
  return "";
}

async function resolveYosysRunner(customRunner) {
  if (typeof customRunner === "function") {
    return customRunner;
  }
  const mod = await import("@yowasp/yosys");
  return mod.runYosys;
}

async function executeYosysScript(script, inputFiles, runYosysFn) {
  const runner = await resolveYosysRunner(runYosysFn);
  const stdoutChunks = [];
  const stderrChunks = [];
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const encodedFiles = {};
  for (const [name, content] of Object.entries(inputFiles)) {
    encodedFiles[name] = typeof content === "string" ? encoder.encode(content) : content;
  }

  let outputFiles = {};
  let exitCode = 0;
  let errorMessage = "";

  try {
    outputFiles = (await runner(["-p", script], encodedFiles, {
      stdout(bytes) {
        if (bytes) {
          stdoutChunks.push(decoder.decode(bytes, { stream: true }));
        }
      },
      stderr(bytes) {
        if (bytes) {
          stderrChunks.push(decoder.decode(bytes, { stream: true }));
        }
      },
    })) || {};
  } catch (err) {
    exitCode = typeof err?.code === "number" ? err.code : 1;
    errorMessage = err?.message || String(err);
  }

  const stdout = stdoutChunks.join("") + decoder.decode();
  const stderr = stderrChunks.join("") + decoder.decode();
  const rawLog = [stdout, stderr, errorMessage].filter(Boolean).join("\n");

  return { exitCode, stdout, stderr, rawLog, outputFiles };
}

function extractStatJson(stdout) {
  const start = stdout.lastIndexOf('{\n   "creator":');
  const altStart = start !== -1 ? start : stdout.lastIndexOf('{"creator":');
  if (altStart === -1) {
    return null;
  }
  const slice = stdout.slice(altStart);
  let depth = 0;
  let end = -1;
  for (let i = 0; i < slice.length; i += 1) {
    if (slice[i] === "{") {
      depth += 1;
    } else if (slice[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end === -1) {
    return null;
  }
  try {
    return JSON.parse(slice.slice(0, end));
  } catch {
    return null;
  }
}

function extractWarnings(rawLog) {
  return rawLog
    .split(/\r?\n/)
    .filter((line) => /^\s*Warning:/i.test(line))
    .map((line) => line.trim());
}

function extractErrors(rawLog) {
  return rawLog
    .split(/\r?\n/)
    .filter((line) => /^\s*ERROR:/i.test(line))
    .map((line) => line.trim());
}

function findFailingCycle(parsedVcd, proveSignal) {
  if (!parsedVcd || !Array.isArray(parsedVcd.cycles) || parsedVcd.cycles.length === 0) {
    return -1;
  }
  for (let i = 0; i < parsedVcd.cycles.length; i += 1) {
    const val = parsedVcd.cycles[i].values[proveSignal];
    if (val === "0") {
      return i;
    }
  }
  return parsedVcd.cycles.length - 1;
}

export async function elaborateAndLint({ rtl, topModule, runYosysFn } = {}) {
  const startedAt = Date.now();
  const script = [
    "read_verilog design.v",
    `hierarchy -check -top ${topModule}`,
    "proc",
    "opt_clean",
    "check",
    "stat -json",
    "write_json netlist.json",
  ].join("; ");

  const exec = await executeYosysScript(script, { "design.v": rtl }, runYosysFn);
  const warnings = extractWarnings(exec.rawLog);
  const errors = extractErrors(exec.rawLog);
  const statJson = extractStatJson(exec.stdout);
  const netlistRaw = decodeFile(exec.outputFiles["netlist.json"]);
  let netlistJson = null;
  if (netlistRaw) {
    try {
      netlistJson = JSON.parse(netlistRaw);
    } catch {
      netlistJson = null;
    }
  }

  const checkMatch = exec.rawLog.match(/Found and reported (\d+) problems/i);
  const checkProblems = checkMatch ? Number.parseInt(checkMatch[1], 10) : 0;
  const status = exec.exitCode !== 0 || errors.length > 0 ? "ERROR" : checkProblems > 0 ? "FAIL" : "PASS";
  const topStats = statJson?.modules?.[`\\${topModule}`] || statJson?.design || {};
  const schematicSvg = renderSchematicSvg(netlistJson, topModule);

  return {
    engine: TOOL_ENGINE,
    method: "yosys_elaborate_lint",
    status,
    topModule,
    checkProblems,
    warnings,
    errors,
    stats: {
      numCells: topStats.num_cells ?? Object.keys(netlistJson?.modules?.[topModule]?.cells || {}).length,
      numWires: topStats.num_wires ?? Object.keys(netlistJson?.modules?.[topModule]?.netnames || {}).length,
      numPorts: Object.keys(netlistJson?.modules?.[topModule]?.ports || {}).length,
    },
    netlistJson,
    schematicSvg,
    rawLog: exec.rawLog,
    durationMs: Date.now() - startedAt,
  };
}

export async function runVacuityGuard({
  rtl,
  harness,
  formalTop,
  reachSignal,
  resetSignal,
  resetActiveLow = true,
  seqDepth = 8,
  runYosysFn,
} = {}) {
  const startedAt = Date.now();
  if (!reachSignal) {
    return {
      engine: TOOL_ENGINE,
      method: "assumption_reachability_guard",
      status: "PASS",
      reachable: true,
      detail: "No reachability probe required for combinational equivalence target.",
      rawLog: "",
      durationMs: Date.now() - startedAt,
    };
  }

  const resetClause = resetSignal ? `-set-at 1 ${resetSignal} ${resetActiveLow ? 0 : 1}` : "";
  const satCmd = `sat -seq ${seqDepth} -set-init-zero ${resetClause} -prove ${reachSignal} 0 ${formalTop}`;
  const script = [
    "read_verilog design.v",
    "read_verilog harness.v",
    `hierarchy -check -top ${formalTop}`,
    "proc",
    "flatten",
    "memory",
    "opt_clean",
    satCmd,
  ].join("; ");

  const exec = await executeYosysScript(script, { "design.v": rtl, "harness.v": harness }, runYosysFn);
  const errors = extractErrors(exec.rawLog);
  if (exec.exitCode !== 0 || errors.length > 0) {
    return {
      engine: TOOL_ENGINE,
      method: "assumption_reachability_guard",
      status: "ERROR",
      reachable: false,
      detail: errors[0] || "Vacuity guard execution failed.",
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  const witnessFound = /FAIL!/i.test(exec.rawLog) || /PROOF FAILED/i.test(exec.rawLog);
  const provenZero = /SUCCESS!/i.test(exec.rawLog) || /PROOF SUCCESSFUL/i.test(exec.rawLog);

  if (witnessFound) {
    return {
      engine: TOOL_ENGINE,
      method: "assumption_reachability_guard",
      status: "PASS",
      reachable: true,
      detail: `Reachability witness confirmed for ${reachSignal} within ${seqDepth} cycles.`,
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  if (provenZero) {
    return {
      engine: TOOL_ENGINE,
      method: "assumption_reachability_guard",
      status: "VACUOUS_FAIL",
      reachable: false,
      detail: `Vacuity trap detected: ${reachSignal} is mathematically unreachable across ${seqDepth} cycles.`,
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  return {
    engine: TOOL_ENGINE,
    method: "assumption_reachability_guard",
    status: "INCONCLUSIVE",
    reachable: false,
    detail: "Solver did not return a decisive reachability outcome.",
    rawLog: exec.rawLog,
    durationMs: Date.now() - startedAt,
  };
}

export async function runFormalCheck({
  rtl,
  harness,
  formalTop,
  proveSignal = "prop_ok",
  reachSignal = "",
  resetSignal = "rst_n",
  resetActiveLow = true,
  seqDepth = 8,
  runYosysFn,
} = {}) {
  const startedAt = Date.now();
  const vacuity = await runVacuityGuard({
    rtl,
    harness,
    formalTop,
    reachSignal,
    resetSignal,
    resetActiveLow,
    seqDepth,
    runYosysFn,
  });

  if (vacuity.status !== "PASS") {
    return {
      engine: TOOL_ENGINE,
      method: "yosys_sat_bmc",
      status: vacuity.status,
      bound: seqDepth,
      vacuity,
      failingCycle: -1,
      vcdText: "",
      parsedVcd: null,
      waveformSvg: renderWaveformSvg(null),
      rawLog: vacuity.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  const resetClause = resetSignal ? `-set-at 1 ${resetSignal} ${resetActiveLow ? 0 : 1}` : "";
  const satCmd = `sat -seq ${seqDepth} -set-init-zero ${resetClause} -prove ${proveSignal} 1 -show-all -dump_vcd cex.vcd ${formalTop}`;
  const script = [
    "read_verilog design.v",
    "read_verilog harness.v",
    `hierarchy -check -top ${formalTop}`,
    "proc",
    "flatten",
    "memory",
    "opt_clean",
    satCmd,
  ].join("; ");

  const exec = await executeYosysScript(script, { "design.v": rtl, "harness.v": harness }, runYosysFn);
  const errors = extractErrors(exec.rawLog);
  if (exec.exitCode !== 0 || errors.length > 0) {
    return {
      engine: TOOL_ENGINE,
      method: "yosys_sat_bmc",
      status: "ERROR",
      bound: seqDepth,
      vacuity,
      failingCycle: -1,
      vcdText: "",
      parsedVcd: null,
      waveformSvg: renderWaveformSvg(null),
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  const provenPass = /SUCCESS!/i.test(exec.rawLog) || /PROOF SUCCESSFUL/i.test(exec.rawLog);
  const failed = /FAIL!/i.test(exec.rawLog) || /PROOF FAILED/i.test(exec.rawLog);

  if (provenPass) {
    return {
      engine: TOOL_ENGINE,
      method: "yosys_sat_bmc",
      status: "PASS",
      bound: seqDepth,
      vacuity,
      failingCycle: -1,
      vcdText: "",
      parsedVcd: null,
      waveformSvg: renderWaveformSvg(null),
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  if (failed) {
    const vcdText = decodeFile(exec.outputFiles["cex.vcd"]);
    const parsedVcd = parseVcd(vcdText);
    const failingCycle = findFailingCycle(parsedVcd, proveSignal);
    const waveformSvg = renderWaveformSvg(parsedVcd, { failingCycle });
    return {
      engine: TOOL_ENGINE,
      method: "yosys_sat_bmc",
      status: "FAIL",
      bound: seqDepth,
      vacuity,
      failingCycle,
      vcdText,
      parsedVcd,
      waveformSvg,
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  return {
    engine: TOOL_ENGINE,
    method: "yosys_sat_bmc",
    status: "INCONCLUSIVE",
    bound: seqDepth,
    vacuity,
    failingCycle: -1,
    vcdText: "",
    parsedVcd: null,
    waveformSvg: renderWaveformSvg(null),
    rawLog: exec.rawLog,
    durationMs: Date.now() - startedAt,
  };
}

export async function runEquivalenceCheck({ goldenRtl, candidateRtl, topModule, runYosysFn } = {}) {
  const startedAt = Date.now();
  const script = [
    "read_verilog gold.v",
    `hierarchy -check -top ${topModule}`,
    "proc",
    "opt_clean",
    `rename ${topModule} gold`,
    "design -stash gold_design",
    "read_verilog cand.v",
    `hierarchy -check -top ${topModule}`,
    "proc",
    "opt_clean",
    `rename ${topModule} gate`,
    "design -copy-from gold_design -as gold gold",
    "equiv_make gold gate equiv",
    "hierarchy -top equiv",
    "equiv_simple -undef",
    "equiv_induct",
    "equiv_status",
  ].join("; ");

  const exec = await executeYosysScript(script, { "gold.v": goldenRtl, "cand.v": candidateRtl }, runYosysFn);
  const errors = extractErrors(exec.rawLog);
  if (exec.exitCode !== 0 || errors.length > 0) {
    return {
      engine: TOOL_ENGINE,
      method: "yosys_equiv_check",
      status: "ERROR",
      topModule,
      unprovenCells: -1,
      rawLog: exec.rawLog,
      durationMs: Date.now() - startedAt,
    };
  }

  const unprovenMatch = exec.rawLog.match(/and\s+(\d+)\s+are\s+unproven/i);
  const unprovenCells = unprovenMatch ? Number.parseInt(unprovenMatch[1], 10) : -1;
  const status = unprovenCells === 0 ? "PASS" : unprovenCells > 0 ? "FAIL" : "INCONCLUSIVE";

  return {
    engine: TOOL_ENGINE,
    method: "yosys_equiv_check",
    status,
    topModule,
    unprovenCells,
    rawLog: exec.rawLog,
    durationMs: Date.now() - startedAt,
  };
}
