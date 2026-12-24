import { sha256Hex } from "./canonical.js";
import { generateSigningKeyPair, signCanonicalPayload, verifyPassportSignature } from "./crypto.js";

export const PASSPORT_SCHEMA = "openveriff-passport/v1";

export const VALID_STATUSES = new Set([
  "PASS",
  "FAIL",
  "VACUOUS_FAIL",
  "INCONCLUSIVE",
  "ERROR",
  "NOT RUN",
  "WAIVED",
]);

function computeGateVerdict(checks, waivers = []) {
  const waivedIds = new Set(waivers.map((w) => w.check_id));
  const hasVacuous = checks.some((c) => c.status === "VACUOUS_FAIL");
  if (hasVacuous) {
    return "BLOCKED_VACUOUS_PROOF";
  }
  const blocking = checks.filter((c) => c.status !== "PASS" && !(c.status === "WAIVED" && waivedIds.has(c.check_id)));
  if (blocking.length > 0) {
    return "BLOCKED_OPEN_FAILURES";
  }
  return "READY_FOR_INTEGRATOR";
}

export async function buildAndSignPassport({
  passportId,
  disclosureLevel = "zero_rtl_customer",
  topModule,
  rtlSource,
  parameters = {},
  ipContract = {},
  toolchain = {},
  checks = [],
  waivers = [],
  assumptions = [],
  reviewer = "Lead DV Engineer",
  supersedes = null,
  keyPair = null,
} = {}) {
  const activeKeyPair = keyPair || (await generateSigningKeyPair());
  const sourceSha = await sha256Hex(String(rtlSource || ""));
  const normalizedChecks = checks.map((c) => ({
    check_id: c.check_id,
    requirement_id: c.requirement_id,
    method: c.method,
    status: VALID_STATUSES.has(c.status) ? c.status : "ERROR",
    bound: c.bound ?? null,
    raw_log_sha256: c.raw_log_sha256 || null,
    counterexample_vcd_sha256: c.counterexample_vcd_sha256 || null,
  }));

  const includeRtl = disclosureLevel === "private_engineering";
  const payload = {
    schema: PASSPORT_SCHEMA,
    passport_id: passportId || `ovf-${Date.now().toString(36)}`,
    disclosure_level: disclosureLevel,
    issued_at: new Date().toISOString(),
    supersedes,
    design_revision: {
      top_module: topModule || "unknown_top",
      source_sha256: sourceSha,
      rtl_included: includeRtl,
      rtl_source: includeRtl ? String(rtlSource || "") : undefined,
      egress_bytes_rtl: 0,
      parameters,
    },
    ip_contract: {
      supplier_origin: ipContract.supplier_origin || "local",
      contract_id: ipContract.contract_id || "none",
      contract_version: ipContract.contract_version || "1.0",
      contract_sha256: ipContract.contract_sha256 || null,
      harness_sha256: ipContract.harness_sha256 || null,
    },
    toolchain: {
      engine: toolchain.engine || "@yowasp/yosys",
      version: toolchain.version || "0.50-wasm",
      execution_env: toolchain.execution_env || "browser-wasm-worker",
      tool_sha256: toolchain.tool_sha256 || null,
    },
    assumptions,
    checks: normalizedChecks,
    waivers,
    review: {
      reviewer,
      confirmed_at: new Date().toISOString(),
      gate_verdict: computeGateVerdict(normalizedChecks, waivers),
    },
  };

  const integrity = await signCanonicalPayload(payload, activeKeyPair);
  return { ...payload, integrity };
}

export function tamperPassportOneByte(passport) {
  const clone = structuredClone(passport);
  if (clone.review && typeof clone.review.reviewer === "string" && clone.review.reviewer.length > 0) {
    const last = clone.review.reviewer.slice(-1);
    const replacement = last === "X" ? "Y" : "X";
    clone.review.reviewer = clone.review.reviewer.slice(0, -1) + replacement;
  } else {
    clone.passport_id = `${clone.passport_id || "ovf"}!`;
  }
  return clone;
}

export async function evaluatePassportAgainstPolicy(passport, policy = {}) {
  const findings = [];
  const reasons = [];

  const schemaOk = passport?.schema === PASSPORT_SCHEMA;
  findings.push({ rule: "R1_SCHEMA", passed: schemaOk, detail: schemaOk ? PASSPORT_SCHEMA : `Unexpected schema: ${passport?.schema}` });
  if (!schemaOk) {
    reasons.push("Invalid passport schema version.");
  }

  const sig = await verifyPassportSignature(passport);
  findings.push({ rule: "R2_CRYPTO_INTEGRITY", passed: sig.valid, detail: sig.reason });
  if (!sig.valid) {
    reasons.push(sig.reason);
  }

  const requireZeroRtl = policy.requireZeroRtl !== false;
  const zeroRtlOk = !requireZeroRtl || (passport?.design_revision?.rtl_included === false && passport?.design_revision?.egress_bytes_rtl === 0 && !passport?.design_revision?.rtl_source);
  findings.push({
    rule: "R3_ZERO_RTL_DISCLOSURE",
    passed: zeroRtlOk,
    detail: zeroRtlOk ? "0 bytes RTL in delivery passport." : "Proprietary RTL leaked into delivery passport.",
  });
  if (!zeroRtlOk) {
    reasons.push("Zero-RTL disclosure policy violated.");
  }

  const checks = Array.isArray(passport?.checks) ? passport.checks : [];
  const hasChecks = checks.length > 0;
  const vacuousHits = checks.filter((c) => c.status === "VACUOUS_FAIL");
  const vacuityOk = hasChecks && vacuousHits.length === 0;
  findings.push({
    rule: "R4_ANTI_VACUITY",
    passed: vacuityOk,
    detail: vacuityOk ? "Zero vacuous proof traps detected." : "Unwaivable VACUOUS_FAIL or missing checks.",
  });
  if (!vacuityOk) {
    reasons.push("Vacuity proof integrity failed.");
  }

  const waivers = Array.isArray(passport?.waivers) ? passport.waivers : [];
  const validWaiverIds = new Set(waivers.filter((w) => w.check_id && w.approver && w.reason).map((w) => w.check_id));
  const unwaivedBad = checks.filter((c) => c.status !== "PASS" && !(c.status === "WAIVED" && validWaiverIds.has(c.check_id)));
  const statusOk = hasChecks && unwaivedBad.length === 0;
  findings.push({
    rule: "R5_MANDATORY_CHECKS",
    passed: statusOk,
    detail: statusOk ? `All ${checks.length} checks passed or validly waived.` : `Blocking checks: ${unwaivedBad.map((c) => `${c.check_id}=${c.status}`).join(", ")}`,
  });
  if (!statusOk) {
    reasons.push(`Mandatory checks not satisfied (${unwaivedBad.map((c) => c.status).join(", ")}).`);
  }

  let contractOk = true;
  if (policy.expectedContractSha256) {
    contractOk = passport?.ip_contract?.contract_sha256 === policy.expectedContractSha256;
  }
  findings.push({
    rule: "R6_CONTRACT_PIN",
    passed: contractOk,
    detail: contractOk ? "IP contract SHA-256 matches policy." : "IP contract SHA-256 mismatch against approved supplier release.",
  });
  if (!contractOk) {
    reasons.push("IP contract digest does not match approved supplier pin.");
  }

  const accepted = findings.every((f) => f.passed);
  return {
    accepted,
    verdict: accepted ? "ACCEPTED" : "REJECTED",
    findings,
    reasons,
    passportSha256: passport?.integrity?.canonical_payload_sha256 || null,
  };
}
