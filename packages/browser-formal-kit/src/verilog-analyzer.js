function parsePortWidth(widthExpr) {
  if (!widthExpr) return 1;
  const m = widthExpr.match(/\[\s*(\d+)\s*:\s*(\d+)\s*\]/);
  if (!m) return 1;
  return Math.abs(Number.parseInt(m[1], 10) - Number.parseInt(m[2], 10)) + 1;
}

export function parseVerilogModule(rtlSource) {
  const source = String(rtlSource || "");
  const headerMatch = source.match(/\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([\s\S]*?)\)\s*;/);
  if (!headerMatch) {
    return { ok: false, reason: "No valid Verilog module header found." };
  }

  const moduleName = headerMatch[1];
  const portBlock = headerMatch[2];
  const ports = [];

  const ansiRegex = /\b(input|output|inout)\s+(?:wire|reg)?\s*(?:signed\s+)?(\[[^\]]+\])?\s*([A-Za-z_][A-Za-z0-9_]*)/g;
  let match;
  while ((match = ansiRegex.exec(portBlock)) !== null) {
    ports.push({
      direction: match[1],
      width: parsePortWidth(match[2]),
      widthSpec: match[2] ? match[2].replace(/\s+/g, "") : "",
      name: match[3],
    });
  }

  if (ports.length === 0) {
    const bodyDeclRegex = /\b(input|output|inout)\s+(?:wire|reg)?\s*(?:signed\s+)?(\[[^\]]+\])?\s*([A-Za-z_][A-Za-z0-9_]*)\s*;/g;
    while ((match = bodyDeclRegex.exec(source)) !== null) {
      ports.push({
        direction: match[1],
        width: parsePortWidth(match[2]),
        widthSpec: match[2] ? match[2].replace(/\s+/g, "") : "",
        name: match[3],
      });
    }
  }

  const byName = new Map(ports.map((p) => [p.name.toLowerCase(), p]));
  const findPort = (candidates) => {
    for (const c of candidates) {
      if (byName.has(c)) return byName.get(c);
    }
    return null;
  };

  const clk = findPort(["clk", "clock", "aclk", "i_clk"]);
  const rstN = findPort(["rst_n", "aresetn", "reset_n", "i_rst_n", "rstn"]);
  const rst = findPort(["rst", "reset", "i_rst"]);

  const clockSet = new Set();
  let asyncReset = false;
  const alwaysRegex = /always\s*@\s*\(([^)]+)\)/g;
  let alw;
  while ((alw = alwaysRegex.exec(source)) !== null) {
    const sens = alw[1];
    const edgeRegex = /\b(posedge|negedge)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
    let edge;
    while ((edge = edgeRegex.exec(sens)) !== null) {
      const sig = edge[2];
      const lower = sig.toLowerCase();
      if (lower.includes("rst") || lower.includes("reset")) {
        asyncReset = true;
      } else {
        clockSet.add(sig);
      }
    }
  }
  if (clk && clockSet.size === 0) {
    clockSet.add(clk.name);
  }
  const clocks = Array.from(clockSet);

  const resetName = rstN?.name || rst?.name || null;
  const unconstrainedInputs = ports
    .filter((p) => p.direction === "input" && !clockSet.has(p.name) && p.name !== resetName)
    .map((p) => (p.width > 1 ? `${p.name}[${p.width - 1}:0]` : p.name));

  const anyseqMatches = source.match(/\(\*\s*any(?:seq|const)\s*\*\)|\$any(?:seq|const)/g) || [];

  const hasAxiStream = Boolean(
    findPort(["s_valid", "s_axis_tvalid"])
    && findPort(["s_ready", "s_axis_tready"])
    && findPort(["m_valid", "m_axis_tvalid"])
    && findPort(["m_ready", "m_axis_tready"]),
  );

  const hasFifo = Boolean(
    findPort(["wr_en", "push", "i_wr"])
    && findPort(["rd_en", "pop", "i_rd"])
    && findPort(["full", "o_full"])
    && findPort(["empty", "o_empty"]),
  );

  const hasHandshake = Boolean(
    findPort(["valid", "o_valid", "m_valid"])
    && findPort(["ready", "i_ready", "m_ready"]),
  );

  let detectedProtocol = "generic_sync";
  if (!clk && clocks.length === 0) detectedProtocol = "combinational";
  else if (hasAxiStream) detectedProtocol = "axi_stream";
  else if (hasFifo) detectedProtocol = "sync_fifo";
  else if (hasHandshake) detectedProtocol = "ready_valid";

  return {
    ok: true,
    moduleName,
    ports,
    clockPort: clk?.name || clocks[0] || null,
    clocks,
    multiclock: clocks.length > 1,
    resetPort: resetName,
    resetActiveLow: Boolean(rstN),
    resetStyle: !resetName ? "none" : asyncReset ? "async" : "sync",
    unconstrainedInputs,
    anyseqAttrCount: anyseqMatches.length,
    detectedProtocol,
  };
}
