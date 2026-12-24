function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function classifyCell(cellType) {
  if (/dff|sdff|adff|dlatch/i.test(cellType)) {
    return { kind: "REG", fill: "#1e3a5f", stroke: "#60a5fa", label: cellType.replace(/^\$/, "") };
  }
  if (/mux|pmux/i.test(cellType)) {
    return { kind: "MUX", fill: "#312e81", stroke: "#a78bfa", label: cellType.replace(/^\$/, "") };
  }
  if (/add|sub|mul|alu/i.test(cellType)) {
    return { kind: "ALU", fill: "#3f2e18", stroke: "#fbbf24", label: cellType.replace(/^\$/, "") };
  }
  if (/eq|ne|lt|le|gt|ge/i.test(cellType)) {
    return { kind: "CMP", fill: "#164e63", stroke: "#22d3ee", label: cellType.replace(/^\$/, "") };
  }
  if (/mem/i.test(cellType)) {
    return { kind: "MEM", fill: "#3b1d45", stroke: "#e879f9", label: cellType.replace(/^\$/, "") };
  }
  return { kind: "LOGIC", fill: "#1e293b", stroke: "#94a3b8", label: cellType.replace(/^\$/, "") };
}

export function renderSchematicSvg(yosysJson, targetModuleName) {
  const modules = yosysJson?.modules || {};
  const moduleNames = Object.keys(modules);
  const chosenName = targetModuleName && modules[targetModuleName] ? targetModuleName : moduleNames[0];
  const mod = chosenName ? modules[chosenName] : null;

  if (!mod) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160" class="ov-schematic-svg"><rect width="640" height="160" rx="8" fill="#0b101d"/><text x="320" y="84" text-anchor="middle" fill="#8b9bb4" font-family="monospace" font-size="13">No synthesized netlist JSON available</text></svg>`;
  }

  const inputs = [];
  const outputs = [];
  for (const [name, port] of Object.entries(mod.ports || {})) {
    const width = Array.isArray(port.bits) ? port.bits.length : 1;
    const entry = { name, width, bits: port.bits || [] };
    if (port.direction === "output") {
      outputs.push(entry);
    } else {
      inputs.push(entry);
    }
  }

  const cellEntries = Object.entries(mod.cells || {}).map(([name, cell]) => ({
    name,
    type: cell.type || "cell",
    meta: classifyCell(cell.type || "cell"),
    connections: cell.connections || {},
  }));

  const groupedCells = [];
  const maxIndividualCells = 12;
  if (cellEntries.length <= maxIndividualCells) {
    for (const c of cellEntries) {
      groupedCells.push({ title: c.meta.label, subtitle: c.meta.kind, count: 1, meta: c.meta, bits: Object.values(c.connections).flat() });
    }
  } else {
    const buckets = new Map();
    for (const c of cellEntries) {
      const key = c.meta.kind;
      if (!buckets.has(key)) {
        buckets.set(key, { title: `${key} Cluster`, subtitle: c.meta.label, count: 0, meta: c.meta, bits: [] });
      }
      const bucket = buckets.get(key);
      bucket.count += 1;
      for (const bit of Object.values(c.connections).flat()) {
        if (bucket.bits.length < 40) {
          bucket.bits.push(bit);
        }
      }
    }
    for (const bucket of buckets.values()) {
      groupedCells.push(bucket);
    }
  }

  const colCount = Math.min(3, Math.max(1, Math.ceil(groupedCells.length / 4)));
  const rowsPerCol = Math.max(1, Math.ceil(groupedCells.length / colCount));
  const maxSidePorts = Math.max(inputs.length, outputs.length, 1);
  const contentRows = Math.max(maxSidePorts, rowsPerCol);

  const width = 820;
  const height = Math.max(280, 92 + contentRows * 46);
  const boxX = 165;
  const boxY = 44;
  const boxW = width - 330;
  const boxH = height - 68;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="ov-schematic-svg" role="img" aria-label="Synthesized RTL circuit schematic for ${escapeXml(chosenName)}">`,
    `<rect width="${width}" height="${height}" rx="10" fill="#0b101d"/>`,
    `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="10" fill="#111827" stroke="#334155" stroke-width="1.5"/>`,
    `<text x="${boxX + 14}" y="${boxY - 12}" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="700">module ${escapeXml(chosenName)} (${cellEntries.length} synthesized cells)</text>`,
  ];

  const inputCoords = [];
  const inputGap = boxH / (inputs.length + 1);
  for (let i = 0; i < inputs.length; i += 1) {
    const port = inputs[i];
    const y = boxY + inputGap * (i + 1);
    inputCoords.push({ ...port, x: boxX, y });
    parts.push(
      `<line x1="128" y1="${y}" x2="${boxX}" y2="${y}" stroke="#38bdf8" stroke-width="1.6"/>`,
      `<circle cx="${boxX}" cy="${y}" r="3.5" fill="#38bdf8"/>`,
      `<text x="120" y="${y + 4}" text-anchor="end" fill="#cbd5e1" font-family="monospace" font-size="11">${escapeXml(port.name)}${port.width > 1 ? `[${port.width - 1}:0]` : ""}</text>`,
    );
  }

  const outputCoords = [];
  const outputGap = boxH / (outputs.length + 1);
  for (let i = 0; i < outputs.length; i += 1) {
    const port = outputs[i];
    const y = boxY + outputGap * (i + 1);
    outputCoords.push({ ...port, x: boxX + boxW, y });
    parts.push(
      `<line x1="${boxX + boxW}" y1="${y}" x2="${width - 128}" y2="${y}" stroke="#34d399" stroke-width="1.6"/>`,
      `<circle cx="${boxX + boxW}" cy="${y}" r="3.5" fill="#34d399"/>`,
      `<text x="${width - 120}" y="${y + 4}" text-anchor="start" fill="#cbd5e1" font-family="monospace" font-size="11">${escapeXml(port.name)}${port.width > 1 ? `[${port.width - 1}:0]` : ""}</text>`,
    );
  }

  const cellW = 124;
  const cellH = 38;
  const colSpan = boxW / (colCount + 1);
  const placedCells = groupedCells.map((cell, idx) => {
    const col = Math.floor(idx / rowsPerCol);
    const row = idx % rowsPerCol;
    const cx = boxX + colSpan * (col + 1) - cellW / 2;
    const rowGap = boxH / (rowsPerCol + 1);
    const cy = boxY + rowGap * (row + 1) - cellH / 2;
    return { ...cell, x: cx, y: cy, w: cellW, h: cellH, bitSet: new Set(cell.bits.filter((b) => typeof b === "number")) };
  });

  for (const inp of inputCoords) {
    const inBits = new Set(inp.bits.filter((b) => typeof b === "number"));
    for (const cell of placedCells) {
      let connected = false;
      for (const b of inBits) {
        if (cell.bitSet.has(b)) {
          connected = true;
          break;
        }
      }
      if (connected) {
        const midX = (inp.x + cell.x) / 2;
        parts.push(`<path d="M ${inp.x} ${inp.y} C ${midX} ${inp.y}, ${midX} ${cell.y + cell.h / 2}, ${cell.x} ${cell.y + cell.h / 2}" fill="none" stroke="rgba(56,189,248,0.28)" stroke-width="1.2"/>`);
      }
    }
  }

  for (const out of outputCoords) {
    const outBits = new Set(out.bits.filter((b) => typeof b === "number"));
    for (const cell of placedCells) {
      let connected = false;
      for (const b of outBits) {
        if (cell.bitSet.has(b)) {
          connected = true;
          break;
        }
      }
      if (connected) {
        const startX = cell.x + cell.w;
        const startY = cell.y + cell.h / 2;
        const midX = (startX + out.x) / 2;
        parts.push(`<path d="M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${out.y}, ${out.x} ${out.y}" fill="none" stroke="rgba(52,211,153,0.32)" stroke-width="1.2"/>`);
      }
    }
  }

  for (const cell of placedCells) {
    const countBadge = cell.count > 1 ? ` ×${cell.count}` : "";
    parts.push(
      `<rect x="${cell.x}" y="${cell.y}" width="${cell.w}" height="${cell.h}" rx="6" fill="${cell.meta.fill}" stroke="${cell.meta.stroke}" stroke-width="1.4"/>`,
      `<text x="${cell.x + cell.w / 2}" y="${cell.y + 16}" text-anchor="middle" fill="#f8fafc" font-family="monospace" font-size="11" font-weight="700">${escapeXml(cell.title)}${countBadge}</text>`,
      `<text x="${cell.x + cell.w / 2}" y="${cell.y + 30}" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="9">${escapeXml(cell.subtitle)}</text>`,
    );
  }

  parts.push("</svg>");
  return parts.join("");
}
