import { formatSignalValue } from "./vcd-parser.js";

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatWithRadix(bits, width, radix) {
  if (!bits) return "x";
  if (width === 1) return bits;
  if (/[xz]/i.test(bits)) return `b${bits}`;
  const num = Number.parseInt(bits, 2);
  if (Number.isNaN(num)) return bits;
  if (radix === "dec") return String(num);
  if (radix === "bin") return `b${bits.padStart(width, "0")}`;
  return formatSignalValue(bits, width);
}

function selectDisplaySignals(signals, maxSignals, filterText) {
  const priorityOrder = [
    "clk",
    "rst_n",
    "s_valid",
    "s_ready",
    "s_data",
    "m_valid",
    "m_ready",
    "m_data",
    "dut.skid_valid",
    "dut.skid_data",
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
  const topNames = new Set(signals.map((s) => s.name).filter((n) => !n.includes(".")));
  const query = String(filterText || "").trim().toLowerCase();
  const filtered = signals.filter((sig) => {
    if (sig.name.startsWith("$") || sig.name.startsWith("_")) return false;
    if (sig.name.startsWith("dut.") && topNames.has(sig.name.slice(4))) return false;
    if (query && !sig.name.toLowerCase().includes(query)) return false;
    return true;
  });
  const sorted = [...filtered].sort((a, b) => {
    const idxA = priorityOrder.indexOf(a.name);
    const idxB = priorityOrder.indexOf(b.name);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
  return sorted.slice(0, maxSignals);
}

export function renderWaveformSvg(parsedVcd, options = {}) {
  const cycles = parsedVcd?.cycles || [];
  const radix = options.radix || "hex";
  const zoom = Number(options.zoom) || 1;
  const signals = selectDisplaySignals(parsedVcd?.signals || [], options.maxSignals || 16, options.filter || "");
  if (cycles.length === 0 || signals.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 120" class="ov-waveform-svg"><rect width="680" height="120" fill="#0b0d10"/><text x="340" y="64" text-anchor="middle" fill="#6e7681" font-family="ui-monospace,Consolas,monospace" font-size="12">NO COUNTEREXAMPLE TRACE LOADED</text></svg>`;
  }

  const failingCycle = typeof options.failingCycle === "number" ? options.failingCycle : cycles.length - 1;
  const isCoverTrace = options.highlightKind === "cover";
  const accentHex = isCoverTrace ? "#2ea043" : "#e5534b";
  const accentFill = isCoverTrace ? "rgba(46,160,67,0.14)" : "rgba(229,83,75,0.13)";
  const accentHeadFill = isCoverTrace ? "rgba(46,160,67,0.22)" : "rgba(229,83,75,0.22)";
  const accentPolyFill = isCoverTrace ? "rgba(46,160,67,0.18)" : "rgba(229,83,75,0.18)";
  const highlightPrefix = isCoverTrace ? "HIT T" : "FAIL T";
  const cursorCycle = typeof options.cursorCycle === "number" && options.cursorCycle >= 0 && options.cursorCycle < cycles.length
    ? options.cursorCycle
    : failingCycle;

  const nameWidth = 166;
  const valWidth = 64;
  const labelWidth = nameWidth + valWidth;
  const cellWidth = Math.round(54 * zoom);
  const rowHeight = 30;
  const headerHeight = 28;
  const paddingRight = 16;
  const width = labelWidth + cycles.length * cellWidth + paddingRight;
  const height = headerHeight + signals.length * rowHeight + 8;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="ov-waveform-svg" role="img" aria-label="Formal counterexample signal waveform">`,
    `<rect width="${width}" height="${height}" fill="#0b0d10"/>`,
    `<rect x="0" y="0" width="${labelWidth}" height="${height}" fill="#111419"/>`,
    `<line x1="${nameWidth}" y1="0" x2="${nameWidth}" y2="${height}" stroke="#262c36" stroke-width="1"/>`,
    `<line x1="${labelWidth}" y1="0" x2="${labelWidth}" y2="${height}" stroke="#30363d" stroke-width="1"/>`,
    `<line x1="0" y1="${headerHeight}" x2="${width}" y2="${headerHeight}" stroke="#262c36" stroke-width="1"/>`,
    `<text x="10" y="18" fill="#8b949e" font-family="ui-monospace,Consolas,monospace" font-size="10" font-weight="700">SIGNAL</text>`,
    `<text x="${nameWidth + 8}" y="18" fill="#d29922" font-family="ui-monospace,Consolas,monospace" font-size="10" font-weight="700">@C${cursorCycle}</text>`,
  ];

  if (failingCycle >= 0 && failingCycle < cycles.length) {
    const fx = labelWidth + failingCycle * cellWidth;
    parts.push(
      `<rect x="${fx}" y="${headerHeight}" width="${cellWidth}" height="${height - headerHeight}" fill="${accentFill}"/>`,
      `<rect x="${fx}" y="0" width="${cellWidth}" height="${headerHeight}" fill="${accentHeadFill}"/>`,
    );
  }

  if (cursorCycle >= 0 && cursorCycle < cycles.length) {
    const cx = labelWidth + cursorCycle * cellWidth;
    parts.push(
      `<rect x="${cx}" y="${headerHeight}" width="${cellWidth}" height="${height - headerHeight}" fill="rgba(210,153,34,0.09)"/>`,
      `<line x1="${cx}" y1="0" x2="${cx}" y2="${height}" stroke="#d29922" stroke-width="1.5"/>`,
    );
  }

  for (let c = 0; c < cycles.length; c += 1) {
    const x = labelWidth + c * cellWidth;
    const isFail = c === failingCycle;
    const isCur = c === cursorCycle;
    const textColor = isFail ? accentHex : isCur ? "#d29922" : "#8b949e";
    parts.push(
      `<line x1="${x}" y1="${headerHeight}" x2="${x}" y2="${height}" stroke="#1c212b" stroke-width="1"/>`,
      `<rect x="${x}" y="0" width="${cellWidth}" height="${headerHeight}" fill="transparent" data-cycle="${c}" style="cursor:pointer"/>`,
      `<text x="${x + cellWidth / 2}" y="18" text-anchor="middle" fill="${textColor}" font-family="ui-monospace,Consolas,monospace" font-size="10" font-weight="${isFail || isCur ? "700" : "500"}" data-cycle="${c}" style="cursor:pointer">${isFail ? `${highlightPrefix}${c}` : `C${c}`}</text>`,
    );
  }

  for (let r = 0; r < signals.length; r += 1) {
    const sig = signals[r];
    const yTop = headerHeight + r * rowHeight;
    const yMid = yTop + rowHeight / 2;
    const isProp = sig.name === "prop_ok";
    const curVal = formatWithRadix(sig.values[cursorCycle], sig.width, radix);
    const rowBg = r % 2 === 0 ? "rgba(255,255,255,0.015)" : "transparent";

    const rawLabel = `${sig.name}${sig.width > 1 ? `[${sig.width - 1}:0]` : ""}`;
    const shownLabel = rawLabel.length > 22 ? `${rawLabel.slice(0, 21)}…` : rawLabel;
    parts.push(
      `<rect x="${labelWidth}" y="${yTop}" width="${width - labelWidth}" height="${rowHeight}" fill="${rowBg}"/>`,
      `<line x1="0" y1="${yTop + rowHeight}" x2="${width}" y2="${yTop + rowHeight}" stroke="#1c212b" stroke-width="1"/>`,
      `<text x="10" y="${yMid + 3}" fill="${isProp ? "#f85149" : "#e6edf3"}" font-family="ui-monospace,Consolas,monospace" font-size="11" font-weight="${isProp ? "700" : "500"}">${escapeXml(shownLabel)}</text>`,
      `<text x="${nameWidth + 8}" y="${yMid + 3}" fill="${isProp && curVal === "0" ? "#f85149" : "#d29922"}" font-family="ui-monospace,Consolas,monospace" font-size="11">${escapeXml(curVal)}</text>`,
    );

    if (sig.width === 1) {
      const yHigh = yTop + 6;
      const yLow = yTop + rowHeight - 6;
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
          if (prevY !== y) pathSegments.push(`L ${x0} ${y}`);
          pathSegments.push(`L ${x1} ${y}`);
        }
        prevY = y;
      }
      const strokeColor = isProp ? "#f85149" : sig.name === "clk" ? "#6e7681" : "#3fb950";
      parts.push(`<path d="${pathSegments.join(" ")}" fill="none" stroke="${strokeColor}" stroke-width="1.6"/>`);
    } else {
      const yHigh = yTop + 5;
      const yLow = yTop + rowHeight - 5;
      const bevel = 5;
      for (let c = 0; c < cycles.length; c += 1) {
        const val = sig.values[c];
        const x0 = labelWidth + c * cellWidth;
        const x1 = x0 + cellWidth;
        const label = formatWithRadix(val, sig.width, radix);
        const isFailCell = c === failingCycle;
        const fill = isFailCell ? accentPolyFill : "rgba(88,166,255,0.09)";
        const stroke = isFailCell ? accentHex : "#58a6ff";
        const points = `${x0},${yMid} ${x0 + bevel},${yHigh} ${x1 - bevel},${yHigh} ${x1},${yMid} ${x1 - bevel},${yLow} ${x0 + bevel},${yLow}`;
        parts.push(
          `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="1.1" data-cycle="${c}" style="cursor:pointer"/>`,
          `<text x="${x0 + cellWidth / 2}" y="${yMid + 3}" text-anchor="middle" fill="#e6edf3" font-family="ui-monospace,Consolas,monospace" font-size="10" data-cycle="${c}" style="cursor:pointer">${escapeXml(label)}</text>`,
        );
      }
    }

    for (let c = 0; c < cycles.length; c += 1) {
      const x0 = labelWidth + c * cellWidth;
      parts.push(`<rect x="${x0}" y="${yTop}" width="${cellWidth}" height="${rowHeight}" fill="transparent" data-cycle="${c}" style="cursor:pointer"/>`);
    }
  }

  parts.push("</svg>");
  return parts.join("");
}
