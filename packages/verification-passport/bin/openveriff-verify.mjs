import { readFile } from "node:fs/promises";
import { evaluatePassportAgainstPolicy } from "../src/index.js";

function parseArgs(argv) {
  const opts = { file: "", expectedContractSha256: null, requireZeroRtl: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--contract-sha" && argv[i + 1]) {
      opts.expectedContractSha256 = argv[++i];
    } else if (arg === "--allow-rtl") {
      opts.requireZeroRtl = false;
    } else if (!arg.startsWith("-")) {
      opts.file = arg;
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.file) {
  console.error("Usage: openveriff-verify <passport.json> [--contract-sha sha256:...] [--allow-rtl]");
  process.exit(2);
}

try {
  const raw = await readFile(opts.file, "utf8");
  const passport = JSON.parse(raw);
  const verdict = await evaluatePassportAgainstPolicy(passport, {
    expectedContractSha256: opts.expectedContractSha256,
    requireZeroRtl: opts.requireZeroRtl,
  });
  console.log(JSON.stringify(verdict, null, 2));
  process.exit(verdict.accepted ? 0 : 1);
} catch (err) {
  console.error(`Verification failed: ${err.message}`);
  process.exit(2);
}
