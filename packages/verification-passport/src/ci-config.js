function parseScalar(raw) {
  const value = String(raw || "").trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null" || value === "~") return null;
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return Number.parseFloat(value);
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

export function normalizeCiConfig(raw = {}) {
  const thresholdsRaw = raw.thresholds || {};
  const modulesRaw = Array.isArray(raw.modules) ? raw.modules : [];
  return {
    version: Number(raw.version || 1),
    project: String(raw.project || "openveriff-hardware-ci"),
    thresholds: {
      min_cover_percent: Number(thresholdsRaw.min_cover_percent ?? 100),
      min_mutation_percent: Number(thresholdsRaw.min_mutation_percent ?? 100),
      block_on_vacuous: thresholdsRaw.block_on_vacuous !== false,
    },
    modules: modulesRaw.map((m, idx) => ({
      name: String(m.name || m.top || m.benchmark || `module_${idx + 1}`),
      benchmark: m.benchmark ? String(m.benchmark) : "",
      variant: m.variant ? String(m.variant) : "fixed",
      rtl: m.rtl ? String(m.rtl) : "",
      golden_rtl: m.golden_rtl ? String(m.golden_rtl) : "",
      harness: m.harness ? String(m.harness) : "",
      top: m.top ? String(m.top) : "",
      formal_top: m.formal_top ? String(m.formal_top) : "",
      mode: m.mode === "equivalence" ? "equivalence" : "formal",
      auto_harness: m.auto_harness !== false && !m.harness,
      prove_signal: m.prove_signal ? String(m.prove_signal) : "prop_ok",
      reach_signal: m.reach_signal ? String(m.reach_signal) : "",
      reset_signal: m.reset_signal ? String(m.reset_signal) : "rst_n",
      reset_active_low: m.reset_active_low !== false,
      seq_depth: Number(m.seq_depth || 8),
    })),
  };
}

export function parseCiConfig(rawText) {
  const text = String(rawText || "").trim();
  if (!text) {
    return normalizeCiConfig({});
  }
  if (text.startsWith("{")) {
    return normalizeCiConfig(JSON.parse(text));
  }

  const root = { thresholds: {}, modules: [] };
  let section = "";
  let currentModule = null;

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) {
      continue;
    }
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (indent === 0) {
      currentModule = null;
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx === -1) continue;
      const key = trimmed.slice(0, colonIdx).trim();
      const val = trimmed.slice(colonIdx + 1).trim();
      if (key === "thresholds" || key === "modules") {
        section = key;
      } else {
        section = "";
        root[key] = parseScalar(val);
      }
      continue;
    }

    if (section === "thresholds") {
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx === -1) continue;
      const key = trimmed.slice(0, colonIdx).trim();
      const val = trimmed.slice(colonIdx + 1).trim();
      root.thresholds[key] = parseScalar(val);
      continue;
    }

    if (section === "modules") {
      if (trimmed.startsWith("- ")) {
        currentModule = {};
        root.modules.push(currentModule);
        const rest = trimmed.slice(2).trim();
        const colonIdx = rest.indexOf(":");
        if (colonIdx !== -1) {
          const key = rest.slice(0, colonIdx).trim();
          const val = rest.slice(colonIdx + 1).trim();
          currentModule[key] = parseScalar(val);
        }
      } else if (currentModule) {
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx === -1) continue;
        const key = trimmed.slice(0, colonIdx).trim();
        const val = trimmed.slice(colonIdx + 1).trim();
        currentModule[key] = parseScalar(val);
      }
    }
  }

  return normalizeCiConfig(root);
}

export function serializeCiConfig(configInput = {}) {
  const cfg = normalizeCiConfig(configInput);
  const lines = [
    `version: ${cfg.version}`,
    `project: ${cfg.project}`,
    "thresholds:",
    `  min_cover_percent: ${cfg.thresholds.min_cover_percent}`,
    `  min_mutation_percent: ${cfg.thresholds.min_mutation_percent}`,
    `  block_on_vacuous: ${cfg.thresholds.block_on_vacuous}`,
    "modules:",
  ];

  for (const mod of cfg.modules) {
    lines.push(`  - name: ${mod.name}`);
    if (mod.benchmark) lines.push(`    benchmark: ${mod.benchmark}`);
    if (mod.benchmark && mod.variant) lines.push(`    variant: ${mod.variant}`);
    if (mod.rtl) lines.push(`    rtl: ${mod.rtl}`);
    if (mod.golden_rtl) lines.push(`    golden_rtl: ${mod.golden_rtl}`);
    if (mod.harness) lines.push(`    harness: ${mod.harness}`);
    if (mod.top) lines.push(`    top: ${mod.top}`);
    lines.push(`    mode: ${mod.mode}`);
    if (mod.mode === "formal") {
      lines.push(`    auto_harness: ${mod.auto_harness}`);
      lines.push(`    seq_depth: ${mod.seq_depth}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

export function generateGitHubWorkflow({ configPath = "openveriff.yml", outDir = "openveriff-ci-out" } = {}) {
  return [
    "name: OpenVeriff Formal Verification CI",
    "",
    "on:",
    "  push:",
    "    branches: [main]",
    "  pull_request:",
    "",
    "jobs:",
    "  formal-ci:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      - uses: actions/setup-node@v4",
    "        with:",
    "          node-version: \"22\"",
    "      - run: npm ci",
    `      - name: Run OpenVeriff Formal CI Gate`,
    `        run: node packages/verification-passport/bin/openveriff-ci.mjs --config ${configPath} --out-dir ${outDir}`,
    "      - name: Upload Signed Passports and Compliance RTM",
    "        if: always()",
    "        uses: actions/upload-artifact@v4",
    "        with:",
    "          name: openveriff-ci-evidence",
    `          path: ${outDir}/`,
    "",
  ].join("\n");
}
