export function parseVcd(vcdText) {
  if (!vcdText || typeof vcdText !== "string") {
    return { timescale: "1ns", signals: [], cycles: [], maxTime: 0 };
  }

  const lines = vcdText.split(/\r?\n/);
  const scopeStack = [];
  const symbolMap = new Map();
  const signalList = [];
  let timescale = "1ns";
  let inHeader = true;
  let currentTime = 0;
  const snapshots = new Map();
  const currentValues = new Map();

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw) {
      continue;
    }

    if (inHeader) {
      if (raw.startsWith("$timescale")) {
        const inline = raw.replace("$timescale", "").replace("$end", "").trim();
        if (inline) {
          timescale = inline;
        } else if (i + 1 < lines.length) {
          timescale = lines[i + 1].trim().replace("$end", "").trim() || timescale;
        }
      } else if (raw.startsWith("$scope")) {
        const parts = raw.split(/\s+/);
        if (parts.length >= 3) {
          scopeStack.push(parts[2]);
        }
      } else if (raw.startsWith("$upscope")) {
        scopeStack.pop();
      } else if (raw.startsWith("$var")) {
        const parts = raw.split(/\s+/);
        if (parts.length >= 5) {
          const width = Number.parseInt(parts[2], 10) || 1;
          const symbol = parts[3];
          const baseName = parts[4].replace(/^\\/, "");
          const fullName = scopeStack.length > 0 ? `${scopeStack.join(".")}.${baseName}` : baseName;
          if (!symbolMap.has(symbol)) {
            const entry = { symbol, name: baseName, fullName, width, values: [] };
            symbolMap.set(symbol, entry);
            signalList.push(entry);
            currentValues.set(symbol, width === 1 ? "x" : "x".repeat(width));
          }
        }
      } else if (raw.startsWith("$enddefinitions")) {
        inHeader = false;
      }
      continue;
    }

    if (raw.startsWith("$")) {
      continue;
    }

    if (raw.startsWith("#")) {
      const nextTime = Number.parseInt(raw.slice(1), 10);
      if (!Number.isNaN(nextTime)) {
        snapshots.set(currentTime, new Map(currentValues));
        currentTime = nextTime;
      }
      continue;
    }

    if (raw.startsWith("b") || raw.startsWith("B")) {
      const spaceIdx = raw.indexOf(" ");
      if (spaceIdx > 1) {
        const bits = raw.slice(1, spaceIdx);
        const symbol = raw.slice(spaceIdx + 1).trim();
        if (symbolMap.has(symbol)) {
          currentValues.set(symbol, bits);
        }
      }
      continue;
    }

    const first = raw[0];
    if (first === "0" || first === "1" || first === "x" || first === "X" || first === "z" || first === "Z") {
      const symbol = raw.slice(1).trim();
      if (symbolMap.has(symbol)) {
        currentValues.set(symbol, first.toLowerCase());
      }
    }
  }

  snapshots.set(currentTime, new Map(currentValues));

  const sortedTimes = Array.from(snapshots.keys()).sort((a, b) => a - b);
  const cycles = sortedTimes.map((time, index) => {
    const snap = snapshots.get(time);
    const values = {};
    for (const sig of signalList) {
      const val = snap.get(sig.symbol) ?? "x";
      sig.values.push(val);
      values[sig.name] = val;
    }
    return { index, time, values };
  });

  const maxTime = sortedTimes.length > 0 ? sortedTimes[sortedTimes.length - 1] : 0;
  return { timescale, signals: signalList, cycles, maxTime };
}

export function formatSignalValue(bits, width) {
  if (!bits) {
    return "x";
  }
  if (width === 1) {
    return bits;
  }
  if (/[xz]/i.test(bits)) {
    return `0b${bits}`;
  }
  const num = Number.parseInt(bits, 2);
  if (Number.isNaN(num)) {
    return bits;
  }
  const hexDigits = Math.max(1, Math.ceil(width / 4));
  return `0x${num.toString(16).toUpperCase().padStart(hexDigits, "0")}`;
}
