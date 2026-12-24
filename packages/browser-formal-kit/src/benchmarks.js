export const BENCHMARKS = {
  axi_stream_skid: {
    id: "axi_stream_skid",
    name: "AXI-Stream Skid Buffer",
    version: "v1.2",
    topModule: "axi_stream_skid",
    mode: "formal",
    supplierContractId: "axi4-stream-skid-v1.2",
    summary: "Streaming valid/ready pipeline buffer. Catches a real backpressure data-corruption defect under downstream stall.",
    requirements: [
      {
        id: "REQ-AXIS-RESET",
        title: "Reset Clears Output Valid",
        plainText: "After reset is asserted, the buffer returns to empty with m_valid low.",
        priority: "mandatory",
      },
      {
        id: "REQ-AXIS-STABLE",
        title: "Backpressure Data Stability",
        plainText: "While downstream stalls (m_valid high and m_ready low), both m_valid and m_data must remain unchanged.",
        priority: "mandatory",
      },
      {
        id: "REQ-AXIS-READY",
        title: "No Silent Skid Overwrite",
        plainText: "The buffer deasserts s_ready whenever its internal skid slot is full so accepted beats are never overwritten.",
        priority: "mandatory",
      },
    ],
    assumptions: [
      "Synchronous active-low reset rst_n is asserted on cycle 0",
      "Single clock domain rising-edge clk",
      "Backpressure stall condition is reachable (checked by Vacuity Guard)",
    ],
    buggyRtl: `module axi_stream_skid (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       s_valid,
  output wire       s_ready,
  input  wire [7:0] s_data,
  output reg        m_valid,
  input  wire       m_ready,
  output reg  [7:0] m_data
);
  reg       skid_valid;
  reg [7:0] skid_data;

  assign s_ready = !skid_valid;

  always @(posedge clk) begin
    if (!rst_n) begin
      m_valid    <= 1'b0;
      m_data     <= 8'h00;
      skid_valid <= 1'b0;
      skid_data  <= 8'h00;
    end else begin
      if (m_valid && !m_ready) begin
        if (s_valid && s_ready) begin
          skid_valid <= 1'b1;
          skid_data  <= s_data;
          m_data     <= s_data;
        end
      end else begin
        if (skid_valid) begin
          m_valid    <= 1'b1;
          m_data     <= skid_data;
          skid_valid <= 1'b0;
        end else if (s_valid) begin
          m_valid <= 1'b1;
          m_data  <= s_data;
        end else begin
          m_valid <= 1'b0;
        end
      end
    end
  end
endmodule`,
    fixedRtl: `module axi_stream_skid (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       s_valid,
  output wire       s_ready,
  input  wire [7:0] s_data,
  output reg        m_valid,
  input  wire       m_ready,
  output reg  [7:0] m_data
);
  reg       skid_valid;
  reg [7:0] skid_data;

  assign s_ready = !skid_valid;

  always @(posedge clk) begin
    if (!rst_n) begin
      m_valid    <= 1'b0;
      m_data     <= 8'h00;
      skid_valid <= 1'b0;
      skid_data  <= 8'h00;
    end else begin
      if (m_valid && !m_ready) begin
        if (s_valid && s_ready) begin
          skid_valid <= 1'b1;
          skid_data  <= s_data;
        end
      end else begin
        if (skid_valid) begin
          m_valid    <= 1'b1;
          m_data     <= skid_data;
          skid_valid <= 1'b0;
        end else if (s_valid) begin
          m_valid <= 1'b1;
          m_data  <= s_data;
        end else begin
          m_valid <= 1'b0;
        end
      end
    end
  end
endmodule`,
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
    rogueVacuousHarness: `module axi_stream_skid_formal (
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

  assign prop_ok = 1'b1;
  assign reach_stall = 1'b0;
endmodule`,
    formalTop: "axi_stream_skid_formal",
    proveSignal: "prop_ok",
    reachSignal: "reach_stall",
    resetSignal: "rst_n",
    resetActiveLow: true,
    seqDepth: 8,
  },

  sync_fifo: {
    id: "sync_fifo",
    name: "Sync Circular FIFO",
    version: "v2.0",
    topModule: "sync_fifo",
    mode: "formal",
    supplierContractId: "sync-circular-fifo-v2.0",
    summary: "4-entry synchronous circular FIFO. Catches a write-when-full occupancy overflow defect.",
    requirements: [
      {
        id: "REQ-FIFO-RESET",
        title: "Reset Clears Occupancy",
        plainText: "Reset forces count to 0, empty high, and full low.",
        priority: "mandatory",
      },
      {
        id: "REQ-FIFO-BOUND",
        title: "Occupancy Capacity Invariant",
        plainText: "FIFO count must never exceed depth 4, even under sustained write-when-full stimulus.",
        priority: "mandatory",
      },
      {
        id: "REQ-FIFO-FLAGS",
        title: "Exact Full/Empty Flag Consistency",
        plainText: "empty equals (count == 0) and full equals (count == 4) on every cycle.",
        priority: "mandatory",
      },
    ],
    assumptions: [
      "Synchronous active-low reset rst_n is asserted on cycle 0",
      "Depth is fixed at 4 entries",
      "Full state is reachable (checked by Vacuity Guard)",
    ],
    buggyRtl: `module sync_fifo (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       wr_en,
  input  wire [7:0] wr_data,
  input  wire       rd_en,
  output reg  [7:0] rd_data,
  output wire       full,
  output wire       empty,
  output reg  [2:0] count
);
  reg [7:0] mem [0:3];
  reg [1:0] wr_ptr;
  reg [1:0] rd_ptr;

  assign empty = (count == 3'd0);
  assign full  = (count == 3'd4);

  wire do_wr = wr_en;
  wire do_rd = rd_en && !empty;

  always @(posedge clk) begin
    if (!rst_n) begin
      wr_ptr  <= 2'd0;
      rd_ptr  <= 2'd0;
      count   <= 3'd0;
      rd_data <= 8'h00;
    end else begin
      if (do_wr) begin
        mem[wr_ptr] <= wr_data;
        wr_ptr      <= wr_ptr + 2'd1;
      end
      if (do_rd) begin
        rd_data <= mem[rd_ptr];
        rd_ptr  <= rd_ptr + 2'd1;
      end
      case ({do_wr, do_rd})
        2'b10: count <= count + 3'd1;
        2'b01: count <= count - 3'd1;
        default: count <= count;
      endcase
    end
  end
endmodule`,
    fixedRtl: `module sync_fifo (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       wr_en,
  input  wire [7:0] wr_data,
  input  wire       rd_en,
  output reg  [7:0] rd_data,
  output wire       full,
  output wire       empty,
  output reg  [2:0] count
);
  reg [7:0] mem [0:3];
  reg [1:0] wr_ptr;
  reg [1:0] rd_ptr;

  assign empty = (count == 3'd0);
  assign full  = (count == 3'd4);

  wire do_wr = wr_en && !full;
  wire do_rd = rd_en && !empty;

  always @(posedge clk) begin
    if (!rst_n) begin
      wr_ptr  <= 2'd0;
      rd_ptr  <= 2'd0;
      count   <= 3'd0;
      rd_data <= 8'h00;
    end else begin
      if (do_wr) begin
        mem[wr_ptr] <= wr_data;
        wr_ptr      <= wr_ptr + 2'd1;
      end
      if (do_rd) begin
        rd_data <= mem[rd_ptr];
        rd_ptr  <= rd_ptr + 2'd1;
      end
      case ({do_wr, do_rd})
        2'b10: count <= count + 3'd1;
        2'b01: count <= count - 3'd1;
        default: count <= count;
      endcase
    end
  end
endmodule`,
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
    rogueVacuousHarness: `module sync_fifo_formal (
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

  assign prop_ok = 1'b1;
  assign reach_full = 1'b0;
endmodule`,
    formalTop: "sync_fifo_formal",
    proveSignal: "prop_ok",
    reachSignal: "reach_full",
    resetSignal: "rst_n",
    resetActiveLow: true,
    seqDepth: 8,
  },

  alu_equiv: {
    id: "alu_equiv",
    name: "ALU Refactoring Equivalence",
    version: "v1.0",
    topModule: "alu_unit",
    mode: "equivalence",
    supplierContractId: "alu-core-equiv-v1.0",
    summary: "Formal Logic Equivalence Check (equiv_make + equiv_simple) comparing an optimized candidate ALU against its golden specification.",
    requirements: [
      {
        id: "REQ-ALU-EQUIV",
        title: "Exact I/O Functional Equivalence",
        plainText: "Optimized candidate ALU outputs (y, zero, carry) must match golden RTL for all 2^18 input combinations.",
        priority: "mandatory",
      },
      {
        id: "REQ-ALU-LINT",
        title: "Clean Combinational Structure",
        plainText: "No inferred latches, undriven wires, or combinational loops.",
        priority: "mandatory",
      },
    ],
    assumptions: [
      "Combinational equivalence over full 8-bit a, 8-bit b, and 2-bit op space",
      "Identical port widths and active polarities between gold and candidate",
    ],
    goldenRtl: `module alu_unit (
  input  wire [1:0] op,
  input  wire [7:0] a,
  input  wire [7:0] b,
  output reg  [7:0] y,
  output reg        carry,
  output wire       zero
);
  reg [8:0] wide;

  always @(*) begin
    wide  = 9'd0;
    y     = 8'd0;
    carry = 1'b0;
    case (op)
      2'b00: begin
        wide  = {1'b0, a} + {1'b0, b};
        y     = wide[7:0];
        carry = wide[8];
      end
      2'b01: begin
        wide  = {1'b0, a} + {1'b0, ~b} + 9'd1;
        y     = wide[7:0];
        carry = wide[8];
      end
      2'b10: begin
        y     = a ^ b;
        carry = 1'b0;
      end
      default: begin
        y     = a & b;
        carry = 1'b0;
      end
    endcase
  end

  assign zero = (y == 8'd0);
endmodule`,
    buggyRtl: `module alu_unit (
  input  wire [1:0] op,
  input  wire [7:0] a,
  input  wire [7:0] b,
  output wire [7:0] y,
  output wire       carry,
  output wire       zero
);
  wire       is_sub   = (op == 2'b01);
  wire [7:0] b_eff    = is_sub ? ~b : b;
  wire [8:0] sum_wide = {1'b0, a} + {1'b0, b_eff};
  wire [7:0] logic_y  = (op == 2'b10) ? (a ^ b) : (a & b);

  assign y     = op[1] ? logic_y : sum_wide[7:0];
  assign carry = op[1] ? 1'b0 : sum_wide[8];
  assign zero  = (y == 8'd0);
endmodule`,
    fixedRtl: `module alu_unit (
  input  wire [1:0] op,
  input  wire [7:0] a,
  input  wire [7:0] b,
  output wire [7:0] y,
  output wire       carry,
  output wire       zero
);
  wire       is_sub   = (op == 2'b01);
  wire [7:0] b_eff    = is_sub ? ~b : b;
  wire [8:0] sum_wide = {1'b0, a} + {1'b0, b_eff} + {8'd0, is_sub};
  wire [7:0] logic_y  = (op == 2'b10) ? (a ^ b) : (a & b);

  assign y     = op[1] ? logic_y : sum_wide[7:0];
  assign carry = op[1] ? 1'b0 : sum_wide[8];
  assign zero  = (y == 8'd0);
endmodule`,
    formalHarness: "",
    rogueVacuousHarness: "",
    formalTop: "alu_unit",
    proveSignal: "",
    reachSignal: "",
    resetSignal: "",
    resetActiveLow: false,
    seqDepth: 1,
  },
};

export function listBenchmarkSummaries() {
  return Object.values(BENCHMARKS).map((item) => ({
    id: item.id,
    name: item.name,
    version: item.version,
    topModule: item.topModule,
    mode: item.mode,
    supplierContractId: item.supplierContractId,
    summary: item.summary,
    requirementCount: item.requirements.length,
  }));
}

export function getBenchmark(id) {
  return Object.hasOwn(BENCHMARKS, id) ? BENCHMARKS[id] : null;
}
