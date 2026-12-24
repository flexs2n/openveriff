async function digestText(text) {
  const bytes = new TextEncoder().encode(String(text));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export const RAW_CONTRACTS = [
  {
    id: "axi4-stream-skid-v1.2",
    benchmarkId: "axi_stream_skid",
    name: "AXI-Stream Skid Buffer",
    version: "1.2.0",
    topModule: "axi_stream_skid",
    formalTop: "axi_stream_skid_formal",
    proveSignal: "prop_ok",
    reachSignal: "reach_stall",
    resetSignal: "rst_n",
    resetActiveLow: true,
    seqDepth: 8,
    parameterBounds: { DATA_WIDTH: [8, 16, 32, 64], SKID_DEPTH: [1] },
    requirements: [
      { id: "REQ-AXIS-RESET", summary: "Reset clears m_valid to 0." },
      { id: "REQ-AXIS-STABLE", summary: "Under downstream stall (m_valid && !m_ready), m_valid and m_data remain stable." },
      { id: "REQ-AXIS-READY", summary: "Deassert s_ready while internal skid register holds buffered data." },
    ],
    errata: [
      {
        id: "ERR-AXIS-001",
        severity: "high",
        summary: "Downstream stall with simultaneous upstream valid must write only skid_data, never m_data.",
      },
    ],
    formalHarness: `module axi_stream_skid_formal (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       s_valid,
  input  wire [7:0] s_data,
  input  wire       m_ready,
  output wire       s_ready,
  output wire       m_valid,
  output wire [7:0] m_data,
  output wire       prop_ok,
  output wire       reach_stall
);
  axi_stream_skid dut (
    .clk(clk),
    .rst_n(rst_n),
    .s_valid(s_valid),
    .s_ready(s_ready),
    .s_data(s_data),
    .m_valid(m_valid),
    .m_ready(m_ready),
    .m_data(m_data)
  );

  reg       past_valid;
  reg       prev_rst_n;
  reg       prev_m_valid;
  reg       prev_m_ready;
  reg [7:0] prev_m_data;

  initial past_valid = 1'b0;

  always @(posedge clk) begin
    past_valid   <= 1'b1;
    prev_rst_n   <= rst_n;
    prev_m_valid <= m_valid;
    prev_m_ready <= m_ready;
    prev_m_data  <= m_data;
  end

  wire reset_ok  = !past_valid || prev_rst_n || !m_valid;
  wire stable_ok = !past_valid || !prev_rst_n || !rst_n || !prev_m_valid || prev_m_ready || (m_valid && (m_data == prev_m_data));
  assign prop_ok = reset_ok && stable_ok;
  assign reach_stall = past_valid && prev_rst_n && rst_n && prev_m_valid && !prev_m_ready && s_valid && s_ready;
endmodule`,
  },
  {
    id: "sync-circular-fifo-v2.0",
    benchmarkId: "sync_fifo",
    name: "Sync Circular FIFO",
    version: "2.0.0",
    topModule: "sync_fifo",
    formalTop: "sync_fifo_formal",
    proveSignal: "prop_ok",
    reachSignal: "reach_full",
    resetSignal: "rst_n",
    resetActiveLow: true,
    seqDepth: 8,
    parameterBounds: { DATA_WIDTH: [8, 16, 32], DEPTH: [4, 8, 16] },
    requirements: [
      { id: "REQ-FIFO-RESET", summary: "Reset sets count=0, empty=1, full=0." },
      { id: "REQ-FIFO-BOUND", summary: "Occupancy count never exceeds DEPTH (4)." },
      { id: "REQ-FIFO-FLAGS", summary: "empty == (count == 0) and full == (count == 4)." },
    ],
    errata: [
      {
        id: "ERR-FIFO-002",
        severity: "high",
        summary: "Write enable must be gated with !full to prevent wrap-around count overflow.",
      },
    ],
    formalHarness: `module sync_fifo_formal (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       wr_en,
  input  wire [7:0] wr_data,
  input  wire       rd_en,
  output wire [7:0] rd_data,
  output wire       full,
  output wire       empty,
  output wire [2:0] count,
  output wire       prop_ok,
  output wire       reach_full
);
  sync_fifo dut (
    .clk(clk),
    .rst_n(rst_n),
    .wr_en(wr_en),
    .wr_data(wr_data),
    .rd_en(rd_en),
    .rd_data(rd_data),
    .full(full),
    .empty(empty),
    .count(count)
  );

  reg past_valid;
  reg prev_rst_n;

  initial past_valid = 1'b0;

  always @(posedge clk) begin
    past_valid <= 1'b1;
    prev_rst_n <= rst_n;
  end

  wire reset_ok = !past_valid || prev_rst_n || (count == 3'd0 && empty && !full);
  wire bound_ok = !past_valid || (count <= 3'd4);
  wire flags_ok = (empty == (count == 3'd0)) && (full == (count == 3'd4));
  assign prop_ok = reset_ok && bound_ok && flags_ok;
  assign reach_full = past_valid && rst_n && full && wr_en && !rd_en;
endmodule`,
  },
  {
    id: "alu-core-equiv-v1.0",
    benchmarkId: "alu_equiv",
    name: "Pipelined ALU Core",
    version: "1.0.0",
    topModule: "alu_unit",
    formalTop: "alu_unit",
    proveSignal: "",
    reachSignal: "",
    resetSignal: "",
    resetActiveLow: false,
    seqDepth: 1,
    parameterBounds: { DATA_WIDTH: [8] },
    requirements: [
      { id: "REQ-ALU-EQUIV", summary: "Candidate ALU must be formally equivalent to golden RTL across all 2^18 input vectors." },
    ],
    errata: [
      {
        id: "ERR-ALU-001",
        severity: "medium",
        summary: "Two's-complement SUB (op=2'b01) requires carry-in +1 on shared adder datapath.",
      },
    ],
    formalHarness: "",
  },
];

let cachedContracts = null;

export async function getAllContracts() {
  if (cachedContracts) {
    return cachedContracts;
  }
  const enriched = [];
  for (const item of RAW_CONTRACTS) {
    const harnessSha = item.formalHarness ? await digestText(item.formalHarness) : null;
    const contractSha = await digestText(JSON.stringify({
      id: item.id,
      version: item.version,
      topModule: item.topModule,
      parameterBounds: item.parameterBounds,
      requirements: item.requirements,
      harnessSha,
    }));
    enriched.push({ ...item, contract_sha256: contractSha, harness_sha256: harnessSha });
  }
  cachedContracts = enriched;
  return enriched;
}

export async function listIpBlocks() {
  const all = await getAllContracts();
  return {
    supplier: "OpenIP Foundry",
    blocks: all.map((c) => ({
      id: c.id,
      benchmarkId: c.benchmarkId,
      name: c.name,
      version: c.version,
      topModule: c.topModule,
      contract_sha256: c.contract_sha256,
      requirementCount: c.requirements.length,
    })),
  };
}

export async function getInterfaceContract(contractId) {
  const all = await getAllContracts();
  const hit = all.find((c) => c.id === contractId || c.benchmarkId === contractId);
  if (!hit) {
    return { ok: false, reason: `Unknown IP contract: ${contractId}` };
  }
  return { ok: true, supplier: "OpenIP Foundry", contract: hit };
}

export async function getFormalHarness(contractId) {
  const all = await getAllContracts();
  const hit = all.find((c) => c.id === contractId || c.benchmarkId === contractId);
  if (!hit) {
    return { ok: false, reason: `Unknown IP contract: ${contractId}` };
  }
  return {
    ok: true,
    contractId: hit.id,
    formalTop: hit.formalTop,
    proveSignal: hit.proveSignal,
    reachSignal: hit.reachSignal,
    resetSignal: hit.resetSignal,
    resetActiveLow: hit.resetActiveLow,
    seqDepth: hit.seqDepth,
    harness_sha256: hit.harness_sha256,
    formalHarness: hit.formalHarness,
  };
}

export async function getErrata(contractId) {
  const all = await getAllContracts();
  const hit = all.find((c) => c.id === contractId || c.benchmarkId === contractId);
  if (!hit) {
    return { ok: false, reason: `Unknown IP contract: ${contractId}` };
  }
  return { ok: true, contractId: hit.id, errata: hit.errata };
}
