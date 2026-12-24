function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function classifyCell(cellType) {
  if (/dff|sdff|adff|dlatch/i.test(cellType)) {
    return { kind: "REG", fill: "#161b26", stroke: "#bc8cff", label: cellType.replace(/^\$/, "") };
  }
  if (/mux|pmux/i.test(cellType)) {
    return { kind: "MUX", fill: "#141b24", stroke: "#58a6ff", label: cellType.replace(/^\$/, "") };
  }
  if (/add|sub|mul|alu/i.test(cellType)) {
    return { kind: "ALU", fill: "#1f1a12", stroke: "#d29922", label: cellType.replace(/^\$/, "") };
  }
  if (/eq|ne|lt|le|gt|ge/i.test(cellType)) {
    return { kind: "CMP", fill: "#112022", stroke: "#39c5cf", label: cellType.replace(/^\$/, "") };
  }
  if (/mem/i.test(cellType)) {
    return { kind: "MEM", fill: "#211424", stroke: "#f778ba", label: cellType.replace(/^\$/, "") };
  }
  return { kind: "GATE", fill: "#161a21", stroke: "#6e7681", label: cellType.replace(/^\$/, "") };
}

export function renderSchematicSvg(yosysJson, targetModuleName, options = {}) {
  const modules = yosysJson?.modules || {};
  const moduleNames = Object.keys(modules);
  const chosenName = targetModuleName && modules[targetModuleName] ? targetModuleName : moduleNames[0];
  const mod = chosenName ? modules[chosenName] : null;
  const selectedKind = options.selectedKind || "";

  if (!mod) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 160" class="ov-schematic-svg"><rect width="680" height="160" fill="#0b0d10"/><text x="340" y="84" text-anchor="middle" fill="#6e7681" font-family="ui-monospace,Consolas,monospace" font-size="12">RUN ELABORATE TO SYNTHESIZE RTLIL SCHEMATIC</text></svg>`;
  }

  const inputs = [];
  const outputs = [];
  for (const [name, port] of Object.entries(mod.ports || {})) {
    const width = Array.isArray(port.bits) ? port.bits.length : 1;
    const entry = { name, width, bits: port.bits || [] };
    if (port.direction === "output") outputs.push(entry);
    else inputs.push(entry);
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
    for (let idx = 0; idx < cellEntries.length; idx += 1) {
      const c = cellEntries[idx];
      groupedCells.push({
        id: `${c.meta.kind}-${idx}`,
        title: c.meta.label,
        subtitle: c.meta.kind,
        count: 1,
        meta: c.meta,
        bits: Object.values(c.connections).flat(),
        types: [c.type],
      });
    }
  } else {
    const buckets = new Map();
    for (const c of cellEntries) {
      const key = c.meta.kind;
      if (!buckets.has(key)) {
        buckets.set(key, { id: key, title: `${key} BLOCK`, subtitle: c.meta.label, count: 0, meta: c.meta, bits: [], types: new Set() });
      }
      const bucket = buckets.get(key);
      bucket.count += 1;
      bucket.types.add(c.type);
      for (const bit of Object.values(c.connections).flat()) {
        if (bucket.bits.length < 48) bucket.bits.push(bit);
      }
    }
    for (const bucket of buckets.values()) {
      groupedCells.push({ ...bucket, types: Array.from(bucket.types) });
    }
  }

  const colCount = Math.min(3, Math.max(1, Math.ceil(groupedCells.length / 4)));
  const rowsPerCol = Math.max(1, Math.ceil(groupedCells.length / colCount));
  const maxSidePorts = Math.max(inputs.length, outputs.length, 1);
  const contentRows = Math.max(maxSidePorts, rowsPerCol);

  const width = 820;
  const height = Math.max(260, 80 + contentRows * 42);
  const boxX = 160;
  const boxY = 38;
  const boxW = width - 320;
  const boxH = height - 56;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="ov-schematic-svg" role="img" aria-label="Synthesized RTL circuit schematic for ${escapeXml(chosenName)}">`,
    `<defs><pattern id="ov-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#14181f" stroke-width="1"/></pattern></defs>`,
    `<rect width="${width}" height="${height}" fill="#0b0d10"/>`,
    `<rect width="${width}" height="${height}" fill="url(#ov-grid)"/>`,
    `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="4" fill="#111419" stroke="#30363d" stroke-width="1.2"/>`,
    `<text x="${boxX + 10}" y="${boxY - 10}" fill="#e6edf3" font-family="ui-monospace,Consolas,monospace" font-size="11" font-weight="700">MODULE ${escapeXml(chosenName)}  ·  ${cellEntries.length} CELLS  ·  ${inputs.length} IN / ${outputs.length} OUT</text>`,
  ];

  const inputCoords = [];
  const inputGap = boxH / (inputs.length + 1);
  for (let i = 0; i < inputs.length; i += 1) {
    const port = inputs[i];
    const y = boxY + inputGap * (i + 1);
    inputCoords.push({ ...port, x: boxX, y });
    parts.push(
      `<line x1="126" y1="${y}" x2="${boxX}" y2="${y}" stroke="#58a6ff" stroke-width="1.4"/>`,
      `<rect x="${boxX - 3}" y="${y - 3}" width="6" height="6" fill="#58a6ff"/>`,
      `<text x="118" y="${y + 3}" text-anchor="end" fill="#c9d1d9" font-family="ui-monospace,Consolas,monospace" font-size="10">${escapeXml(port.name)}${port.width > 1 ? `[${port.width - 1}:0]` : ""}</text>`,
    );
  }

  const outputCoords = [];
  const outputGap = boxH / (outputs.length + 1);
  for (let i = 0; i < outputs.length; i += 1) {
    const port = outputs[i];
    const y = boxY + outputGap * (i + 1);
    outputCoords.push({ ...port, x: boxX + boxW, y });
    parts.push(
      `<line x1="${boxX + boxW}" y1="${y}" x2="${width - 126}" y2="${y}" stroke="#3fb950" stroke-width="1.4"/>`,
      `<rect x="${boxX + boxW - 3}" y="${y - 3}" width="6" height="6" fill="#3fb950"/>`,
      `<text x="${width - 118}" y="${y + 3}" text-anchor="start" fill="#c9d1d9" font-family="ui-monospace,Consolas,monospace" font-size="10">${escapeXml(port.name)}${port.width > 1 ? `[${port.width - 1}:0]` : ""}</text>`,
    );
  }

  const cellW = 128;
  const cellH = 36;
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
        const midX = Math.round((inp.x + cell.x) / 2);
        const cy = Math.round(cell.y + cell.h / 2);
        parts.push(`<path d="M ${inp.x} ${inp.y} L ${midX} ${inp.y} L ${midX} ${cy} L ${cell.x} ${cy}" fill="none" stroke="rgba(88,166,255,0.24)" stroke-width="1.1"/>`);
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
        const sx = cell.x + cell.w;
        const sy = Math.round(cell.y + cell.h / 2);
        const midX = Math.round((sx + out.x) / 2);
        parts.push(`<path d="M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${out.y} L ${out.x} ${out.y}" fill="none" stroke="rgba(63,185,80,0.28)" stroke-width="1.1"/>`);
      }
    }
  }

  for (const cell of placedCells) {
    const countBadge = cell.count > 1 ? ` x${cell.count}` : "";
    const isSel = selectedKind && selectedKind === cell.id;
    const strokeW = isSel ? "2.2" : "1.2";
    const info = escapeXml(`${cell.title}${countBadge} [${cell.types.join(", ")}]`);
    parts.push(
      `<g data-cell-id="${escapeXml(cell.id)}" data-cell-info="${info}" style="cursor:pointer">`,
      `<rect x="${cell.x}" y="${cell.y}" width="${cell.w}" height="${cell.h}" rx="3" fill="${cell.meta.fill}" stroke="${cell.meta.stroke}" stroke-width="${strokeW}"/>`,
      `<text x="${cell.x + cell.w / 2}" y="${cell.y + 15}" text-anchor="middle" fill="#e6edf3" font-family="ui-monospace,Consolas,monospace" font-size="10" font-weight="700">${escapeXml(cell.title)}${countBadge}</text>`,
      `<text x="${cell.x + cell.w / 2}" y="${cell.y + 28}" text-anchor="middle" fill="#8b949e" font-family="ui-monospace,Consolas,monospace" font-size="9">${escapeXml(cell.subtitle)}</text>`,
      `</g>`,
    );
  }

  parts.push("</svg>");
  return parts.join("");
}
