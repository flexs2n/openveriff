#!/usr/bin/env node
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  BENCHMARKS,
  elaborateAndLint,
  generateFormalHarness,
  parseVerilogModule,
  runCoverClosure,
  runEquivalenceCheck,
  runFormalCheck,
  runMutationQualification,
} from "@openveriff/browser-formal-kit";
import {
  buildAndSignPassport,
  formatPrSummaryMarkdown,
  formatRtmCsv,
  normalizeCiConfig,
  parseCiConfig,
  sha256Hex,
} from "../src/index.js";

function parseArgs(argv) {
  const opts = {
    config: "",
    rtl: "",
    goldenRtl: "",
    harness: "",
    benchmark: "",
    variant: "fixed",
    mode: "",
    outDir: "openveriff-ci-out",
    minCover: null,
    minMutation: null,
    skipCover: false,
    skipMutation: false,
    reviewer: process.env.GITHUB_ACTOR || "OpenVeriff CI",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--config" && argv[i + 1]) opts.config = argv[++i];
    else if (arg === "--rtl" && argv[i + 1]) opts.rtl = argv[++i];
    else if (arg === "--golden-rtl" && argv[i + 1]) opts.goldenRtl = argv[++i];
    else if (arg === "--harness" && argv[i + 1]) opts.harness = argv[++i];
    else if (arg === "--benchmark" && argv[i + 1]) opts.benchmark = argv[++i];
    else if (arg === "--variant" && argv[i + 1]) opts.variant = argv[++i];
    else if (arg === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (arg === "--out-dir" && argv[i + 1]) opts.outDir = argv[++i];
    else if (arg === "--min-cover" && argv[i + 1]) opts.minCover = Number(argv[++i]);
    else if (arg === "--min-mutation" && argv[i + 1]) opts.minMutation = Number(argv[++i]);
    else if (arg === "--skip-cover") opts.skipCover = true;
    else if (arg === "--skip-mutation") opts.skipMutation = true;
    else if (arg === "--reviewer" && argv[i + 1]) opts.reviewer = argv[++i];
  }
  return opts;
}

async function loadConfig(opts) {
  if (opts.rtl) {
    const baseName = path.basename(opts.rtl, path.extname(opts.rtl));
    return normalizeCiConfig({
      project: baseName,
      thresholds: {
        min_cover_percent: opts.minCover ?? 100,
        min_mutation_percent: opts.minMutation ?? 0,
        block_on_vacuous: true,
      },
      modules: [
        {
          name: baseName,
          rtl: opts.rtl,
          golden_rtl: opts.goldenRtl,
          harness: opts.harness,
          mode: opts.mode || (opts.goldenRtl ? "equivalence" : "formal"),
          auto_harness: !opts.harness,
        },
      ],
    });
  }

  if (opts.benchmark) {
    const bench = BENCHMARKS[opts.benchmark];
    if (!bench) {
      throw new Error(`Unknown benchmark: ${opts.benchmark}`);
    }
    return normalizeCiConfig({
      project: `openveriff-${opts.benchmark}`,
      thresholds: {
        min_cover_percent: opts.minCover ?? 100,
        min_mutation_percent: opts.minMutation ?? 100,
        block_on_vacuous: true,
      },
      modules: [
        {
          name: bench.topModule,
          benchmark: opts.benchmark,
          variant: opts.variant,
          mode: bench.mode,
          auto_harness: bench.mode === "formal",
          seq_depth: bench.seqDepth || 8,
        },
      ],
    });
  }

  const configPath = opts.config || "openveriff.yml";
  const raw = await readFile(configPath, "utf8");
  const cfg = parseCiConfig(raw);
  if (opts.minCover != null) cfg.thresholds.min_cover_percent = opts.minCover;
  if (opts.minMutation != null) cfg.thresholds.min_mutation_percent = opts.minMutation;
  return cfg;
}

async function resolveModuleInputs(mod, baseDir) {
  const bench = mod.benchmark ? BENCHMARKS[mod.benchmark] : null;
  if (mod.benchmark && !bench) {
    throw new Error(`Unknown benchmark in config: ${mod.benchmark}`);
  }

  const rtl = mod.rtl
    ? await readFile(path.resolve(baseDir, mod.rtl), "utf8")
    : mod.variant === "buggy"
      ? bench.buggyRtl
      : bench.fixedRtl;

  const parsed = parseVerilogModule(rtl);
  const topModule = mod.top || bench?.topModule || parsed.moduleName || mod.name;
  const mode = mod.mode || bench?.mode || "formal";

  if (mode === "equivalence") {
    const goldenRtl = mod.golden_rtl
      ? await readFile(path.resolve(baseDir, mod.golden_rtl), "utf8")
      : bench?.goldenRtl || "";
    return {
      rtl,
      goldenRtl,
      topModule,
      mode,
      bench,
      parsed,
      harness: "",
      formalTop: "",
      proveSignal: "",
      reachSignal: "",
      resetSignal: parsed.resetPort || "rst_n",
      resetActiveLow: parsed.resetActiveLow,
      seqDepth: mod.seq_depth || 8,
      coverPoints: [],
      autoHarnessUsed: false,
      requirements: bench?.requirements || [{ id: "REQ-EQUIV-01", title: "Logic Equivalence" }],
    };
  }

  let harness = "";
  let formalTop = mod.formal_top || "";
  let proveSignal = mod.prove_signal || "prop_ok";
  let reachSignal = mod.reach_signal || "";
  let resetSignal = mod.reset_signal || parsed.resetPort || "rst_n";
  let resetActiveLow = mod.reset_active_low ?? parsed.resetActiveLow;
  let seqDepth = mod.seq_depth || bench?.seqDepth || 8;
  let coverPoints = [];
  let requirements = bench?.requirements || [];
  let autoHarnessUsed = false;

  if (mod.harness) {
    harness = await readFile(path.resolve(baseDir, mod.harness), "utf8");
    formalTop = formalTop || `${topModule}_formal`;
  } else if (mod.auto_harness || !bench?.formalHarness) {
    const generated = generateFormalHarness(rtl);
    if (!generated.ok) {
      throw new Error(`Auto-harness generation failed for ${mod.name}: ${generated.error}`);
    }
    harness = generated.harness;
    formalTop = formalTop || generated.formalTop;
    proveSignal = generated.proveSignal;
    reachSignal = reachSignal || generated.reachSignal;
    resetSignal = generated.resetSignal;
    resetActiveLow = generated.resetActiveLow;
    seqDepth = mod.seq_depth || generated.seqDepth;
    coverPoints = generated.coverPoints;
    requirements = generated.requirements;
    autoHarnessUsed = true;
  } else {
    harness = bench.formalHarness;
    formalTop = formalTop || bench.formalTop;
    proveSignal = bench.proveSignal;
    reachSignal = reachSignal || bench.reachSignal;
    resetSignal = bench.resetSignal;
    resetActiveLow = bench.resetActiveLow;
  }

  return {
    rtl,
    goldenRtl: "",
    topModule,
    mode,
    bench,
    parsed,
    harness,
    formalTop,
    proveSignal,
    reachSignal,
    resetSignal,
    resetActiveLow,
    seqDepth,
    coverPoints,
    autoHarnessUsed,
    requirements,
  };
}

async function runModuleCi(mod, cfg, opts, baseDir) {
  const input = await resolveModuleInputs(mod, baseDir);
  const failureReasons = [];
  const checks = [];

  const lint = await elaborateAndLint({ rtl: input.rtl, topModule: input.topModule });
  checks.push({
    check_id: "CHK-LINT-01",
    requirement_id: "REQ-STRUCT-01",
    method: lint.method,
    status: lint.status,
    raw_log_sha256: await sha256Hex(lint.rawLog),
  });
  if (lint.status !== "PASS") {
    failureReasons.push(`Structural lint failed (${lint.status}).`);
  }

  let formalStatus = "NOT RUN";
  let vacuityStatus = "N/A";
  let failingCycle = null;
  let bound = null;
  let cover = null;
  let mutation = null;
  let harnessSha = null;

  if (input.mode === "equivalence") {
    const eq = await runEquivalenceCheck({
      goldenRtl: input.goldenRtl,
      candidateRtl: input.rtl,
      topModule: input.topModule,
    });
    formalStatus = eq.status;
    checks.push({
      check_id: "CHK-EQUIV-01",
      requirement_id: input.requirements[0]?.id || "REQ-EQUIV-01",
      method: eq.method,
      status: eq.status,
      raw_log_sha256: await sha256Hex(eq.rawLog),
    });
    if (eq.status !== "PASS") {
      failureReasons.push(`Formal equivalence check failed (${eq.status}).`);
    }

    if (!opts.skipMutation) {
      if (eq.status === "PASS") {
        mutation = await runMutationQualification({
          rtl: input.rtl,
          mode: "equivalence",
          goldenRtl: input.goldenRtl,
          topModule: input.topModule,
        });
        const mutThresholdMet =
          mutation.totalMutants === 0 || mutation.mutationScorePercent >= cfg.thresholds.min_mutation_percent;
        checks.push({
          check_id: "CHK-MUT-01",
          requirement_id: "REQ-QUAL-MUTATION",
          method: mutation.method,
          status: mutThresholdMet ? "PASS" : "FAIL",
          raw_log_sha256: await sha256Hex(JSON.stringify(mutation.results)),
        });
        if (!mutThresholdMet) {
          failureReasons.push(
            `Mutation kill score ${mutation.mutationScorePercent}% below threshold ${cfg.thresholds.min_mutation_percent}%.`,
          );
        }
      } else {
        mutation = {
          status: "NOT RUN",
          totalMutants: 0,
          killedMutants: 0,
          survivedMutants: 0,
          mutationScorePercent: 0,
          results: [],
          skippedReason: "Base equivalence check did not pass",
        };
      }
    }
  } else {
    harnessSha = await sha256Hex(input.harness);
    const formal = await runFormalCheck({
      rtl: input.rtl,
      harness: input.harness,
      formalTop: input.formalTop,
      proveSignal: input.proveSignal,
      reachSignal: input.reachSignal,
      resetSignal: input.resetSignal,
      resetActiveLow: input.resetActiveLow,
      seqDepth: input.seqDepth,
    });
    vacuityStatus = formal.vacuity?.status || "ERROR";
    formalStatus = formal.status;
    failingCycle = formal.failingCycle ?? null;
    bound = formal.bound ?? input.seqDepth;

    checks.push(
      {
        check_id: "CHK-VAC-01",
        requirement_id: "REQ-META-VACUITY",
        method: formal.vacuity.method,
        status: vacuityStatus,
        raw_log_sha256: await sha256Hex(formal.vacuity.rawLog || ""),
      },
      {
        check_id: "CHK-FORMAL-01",
        requirement_id: input.requirements[1]?.id || input.requirements[0]?.id || "REQ-FORMAL-01",
        method: formal.method,
        status: formal.status,
        bound,
        raw_log_sha256: await sha256Hex(formal.rawLog || ""),
        counterexample_vcd_sha256: formal.vcdText ? await sha256Hex(formal.vcdText) : null,
      },
    );

    if (cfg.thresholds.block_on_vacuous && vacuityStatus === "VACUOUS_FAIL") {
      failureReasons.push("Vacuity guard blocked proof: harness constraints are vacuous or unreachable.");
    }
    if (formal.status !== "PASS") {
      failureReasons.push(
        failingCycle != null
          ? `Formal safety check failed with counterexample at cycle C${failingCycle}.`
          : `Formal safety check did not pass (${formal.status}).`,
      );
    }

    if (!opts.skipCover && input.coverPoints.length > 0) {
      cover = await runCoverClosure({
        rtl: input.rtl,
        harness: input.harness,
        formalTop: input.formalTop,
        coverPoints: input.coverPoints,
        resetSignal: input.resetSignal,
        resetActiveLow: input.resetActiveLow,
        seqDepth: input.seqDepth,
      });
      const coverThresholdMet = cover.coveragePercent >= cfg.thresholds.min_cover_percent;
      checks.push({
        check_id: "CHK-COVER-01",
        requirement_id: "REQ-QUAL-COVER",
        method: cover.method,
        status: coverThresholdMet ? "PASS" : "FAIL",
        bound: input.seqDepth,
        raw_log_sha256: await sha256Hex(JSON.stringify(cover.points)),
      });
      if (!coverThresholdMet) {
        failureReasons.push(
          `Functional cover closure ${cover.coveragePercent}% below threshold ${cfg.thresholds.min_cover_percent}%.`,
        );
      }
    }

    if (!opts.skipMutation) {
      if (formal.status === "PASS") {
        mutation = await runMutationQualification({
          rtl: input.rtl,
          mode: "formal",
          harness: input.harness,
          formalTop: input.formalTop,
          proveSignal: input.proveSignal,
          reachSignal: input.reachSignal,
          resetSignal: input.resetSignal,
          resetActiveLow: input.resetActiveLow,
          seqDepth: input.seqDepth,
        });
        const mutThresholdMet =
          mutation.totalMutants === 0 || mutation.mutationScorePercent >= cfg.thresholds.min_mutation_percent;
        checks.push({
          check_id: "CHK-MUT-01",
          requirement_id: "REQ-QUAL-MUTATION",
          method: mutation.method,
          status: mutThresholdMet ? "PASS" : "FAIL",
          bound: input.seqDepth,
          raw_log_sha256: await sha256Hex(JSON.stringify(mutation.results)),
        });
        if (!mutThresholdMet) {
          failureReasons.push(
            `Mutation kill score ${mutation.mutationScorePercent}% below threshold ${cfg.thresholds.min_mutation_percent}%.`,
          );
        }
      } else {
        mutation = {
          status: "NOT RUN",
          totalMutants: 0,
          killedMutants: 0,
          survivedMutants: 0,
          mutationScorePercent: 0,
          results: [],
          skippedReason: "Base formal check did not pass",
        };
      }
    }
  }

  const passport = await buildAndSignPassport({
    disclosureLevel: "zero_rtl_customer",
    topModule: input.topModule,
    rtlSource: input.rtl,
    ipContract: {
      supplier_origin: "openveriff-ci",
      contract_id: input.bench?.supplierContractId || `${input.topModule}-ci-contract`,
      contract_version: input.bench?.version || "1.0",
      harness_sha256: harnessSha,
    },
    toolchain: {
      engine: "@yowasp/yosys",
      version: "0.50-wasm",
      execution_env: "openveriff-ci-cli",
    },
    assumptions: input.bench?.assumptions || [],
    checks,
    reviewer: opts.reviewer,
  });

  const passportSha256 = passport.integrity.payload_sha256;
  const gatePassed = failureReasons.length === 0 && passport.review.gate_verdict === "READY_FOR_INTEGRATOR";

  return {
    name: mod.name,
    topModule: input.topModule,
    mode: input.mode,
    autoHarnessUsed: input.autoHarnessUsed,
    lintStatus: lint.status,
    vacuityStatus,
    formalStatus,
    failingCycle,
    bound,
    cover,
    mutation,
    gatePassed,
    failureReasons,
    sourceSha256: passport.design_revision.source_sha256,
    passportSha256,
    passport,
  };
}

const opts = parseArgs(process.argv.slice(2));
const cfg = await loadConfig(opts);
const baseDir = opts.config ? path.dirname(path.resolve(opts.config)) : process.cwd();

if (cfg.modules.length === 0) {
  console.error("OpenVeriff CI: no modules configured.");
  process.exit(2);
}

const moduleReports = [];
for (const mod of cfg.modules) {
  const result = await runModuleCi(mod, cfg, opts, baseDir);
  moduleReports.push(result);
}

const passedModules = moduleReports.filter((m) => m.gatePassed).length;
const overallVerdict = passedModules === moduleReports.length ? "PASS" : "FAIL";

const report = {
  project: cfg.project,
  generatedAt: new Date().toISOString(),
  thresholds: cfg.thresholds,
  totalModules: moduleReports.length,
  passedModules,
  overallVerdict,
  modules: moduleReports,
};

await mkdir(opts.outDir, { recursive: true });
for (const mod of moduleReports) {
  const safeName = mod.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  await writeFile(
    path.join(opts.outDir, `${safeName}.passport.json`),
    `${JSON.stringify(mod.passport, null, 2)}\n`,
    "utf8",
  );
}
await writeFile(
  path.join(opts.outDir, "openveriff-passport.json"),
  `${JSON.stringify(moduleReports[0].passport, null, 2)}\n`,
  "utf8",
);

const prMarkdown = formatPrSummaryMarkdown(report);
const rtmCsv = formatRtmCsv(report);
await writeFile(path.join(opts.outDir, "pr-summary.md"), prMarkdown, "utf8");
await writeFile(path.join(opts.outDir, "rtm-matrix.csv"), rtmCsv, "utf8");
await writeFile(path.join(opts.outDir, "ci-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `${prMarkdown}\n`, "utf8");
}

for (const mod of moduleReports) {
  const cov = mod.cover?.totalPoints ? `${mod.cover.coveragePercent}%` : "N/A";
  const mut = mod.mutation?.totalMutants ? `${mod.mutation.mutationScorePercent}%` : "N/A";
  console.log(
    `[${mod.gatePassed ? "PASS" : "FAIL"}] ${mod.name} (${mod.mode}) lint=${mod.lintStatus} formal=${mod.formalStatus} cover=${cov} mutation=${mut}`,
  );
}
console.log(`OpenVeriff CI Verdict: ${overallVerdict} (${passedModules}/${moduleReports.length} modules) -> ${opts.outDir}`);
process.exit(overallVerdict === "PASS" ? 0 : 1);
