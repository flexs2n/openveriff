const KEYWORDS = new Set([
  "module", "endmodule", "input", "output", "inout", "wire", "reg", "assign",
  "always", "posedge", "negedge", "begin", "end", "if", "else", "case",
  "endcase", "default", "initial", "parameter", "localparam", "integer",
]);

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function highlightLine(line) {
  const tokens = line.split(/(\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+'[bdhoBDHO][0-9a-fA-F_xzXZ]+\b|\b\d+\b)/g);
  return tokens.map((tok) => {
    if (!tok) return "";
    if (KEYWORDS.has(tok)) {
      return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
    }
    if (/^\d+'[bdhoBDHO][0-9a-fA-F_xzXZ]+$/.test(tok) || /^\d+$/.test(tok)) {
      return `<span class="tok-num">${escapeHtml(tok)}</span>`;
    }
    if (/^(clk|rst_n|s_valid|s_ready|s_data|m_valid|m_ready|m_data|wr_en|rd_en|full|empty|count)$/.test(tok)) {
      return `<span class="tok-sig">${escapeHtml(tok)}</span>`;
    }
    return escapeHtml(tok);
  }).join("");
}

export function highlightVerilogHtml(source, highlightLineNumbers = new Set()) {
  const lines = String(source || "").split(/\r?\n/);
  return lines.map((line, idx) => {
    const ln = idx + 1;
    const isHit = highlightLineNumbers.has(ln);
    const body = highlightLine(line) || " ";
    return `<div class="code-line${isHit ? " is-fault" : ""}">${body}</div>`;
  }).join("");
}

export function buildLineNumbersHtml(source, highlightLineNumbers = new Set()) {
  const count = String(source || "").split(/\r?\n/).length;
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    const isHit = highlightLineNumbers.has(i);
    rows.push(`<div class="gutter-ln${isHit ? " is-fault" : ""}">${i}</div>`);
  }
  return rows.join("");
}
