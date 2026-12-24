function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes("\"") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, "\"\"")}"`;
  }
  return str;
}

function shortDigest(hex) {
  if (!hex || typeof hex !== "string") return "-";
  return `${hex.slice(0, 12)}...`;
}

export function formatPrSummaryMarkdown(report) {
  const overallPass = report.overallVerdict === "PASS";
  const badge = overallPass ? "PASS — READY FOR MERGE" : "FAIL — FORMAL CI GATE BLOCKED";
  const thresholds = report.thresholds || {
    min_cover_percent: 100,
    min_mutation_percent: 100,
    block_on_vacuous: true,
  };

  const lines = [
    `## OpenVeriff Formal CI Gate: ${badge}`,
    "",
    `- **Project:** \`${report.project || "openveriff-hardware-ci"}\``,
    `- **Engine:** \`@yowasp/yosys 0.50-wasm\` (Zero-RTL Egress)`,
    `- **Thresholds:** Cover >= \`${thresholds.min_cover_percent}%\` | Mutation >= \`${thresholds.min_mutation_percent}%\` | Vacuity Guard: \`${thresholds.block_on_vacuous ? "STRICT" : "ADVISORY"}\``,
    `- **Modules Verified:** \`${report.passedModules}/${report.totalModules}\` passing`,
    "",
    "| Module | Mode | Lint | Vacuity | Formal / LEC | Cover Closure | Mutation Score | Gate | Passport SHA-256 |",
    "| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |",
  ];

  for (const mod of report.modules || []) {
    const coverText =
      mod.cover && mod.cover.totalPoints > 0
        ? `${mod.cover.coveredPoints}/${mod.cover.totalPoints} (${mod.cover.coveragePercent}%)`
        : "N/A";
    const mutText =
      mod.mutation && mod.mutation.totalMutants > 0
        ? `${mod.mutation.killedMutants}/${mod.mutation.totalMutants} (${mod.mutation.mutationScorePercent}%)`
        : mod.mutation?.skippedReason
          ? "SKIPPED"
          : "N/A";
    const vacText = mod.mode === "equivalence" ? "N/A" : mod.vacuityStatus || "NOT RUN";
    const formalText =
      mod.formalStatus === "FAIL" && mod.failingCycle != null
        ? `FAIL @C${mod.failingCycle}`
        : mod.formalStatus || "NOT RUN";

    lines.push(
      `| \`${mod.name}\` | \`${mod.mode}\` | \`${mod.lintStatus}\` | \`${vacText}\` | \`${formalText}\` | \`${coverText}\` | \`${mutText}\` | **${mod.gatePassed ? "PASS" : "FAIL"}** | \`${shortDigest(mod.passportSha256)}\` |`,
    );
  }

  const failingMods = (report.modules || []).filter((m) => !m.gatePassed);
  if (failingMods.length > 0) {
    lines.push("", "### Blocking Findings & Root-Cause Diagnostics", "");
    for (const mod of failingMods) {
      lines.push(`#### \`${mod.name}\``);
      for (const reason of mod.failureReasons || []) {
        lines.push(`- ${reason}`);
      }
      if (mod.failingCycle != null) {
        lines.push(`- Counterexample witness triggered at cycle \`C${mod.failingCycle}\` (\`bound=${mod.bound ?? "-"}\`).`);
      }
      const uncovered = (mod.cover?.points || []).filter((p) => p.status !== "COVERED");
      for (const cp of uncovered) {
        lines.push(`- Unreachable cover point \`${cp.id}\` (\`${cp.signal}\`): ${cp.description}`);
      }
      const survivors = (mod.mutation?.results || []).filter((r) => r.outcome !== "KILLED");
      for (const mut of survivors) {
        lines.push(`- Surviving mutant \`${mut.id}\` (line \`${mut.line}\`): ${mut.description}`);
      }
      lines.push("");
    }
  }

  lines.push(
    "---",
    "_Every module emits a cryptographically signed `openveriff-passport/v1` (ECDSA P-256) with 0 bytes of proprietary RTL. Verify offline with `npx openveriff-verify <passport.json>`._",
    "",
  );

  return lines.join("\n");
}

export function formatRtmCsv(report) {
  const header = [
    "req_id",
    "module",
    "check_id",
    "method",
    "status",
    "bound",
    "cover_percent",
    "mutation_percent",
    "source_sha256",
    "passport_sha256",
    "gate_verdict",
  ];
  const rows = [header.join(",")];

  for (const mod of report.modules || []) {
    const coverPct = mod.cover && mod.cover.totalPoints > 0 ? mod.cover.coveragePercent : "";
    const mutPct = mod.mutation && mod.mutation.totalMutants > 0 ? mod.mutation.mutationScorePercent : "";
    const checks = mod.passport?.checks || [];
    for (const chk of checks) {
      const cols = [
        chk.requirement_id,
        mod.name,
        chk.check_id,
        chk.method,
        chk.status,
        chk.bound ?? "",
        coverPct,
        mutPct,
        mod.sourceSha256 || "",
        mod.passportSha256 || "",
        mod.passport?.review?.gate_verdict || (mod.gatePassed ? "READY_FOR_INTEGRATOR" : "BLOCKED_OPEN_FAILURES"),
      ];
      rows.push(cols.map(escapeCsvCell).join(","));
    }
  }

  return `${rows.join("\n")}\n`;
}
