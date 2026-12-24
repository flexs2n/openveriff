import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BENCHMARKS } from "@openveriff/browser-formal-kit";
import {
  generateGitHubWorkflow,
  parseCiConfig,
  serializeCiConfig,
} from "@openveriff/verification-passport";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CI_BIN = path.join(ROOT, "packages", "verification-passport", "bin", "openveriff-ci.mjs");
const VERIFY_BIN = path.join(ROOT, "packages", "verification-passport", "bin", "openveriff-verify.mjs");

test("openveriff.yml parser, serializer, and GitHub workflow generator", async () => {
  const rootYaml = await readFile(path.join(ROOT, "openveriff.yml"), "utf8");
  const parsed = parseCiConfig(rootYaml);
  assert.equal(parsed.project, "openveriff-hardware-ci");
  assert.equal(parsed.thresholds.min_cover_percent, 100);
  assert.equal(parsed.thresholds.min_mutation_percent, 100);
  assert.equal(parsed.modules.length, 3);
  assert.equal(parsed.modules[0].name, "axi_stream_skid");
  assert.equal(parsed.modules[2].mode, "equivalence");

  const reserialized = serializeCiConfig(parsed);
  const reparsed = parseCiConfig(reserialized);
  assert.deepEqual(reparsed, parsed);

  const workflow = generateGitHubWorkflow();
  assert.match(workflow, /openveriff-ci\.mjs/);
  assert.match(workflow, /openveriff-ci-evidence/);
});

test("openveriff-ci passes full multi-module openveriff.yml, emits PR summary, RTM CSV, and verifiable passports", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "openveriff-ci-pass-"));
  const outDir = path.join(tmpDir, "out");
  const summaryFile = path.join(tmpDir, "github-summary.md");
  try {
    const res = await execFileAsync(
      process.execPath,
      [CI_BIN, "--config", path.join(ROOT, "openveriff.yml"), "--out-dir", outDir],
      {
        cwd: ROOT,
        env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
      },
    );
    assert.match(res.stdout, /OpenVeriff CI Verdict: PASS \(3\/3 modules\)/);

    const prSummary = await readFile(path.join(outDir, "pr-summary.md"), "utf8");
    assert.match(prSummary, /PASS — READY FOR MERGE/);
    assert.match(prSummary, /`axi_stream_skid`/);
    assert.match(prSummary, /`sync_fifo`/);
    assert.match(prSummary, /`alu_equiv`/);
    assert.match(prSummary, /4\/4 \(100%\)/);

    const ghSummary = await readFile(summaryFile, "utf8");
    assert.equal(ghSummary.trim(), prSummary.trim());

    const rtmCsv = await readFile(path.join(outDir, "rtm-matrix.csv"), "utf8");
    const rtmLines = rtmCsv.trim().split("\n");
    assert.ok(rtmLines.length >= 12);
    assert.match(rtmLines[0], /^req_id,module,check_id,method,status,bound,cover_percent,mutation_percent,source_sha256,passport_sha256,gate_verdict$/);
    assert.match(rtmCsv, /REQ-QUAL-COVER/);
    assert.match(rtmCsv, /REQ-QUAL-MUTATION/);

    for (const modName of ["axi_stream_skid", "sync_fifo", "alu_equiv"]) {
      const passportPath = path.join(outDir, `${modName}.passport.json`);
      const verify = await execFileAsync(process.execPath, [VERIFY_BIN, passportPath]);
      const parsedVerify = JSON.parse(verify.stdout);
      assert.equal(parsedVerify.accepted, true);
      assert.equal(parsedVerify.verdict, "ACCEPTED");
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("openveriff-ci blocks buggy RTL with exit code 1 and root-cause PR diagnostics", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "openveriff-ci-fail-"));
  const outDir = path.join(tmpDir, "out");
  try {
    let exitCode = 0;
    try {
      await execFileAsync(process.execPath, [
        CI_BIN,
        "--benchmark",
        "axi_stream_skid",
        "--variant",
        "buggy",
        "--out-dir",
        outDir,
      ]);
    } catch (err) {
      exitCode = err.code;
    }
    assert.equal(exitCode, 1);

    const prSummary = await readFile(path.join(outDir, "pr-summary.md"), "utf8");
    assert.match(prSummary, /FAIL — FORMAL CI GATE BLOCKED/);
    assert.match(prSummary, /Blocking Findings & Root-Cause Diagnostics/);
    assert.match(prSummary, /Counterexample witness triggered at cycle/);

    const passport = JSON.parse(await readFile(path.join(outDir, "openveriff-passport.json"), "utf8"));
    assert.equal(passport.review.gate_verdict, "BLOCKED_OPEN_FAILURES");
    assert.equal(passport.design_revision.rtl_included, false);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("openveriff-ci runs zero-config auto-harness verification on a standalone Verilog file", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "openveriff-ci-rtl-"));
  const rtlFile = path.join(tmpDir, "axi_stream_skid.v");
  const outDir = path.join(tmpDir, "out");
  try {
    await writeFile(rtlFile, BENCHMARKS.axi_stream_skid.fixedRtl, "utf8");
    const res = await execFileAsync(process.execPath, [
      CI_BIN,
      "--rtl",
      rtlFile,
      "--out-dir",
      outDir,
    ]);
    assert.match(res.stdout, /\[PASS\] axi_stream_skid/);
    const report = JSON.parse(await readFile(path.join(outDir, "ci-report.json"), "utf8"));
    assert.equal(report.overallVerdict, "PASS");
    assert.equal(report.modules[0].autoHarnessUsed, true);
    assert.equal(report.modules[0].cover.coveragePercent, 100);
    assert.equal(report.modules[0].mutation.mutationScorePercent, 100);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
