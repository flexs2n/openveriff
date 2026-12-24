import { readFile, writeFile } from "node:fs/promises";
import {
  BENCHMARKS,
  elaborateAndLint,
  runEquivalenceCheck,
  runFormalCheck,
} from "@openveriff/browser-formal-kit";
import { buildAndSignPassport, sha256Hex } from "../src/index.js";

function parseArgs(argv) {
  const opts = {
    benchmark: "axi_stream_skid",
    variant: "fixed",
    rtlFile: "",
    harnessFile: "",
    topModule: "",
    formalTop: "",
    out: "openveriff-passport.json",
    reviewer: "CI Runner",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--benchmark" && argv[i + 1]) opts.benchmark = argv[++i];
    else if (arg === "--variant" && argv[i + 1]) opts.variant = argv[++i];
    else if (arg === "--rtl" && argv[i + 1]) opts.rtlFile = argv[++i];
    else if (arg === "--harness" && argv[i + 1]) opts.harnessFile = argv[++i];
    else if (arg === "--top" && argv[i + 1]) opts.topModule = argv[++i];
    else if (arg === "--formal-top" && argv[i + 1]) opts.formalTop = argv[++i];
    else if (arg === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (arg === "--reviewer" && argv[i + 1]) opts.reviewer = argv[++i];
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const bench = BENCHMARKS[opts.benchmark];
if (!bench && !opts.rtlFile) {
  console.error(`Unknown benchmark: ${opts.benchmark}`);
  process.exit(2);
}

const rtl = opts.rtlFile
  ? await readFile(opts.rtlFile, "utf8")
  : opts.variant === "buggy"
    ? bench.buggyRtl
    : bench.fixedRtl;

const topModule = opts.topModule || bench.topModule;
const lint = await elaborateAndLint({ rtl, topModule });
const checks = [
  {
    check_id: "CHK-LINT-01",
    requirement_id: "REQ-STRUCT-01",
    method: lint.method,
    status: lint.status,
    raw_log_sha256: await sha256Hex(lint.rawLog),
  },
];

let harnessSha = null;
if (bench?.mode === "equivalence" && !opts.harnessFile) {
  const eq = await runEquivalenceCheck({ goldenRtl: bench.goldenRtl, candidateRtl: rtl, topModule });
  checks.push({
    check_id: "CHK-EQUIV-01",
    requirement_id: "REQ-ALU-EQUIV",
    method: eq.method,
    status: eq.status,
    raw_log_sha256: await sha256Hex(eq.rawLog),
  });
} else {
  const harness = opts.harnessFile ? await readFile(opts.harnessFile, "utf8") : bench.formalHarness;
  harnessSha = await sha256Hex(harness);
  const formal = await runFormalCheck({
    rtl,
    harness,
    formalTop: opts.formalTop || bench.formalTop,
    proveSignal: bench?.proveSignal || "prop_ok",
    reachSignal: bench?.reachSignal || "",
    resetSignal: bench?.resetSignal || "rst_n",
    resetActiveLow: bench?.resetActiveLow ?? true,
    seqDepth: bench?.seqDepth || 8,
  });
  checks.push(
    {
      check_id: "CHK-VAC-01",
      requirement_id: "REQ-META-VACUITY",
      method: formal.vacuity.method,
      status: formal.vacuity.status,
      raw_log_sha256: await sha256Hex(formal.vacuity.rawLog),
    },
    {
      check_id: "CHK-FORMAL-01",
      requirement_id: bench?.requirements?.[1]?.id || "REQ-FORMAL-01",
      method: formal.method,
      status: formal.status,
      bound: formal.bound,
      raw_log_sha256: await sha256Hex(formal.rawLog),
      counterexample_vcd_sha256: formal.vcdText ? await sha256Hex(formal.vcdText) : null,
    },
  );
}

const passport = await buildAndSignPassport({
  disclosureLevel: "zero_rtl_customer",
  topModule,
  rtlSource: rtl,
  ipContract: {
    supplier_origin: "local-ci",
    contract_id: bench?.supplierContractId || "custom-contract",
    contract_version: bench?.version || "1.0",
    harness_sha256: harnessSha,
  },
  toolchain: {
    engine: "@yowasp/yosys",
    version: "0.50-wasm",
    execution_env: "openveriff-runner-cli",
  },
  assumptions: bench?.assumptions || [],
  checks,
  reviewer: opts.reviewer,
});

await writeFile(opts.out, `${JSON.stringify(passport, null, 2)}\n`, "utf8");
console.log(`Wrote ${opts.out} (${passport.review.gate_verdict})`);
process.exit(passport.review.gate_verdict === "READY_FOR_INTEGRATOR" ? 0 : 1);
