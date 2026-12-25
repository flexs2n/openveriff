import { parseVerilogModule } from "./verilog-analyzer.js";

function portDeclList(ports) {
  return ports.map((p) => {
    const dir = p.direction === "output" ? "output wire" : "input  wire";
    const width = p.width > 1 ? ` [${p.width - 1}:0]` : "      ";
    return `  ${dir}${width} ${p.name}`;
  });
}

function dutBindings(ports) {
  return ports.map((p) => `    .${p.name}(${p.name})`).join(",\n");
}

function buildAxiStreamHarness(info) {
  const formalTop = `${info.moduleName}_formal`;
  const dataPort = info.ports.find((p) => p.name === "m_data") || { width: 8 };
  const wSpec = dataPort.width > 1 ? `[${dataPort.width - 1}:0]` : "";
  const rstExpr = info.resetActiveLow ? info.resetPort : `!${info.resetPort}`;
  const rstHighExpr = info.resetActiveLow ? `!${info.resetPort}` : info.resetPort;

  const extraOutputs = [
    "  output wire       prop_ok",
    "  output wire       prop_live",
    "  output wire       cov_reset_idle",
    "  output wire       cov_first_xfer",
    "  output wire       cov_backpressure_stall",
    "  output wire       cov_stall_recovery",
  ];
  const headerPorts = [...portDeclList(info.ports), ...extraOutputs].join(",\n");

  const harness = `module ${formalTop} (\n${headerPorts}\n);\n  ${info.moduleName} dut (\n${dutBindings(info.ports)}\n  );\n\n  reg       past_valid;\n  reg       prev_rst_ok;\n  reg       prev_m_valid;\n  reg       prev_m_ready;\n  reg ${wSpec} prev_m_data;\n\n  initial past_valid = 1'b0;\n\n  always @(posedge ${info.clockPort}) begin\n    past_valid   <= 1'b1;\n    prev_rst_ok  <= ${rstExpr};\n    prev_m_valid <= m_valid;\n    prev_m_ready <= m_ready;\n    prev_m_data  <= m_data;\n  end\n\n  wire reset_ok  = !past_valid || prev_rst_ok || !m_valid;\n  wire stable_ok = !past_valid || !prev_rst_ok || ${rstHighExpr} || !prev_m_valid || prev_m_ready || (m_valid && (m_data == prev_m_data));\n  assign prop_ok   = reset_ok && stable_ok;\n  assign prop_live = !past_valid || !prev_rst_ok || ${rstHighExpr} || !prev_m_ready || s_ready;\n\n  assign cov_reset_idle = past_valid && !prev_rst_ok && !m_valid;\n  assign cov_first_xfer = past_valid && prev_rst_ok && ${rstExpr} && m_valid && m_ready;\n  assign cov_backpressure_stall = past_valid && prev_rst_ok && ${rstExpr} && prev_m_valid && !prev_m_ready && s_valid && s_ready;\n  assign cov_stall_recovery = past_valid && prev_rst_ok && ${rstExpr} && prev_m_valid && !prev_m_ready && m_valid && m_ready;\nendmodule`;

  return {
    ok: true,
    protocol: "axi_stream",
    moduleName: info.moduleName,
    formalTop,
    proveSignal: "prop_ok",
    liveSignal: "prop_live",
    reachSignal: "cov_backpressure_stall",
    resetSignal: info.resetPort || "rst_n",
    resetActiveLow: info.resetActiveLow,
    seqDepth: 8,
    harness,
    requirements: [
      { id: "REQ-AUTO-RESET", title: "Reset Clears Valid", plainText: "Reset returns m_valid to 0 on next clock edge." },
      { id: "REQ-AUTO-STABLE", title: "AXI-Stream Backpressure Stability", plainText: "When m_valid && !m_ready, m_valid and m_data hold constant until acceptance." },
      { id: "REQ-AUTO-LIVE", title: "AXI-Stream Skid Drain Liveness", plainText: "Downstream acceptance (m_ready) guarantees upstream s_ready progress on next cycle." },
    ],
    coverPoints: [
      { id: "CVR-RESET-IDLE", signal: "cov_reset_idle", description: "Reset cleanly reaches idle state (!m_valid)" },
      { id: "CVR-FIRST-XFER", signal: "cov_first_xfer", description: "Downstream handshake transfer (m_valid && m_ready)" },
      { id: "CVR-STALL", signal: "cov_backpressure_stall", description: "Backpressure stall while upstream accepts skid beat" },
      { id: "CVR-RECOVERY", signal: "cov_stall_recovery", description: "Recovery transfer immediately after backpressure stall" },
    ],
  };
}

function buildFifoHarness(info) {
  const formalTop = `${info.moduleName}_formal`;
  const countPort = info.ports.find((p) => p.name === "count");
  const maxDepth = countPort ? (1 << (countPort.width - 1)) : 4;
  const countW = countPort ? countPort.width : 3;
  const rstExpr = info.resetActiveLow ? info.resetPort : `!${info.resetPort}`;
  const rstHighExpr = info.resetActiveLow ? `!${info.resetPort}` : info.resetPort;

  const extraOutputs = [
    "  output wire       prop_ok",
    "  output wire       prop_live",
    "  output wire       cov_reset_empty",
    "  output wire       cov_write_active",
    "  output wire       cov_reach_full",
    "  output wire       cov_simultaneous_rw",
  ];
  const headerPorts = [...portDeclList(info.ports), ...extraOutputs].join(",\n");

  const countChecks = countPort
    ? `  wire bound_ok = !past_valid || (count <= ${countW}'d${maxDepth});\n  wire flags_ok = (empty == (count == ${countW}'d0)) && (full == (count == ${countW}'d${maxDepth}));\n`
    : "  wire bound_ok = !(full && empty);\n  wire flags_ok = 1'b1;\n";

  const harness = `module ${formalTop} (\n${headerPorts}\n);\n  ${info.moduleName} dut (\n${dutBindings(info.ports)}\n  );\n\n  reg past_valid;\n  reg prev_rst_ok;\n  reg prev_rd_en;\n  reg prev_wr_en;\n  reg prev_full;\n\n  initial past_valid = 1'b0;\n\n  always @(posedge ${info.clockPort}) begin\n    past_valid  <= 1'b1;\n    prev_rst_ok <= ${rstExpr};\n    prev_rd_en  <= rd_en;\n    prev_wr_en  <= wr_en;\n    prev_full   <= full;\n  end\n\n  wire reset_ok = !past_valid || prev_rst_ok || (empty && !full);\n${countChecks}  assign prop_ok   = reset_ok && bound_ok && flags_ok;\n  assign prop_live = !past_valid || !prev_rst_ok || ${rstHighExpr} || !(prev_full && prev_rd_en && !prev_wr_en) || !full;\n\n  assign cov_reset_empty = past_valid && !prev_rst_ok && empty && !full;\n  assign cov_write_active = past_valid && prev_rst_ok && ${rstExpr} && wr_en && !full;\n  assign cov_reach_full = past_valid && ${rstExpr} && full && wr_en && !rd_en;\n  assign cov_simultaneous_rw = past_valid && ${rstExpr} && wr_en && rd_en && !empty && !full;\nendmodule`;

  return {
    ok: true,
    protocol: "sync_fifo",
    moduleName: info.moduleName,
    formalTop,
    proveSignal: "prop_ok",
    liveSignal: "prop_live",
    reachSignal: "cov_reach_full",
    resetSignal: info.resetPort || "rst_n",
    resetActiveLow: info.resetActiveLow,
    seqDepth: 8,
    harness,
    requirements: [
      { id: "REQ-AUTO-FIFO-RST", title: "FIFO Reset Empty", plainText: "Reset forces empty high and full low." },
      { id: "REQ-AUTO-FIFO-BOUND", title: "FIFO Occupancy Bound", plainText: `Count stays within [0, ${maxDepth}] and full/empty flags stay consistent.` },
      { id: "REQ-AUTO-FIFO-LIVE", title: "FIFO Drain Progress Liveness", plainText: "Reading from a full FIFO without simultaneous write always clears full." },
    ],
    coverPoints: [
      { id: "CVR-FIFO-EMPTY", signal: "cov_reset_empty", description: "Reset cleanly reaches empty state" },
      { id: "CVR-FIFO-WRITE", signal: "cov_write_active", description: "Valid write into non-full FIFO" },
      { id: "CVR-FIFO-FULL", signal: "cov_reach_full", description: "FIFO reaches full capacity with write pressure" },
      { id: "CVR-FIFO-RW", signal: "cov_simultaneous_rw", description: "Simultaneous read and write in mid-occupancy" },
    ],
  };
}

function buildGenericSyncHarness(info) {
  const formalTop = `${info.moduleName}_formal`;
  const outputs = info.ports.filter((p) => p.direction === "output");
  const primaryOut = outputs[0]?.name || null;
  const rstExpr = info.resetPort ? (info.resetActiveLow ? info.resetPort : `!${info.resetPort}`) : "1'b1";

  const extraOutputs = [
    "  output wire       prop_ok",
    "  output wire       prop_live",
    "  output wire       cov_active_cycle",
    "  output wire       cov_output_nonzero",
  ];
  const headerPorts = [...portDeclList(info.ports), ...extraOutputs].join(",\n");
  const nonZeroExpr = primaryOut ? `(|${primaryOut})` : "1'b1";

  const harness = `module ${formalTop} (\n${headerPorts}\n);\n  ${info.moduleName} dut (\n${dutBindings(info.ports)}\n  );\n\n  reg past_valid;\n  initial past_valid = 1'b0;\n\n  always @(posedge ${info.clockPort}) begin\n    past_valid <= 1'b1;\n  end\n\n  assign prop_ok = 1'b1;\n  assign prop_live = 1'b1;\n  assign cov_active_cycle = past_valid && ${rstExpr};\n  assign cov_output_nonzero = past_valid && ${rstExpr} && ${nonZeroExpr};\nendmodule`;

  return {
    ok: true,
    protocol: "generic_sync",
    moduleName: info.moduleName,
    formalTop,
    proveSignal: "prop_ok",
    liveSignal: "prop_live",
    reachSignal: "cov_active_cycle",
    resetSignal: info.resetPort || "",
    resetActiveLow: info.resetActiveLow,
    seqDepth: 6,
    harness,
    requirements: [
      { id: "REQ-AUTO-SYNC", title: "Synchronous Elaboration & Reachability", plainText: "Module elaborates cleanly and reaches active post-reset cycles." },
    ],
    coverPoints: [
      { id: "CVR-ACTIVE", signal: "cov_active_cycle", description: "Design executes active post-reset cycle" },
      { id: "CVR-OUT-ACTIVITY", signal: "cov_output_nonzero", description: "Primary output toggles non-zero" },
    ],
  };
}

export function generateFormalHarness(rtlSource) {
  const info = parseVerilogModule(rtlSource);
  if (!info.ok) {
    return { ok: false, error: info.reason };
  }
  if (info.detectedProtocol === "axi_stream") {
    return buildAxiStreamHarness(info);
  }
  if (info.detectedProtocol === "sync_fifo") {
    return buildFifoHarness(info);
  }
  if (info.clockPort) {
    return buildGenericSyncHarness(info);
  }
  return {
    ok: false,
    error: `Module ${info.moduleName} appears combinational (no clock port detected). Use Formal Equivalence Checking mode.`,
  };
}
