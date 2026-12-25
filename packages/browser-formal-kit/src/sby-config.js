export function generateSbyConfig({
  topModule = "axi_stream_skid",
  formalTop = "axi_stream_skid_formal",
  mode = "bmc",
  depth = 8,
  multiclock = false,
  expect = "pass",
  isEquiv = false,
  harnessFile = "formal_harness.sv",
  rtlFile = "",
} = {}) {
  const designFile = rtlFile || `${topModule}.v`;
  if (isEquiv) {
    return [
      "[tasks]",
      "equiv",
      "mutation",
      "",
      "[options]",
      "mode equiv",
      `expect ${expect}`,
      "",
      "[engines]",
      "yosys equiv_induct (wasm-minisat)",
      "",
      "[script]",
      `read_verilog ${designFile}`,
      `prep -top ${topModule}`,
      "equiv_make gold gate equiv",
      "equiv_simple -undef",
      "equiv_induct",
      "equiv_status -assert",
      "",
      "[files]",
      designFile,
      `${topModule}_golden.v`,
      "",
    ].join("\n");
  }

  return [
    "[tasks]",
    "bmc",
    "prove",
    "live",
    "cover",
    "vacuity",
    "mutation",
    "",
    "[options]",
    `mode ${mode}`,
    `depth ${depth}`,
    `multiclock ${multiclock ? "on" : "off"}`,
    `expect ${expect}`,
    "append 0",
    "",
    "[engines]",
    "yosys sat (wasm-minisat)",
    "",
    "[script]",
    `read_verilog -formal ${designFile} ${harnessFile}`,
    `prep -top ${formalTop}`,
    "flatten",
    "memory",
    "",
    "[files]",
    designFile,
    harnessFile,
    "",
  ].join("\n");
}

export function parseSbyConfig(rawText) {
  const text = String(rawText || "");
  const sections = {
    tasks: [],
    options: {},
    engines: [],
    script: [],
    files: [],
  };
  let current = "";

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const secMatch = line.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (secMatch) {
      current = secMatch[1].toLowerCase();
      continue;
    }
    if (current === "tasks") {
      const name = line.split(/\s+/)[0];
      if (name) sections.tasks.push(name);
    } else if (current === "options") {
      const parts = line.split(/\s+/);
      if (parts.length >= 2) {
        sections.options[parts[0].toLowerCase()] = parts.slice(1).join(" ");
      }
    } else if (current === "engines") {
      sections.engines.push(line);
    } else if (current === "script") {
      sections.script.push(line);
    } else if (current === "files") {
      sections.files.push(line);
    }
  }

  const rawDepth = Number.parseInt(sections.options.depth || "8", 10);
  const depth = Number.isFinite(rawDepth) ? Math.min(32, Math.max(2, rawDepth)) : 8;
  const rawMode = (sections.options.mode || "bmc").toLowerCase();
  const mode = ["bmc", "prove", "live", "cover", "equiv"].includes(rawMode) ? rawMode : "bmc";

  return {
    tasks: sections.tasks.length ? sections.tasks : ["bmc", "prove", "live", "cover"],
    mode,
    depth,
    multiclock: sections.options.multiclock === "on",
    expect: (sections.options.expect || "pass").toLowerCase(),
    append: Number.parseInt(sections.options.append || "0", 10) || 0,
    engines: sections.engines.length ? sections.engines : ["yosys sat (wasm-minisat)"],
    script: sections.script,
    files: sections.files,
  };
}

export function formatSbyTranscript({
  taskName = "design_bmc",
  mode = "bmc",
  engine = "yosys sat (wasm-minisat)",
  command = "",
  status = "PASS",
  bound = 8,
  step = -1,
  durationMs = 0,
  detail = "",
  vcdFile = "",
} = {}) {
  const ts = new Date().toISOString().slice(11, 19);
  const secs = (durationMs / 1000).toFixed(2);
  const prefix = `SBY ${ts} [${taskName}]`;
  const rc = status === "PASS" ? 0 : status === "FAIL" || status === "VACUOUS_FAIL" ? 2 : status === "UNKNOWN" || status === "INCONCLUSIVE" ? 4 : 16;

  const lines = [
    `${prefix} engine_0: ${engine}`,
    `${prefix} mode: ${mode} (depth=${bound})`,
  ];
  if (command) {
    lines.push(`${prefix} engine_0: $ ${command}`);
  }
  if (detail) {
    lines.push(`${prefix} engine_0: ${detail}`);
  }
  if (step >= 0 && vcdFile) {
    lines.push(`${prefix} engine_0: Writing trace to VCD file: ${vcdFile} (step ${step})`);
  }
  lines.push(`${prefix} summary: Elapsed clock time [secs]: ${secs}s`);
  lines.push(`${prefix} DONE (${status}, rc=${rc})`);
  return lines;
}
