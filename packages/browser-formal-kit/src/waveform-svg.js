import { formatSignalValue } from "./vcd-parser.js";

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function selectDisplaySignals(signals, maxSignals) {
  const priorityOrder = [
    "clk",
    "rst_n",
    "s_valid",
    "s_ready",
    "s_data",
    "m_valid",
    "m_ready",
    "m_data",
    "wr_en",
    "wr_data",
    "rd_en",
    "rd_data",
    "full",
    "empty",
    "count",
    "prop_ok",
    "reach_stall",
    "reach_full",
  ];
  const filtered = signals.filter((sig) => !sig.name.startsWith("$") && !sig.name.startsWith("_"));
  const sorted = [...filtered].sort((a, b) => {
    const idxA = priorityOrder.indexOf(a.name);
    const idxB = priorityOrder.indexOf(b.name);
    if (idxA !== -1 && idxB !== -1) {
      return idxA - idxB;
    }
    if (idxA !== -1) {
      return -1;
    }
    if (idxB !== -1) {
      return 1;
    }
    return a.name.localeCompare(b.name);
  });
  return sorted.slice(0, maxSignals);
}

export function renderWaveformSvg(parsedVcd, options = {}) {
  const cycles = parsedVcd?.cycles || [];
  const signals = selectDisplaySignals(parsedVcd?.signals || [], options.maxSignals || 14);
  if (cycles.length === 0 || signals.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 120" class="ov-waveform-svg"><rect width="640" height="120" rx="8" fill="#0d1321"/><text x="320" y="64" text-anchor="middle" fill="#8b9bb4" font-family="monospace" font-size="13">No counterexample waveform trace available</text></svg>`;
  }

  const failingCycle = typeof options.failingCycle === "number" ? options.failingCycle : cycles.length - 1;
  const labelWidth = 148;
  const cellWidth = 74;
  const rowHeight = 36;
  const headerHeight = 32;
  const paddingRight = 24;
  const width = labelWidth + cycles.length * cellWidth + paddingRight;
  const height = headerHeight + signals.length * rowHeight + 16;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="ov-waveform-svg" role="img" aria-label="Formal counterexample signal waveform">`,
    `<rect width="${width}" height="${height}" rx="8" fill="#0b101d"/>`,
  ];

  if (failingCycle >= 0 && failingCycle < cycles.length) {
    const fx = labelWidth + failingCycle * cellWidth;
    parts.push(
      `<rect x="${fx}" y="0" width="${cellWidth}" height="${height}" fill="rgba(239,68,68,0.16)"/>`,
      `<line x1="${fx}" y1="0" x2="${fx}" y2="${height}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="4 3"/>`,
      `<text x="${fx + cellWidth / 2}" y="14" text-anchor="middle" fill="#fca5a5" font-family="monospace" font-size="10" font-weight="700">FAIL T${failingCycle}</text>`,
    );
  }

  for (let c = 0; c < cycles.length; c += 1) {
    const x = labelWidth + c * cellWidth;
    parts.push(
      `<line x1="${x}" y1="${headerHeight}" x2="${x}" y2="${height - 8}" stroke="#1e293b" stroke-width="1"/>`,
      `<text x="${x + cellWidth / 2}" y="${headerHeight - 6}" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="11">C${c}</text>`,
    );
  }

  for (let r = 0; r < signals.length; r += 1) {
    const sig = signals[r];
    const yTop = headerHeight + r * rowHeight;
    const yMid = yTop + rowHeight / 2;
    const isProp = sig.name === "prop_ok";
    const rowBg = r % 2 === 0 ? "rgba(15,23,42,0.45)" : "transparent";

    parts.push(
      `<rect x="0" y="${yTop}" width="${width}" height="${rowHeight}" fill="${rowBg}"/>`,
      `<line x1="0" y1="${yTop + rowHeight}" x2="${width}" y2="${yTop + rowHeight}" stroke="#172033" stroke-width="1"/>`,
      `<text x="12" y="${yMid + 4}" fill="${isProp ? "#f87171" : "#e2e8f0"}" font-family="monospace" font-size="12" font-weight="${isProp ? "700" : "500"}">${escapeXml(sig.name)}${sig.width > 1 ? `[${sig.width - 1}:0]` : ""}</text>`,
    );

    if (sig.width === 1) {
      const yHigh = yTop + 8;
      const yLow = yTop + rowHeight - 8;
      const pathSegments = [];
      let prevY = null;
      for (let c = 0; c < cycles.length; c += 1) {
        const val = sig.values[c];
        const x0 = labelWidth + c * cellWidth;
        const x1 = x0 + cellWidth;
        const y = val === "1" ? yHigh : yLow;
        if (prevY === null) {
          pathSegments.push(`M ${x0} ${y} L ${x1} ${y}`);
        } else {
          if (prevY !== y) {
            pathSegments.push(`L ${x0} ${y}`);
          }
          pathSegments.push(`L ${x1} ${y}`);
        }
        prevY = y;
      }
      const strokeColor = isProp ? "#f87171" : "#38bdf8";
      parts.push(`<path d="${pathSegments.join(" ")}" fill="none" stroke="${strokeColor}" stroke-width="2"/>`);
    } else {
      const yHigh = yTop + 7;
      const yLow = yTop + rowHeight - 7;
      const bevel = 6;
      for (let c = 0; c < cycles.length; c += 1) {
        const val = sig.values[c];
        const x0 = labelWidth + c * cellWidth;
        const x1 = x0 + cellWidth;
        const label = formatSignalValue(val, sig.width);
        const isFailCell = c === failingCycle;
        const fill = isFailCell ? "rgba(239,68,68,0.22)" : "rgba(56,189,248,0.12)";
        const stroke = isFailCell ? "#f87171" : "#38bdf8";
        const points = `${x0},${yMid} ${x0 + bevel},${yHigh} ${x1 - bevel},${yHigh} ${x1},${yMid} ${x1 - bevel},${yLow} ${x0 + bevel},${yLow}`;
        parts.push(
          `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>`,
          `<text x="${x0 + cellWidth / 2}" y="${yMid + 4}" text-anchor="middle" fill="#f1f5f9" font-family="monospace" font-size="11">${escapeXml(label)}</text>`,
        );
      }
    }
  }

  parts.push("</svg>");
  return parts.join("");
}
