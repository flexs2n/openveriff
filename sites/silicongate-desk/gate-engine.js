export const RELEASE_POLICY = {
  integrator: "SiliconGate Integrator Desk",
  policy_version: "2026-12-24.1",
  rules: [
    { id: "R1_SCHEMA", title: "Canonical Schema", detail: "Passport must declare schema openveriff-passport/v1." },
    { id: "R2_CRYPTO_INTEGRITY", title: "ECDSA P-256 + SHA-256 Signature", detail: "Canonical payload hash and ECDSA P-256 signature must verify with 0-byte tamper tolerance." },
    { id: "R3_ZERO_RTL_DISCLOSURE", title: "Zero-RTL Boundary", detail: "Delivery passport must contain 0 bytes of proprietary RTL (rtl_included === false)." },
    { id: "R4_ANTI_VACUITY", title: "Unwaivable Anti-Vacuity", detail: "Zero VACUOUS_FAIL checks permitted; vacuity failures cannot be waived." },
    { id: "R5_MANDATORY_CHECKS", title: "Mandatory Check Closure", detail: "Every check must return PASS or carry a named, justified waiver." },
    { id: "R6_CONTRACT_PIN", title: "Contract Digest Alignment", detail: "If an expected IP contract SHA-256 is pinned, passport ip_contract.contract_sha256 must match." },
  ],
};

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] !== undefined) out[k] = sortKeysDeep(value[k]);
    }
    return out;
  }
  return value;
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function base64UrlToBytes(text) {
  const padded = text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function evaluatePassport(passportInput, expectedContractSha256 = null) {
  let passport = passportInput;
  if (typeof passport === "string") {
    try {
      passport = JSON.parse(passport);
    } catch {
      return { accepted: false, verdict: "REJECTED", findings: [{ rule: "R1_SCHEMA", passed: false, detail: "Invalid JSON payload." }], reasons: ["Invalid JSON payload."] };
    }
  }

  const findings = [];
  const reasons = [];

  const schemaOk = passport?.schema === "openveriff-passport/v1";
  findings.push({ rule: "R1_SCHEMA", passed: schemaOk, detail: schemaOk ? "openveriff-passport/v1" : `Unexpected schema: ${passport?.schema}` });
  if (!schemaOk) reasons.push("Invalid passport schema.");

  let sigOk = false;
  let sigDetail = "Missing integrity block.";
  if (passport && typeof passport === "object" && passport.integrity) {
    const { integrity, ...payload } = passport;
    const canonical = JSON.stringify(sortKeysDeep(payload));
    const recomputed = await sha256Hex(canonical);
    const hashOk = recomputed === integrity.canonical_payload_sha256;
    let ecdsaOk = false;
    try {
      const pubKey = await globalThis.crypto.subtle.importKey(
        "jwk",
        { ...integrity.public_key_jwk, ext: true, key_ops: ["verify"] },
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      );
      ecdsaOk = await globalThis.crypto.subtle.verify(
        { name: "ECDSA", hash: { name: "SHA-256" } },
        pubKey,
        base64UrlToBytes(integrity.signature_b64url || ""),
        new TextEncoder().encode(canonical),
      );
    } catch {
      ecdsaOk = false;
    }
    sigOk = hashOk && ecdsaOk;
    sigDetail = sigOk
      ? "Canonical SHA-256 and ECDSA P-256 signature verified."
      : !hashOk
        ? "TAMPER_DETECTED: canonical payload SHA-256 mismatch."
        : "TAMPER_DETECTED: ECDSA P-256 signature invalid.";
  }
  findings.push({ rule: "R2_CRYPTO_INTEGRITY", passed: sigOk, detail: sigDetail });
  if (!sigOk) reasons.push(sigDetail);

  const zeroRtlOk = passport?.design_revision?.rtl_included === false && passport?.design_revision?.egress_bytes_rtl === 0 && !passport?.design_revision?.rtl_source;
  findings.push({
    rule: "R3_ZERO_RTL_DISCLOSURE",
    passed: zeroRtlOk,
    detail: zeroRtlOk ? "0 bytes RTL in delivery passport." : "Proprietary RTL detected in delivery passport.",
  });
  if (!zeroRtlOk) reasons.push("Zero-RTL policy violated.");

  const checks = Array.isArray(passport?.checks) ? passport.checks : [];
  const vacuityOk = checks.length > 0 && !checks.some((c) => c.status === "VACUOUS_FAIL");
  findings.push({
    rule: "R4_ANTI_VACUITY",
    passed: vacuityOk,
    detail: vacuityOk ? "Zero vacuous proof traps detected." : "VACUOUS_FAIL or empty check list rejected.",
  });
  if (!vacuityOk) reasons.push("Anti-vacuity rule failed.");

  const waivers = Array.isArray(passport?.waivers) ? passport.waivers : [];
  const validWaivers = new Set(waivers.filter((w) => w.check_id && w.approver && w.reason).map((w) => w.check_id));
  const blocking = checks.filter((c) => c.status !== "PASS" && !(c.status === "WAIVED" && validWaivers.has(c.check_id)));
  const checksOk = checks.length > 0 && blocking.length === 0;
  findings.push({
    rule: "R5_MANDATORY_CHECKS",
    passed: checksOk,
    detail: checksOk ? `All ${checks.length} checks passed.` : `Blocking: ${blocking.map((c) => `${c.check_id}=${c.status}`).join(", ")}`,
  });
  if (!checksOk) reasons.push("Mandatory checks not satisfied.");

  const pinOk = !expectedContractSha256 || passport?.ip_contract?.contract_sha256 === expectedContractSha256;
  findings.push({
    rule: "R6_CONTRACT_PIN",
    passed: pinOk,
    detail: pinOk ? "Contract digest aligned." : "Contract SHA-256 mismatch.",
  });
  if (!pinOk) reasons.push("Contract digest mismatch.");

  const accepted = findings.every((f) => f.passed);
  return {
    accepted,
    verdict: accepted ? "ACCEPTED" : "REJECTED",
    policy_version: RELEASE_POLICY.policy_version,
    top_module: passport?.design_revision?.top_module || "unknown",
    passport_id: passport?.passport_id || "unknown",
    passport_sha256: passport?.integrity?.canonical_payload_sha256 || null,
    findings,
    reasons,
  };
}

export async function signAcceptanceReceipt(evaluation, receivingEngineer = "SiliconGate Release Officer") {
  const pair = await globalThis.crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubJwk = await globalThis.crypto.subtle.exportKey("jwk", pair.publicKey);
  const receiptBody = {
    schema: "silicongate-receipt/v1",
    receipt_id: `sg-${Date.now().toString(36)}`,
    integrator: RELEASE_POLICY.integrator,
    policy_version: RELEASE_POLICY.policy_version,
    passport_id: evaluation.passport_id,
    passport_sha256: evaluation.passport_sha256,
    top_module: evaluation.top_module,
    verdict: evaluation.verdict,
    rtl_received_bytes: 0,
    receiving_engineer: receivingEngineer,
    decided_at: new Date().toISOString(),
  };
  const canonical = JSON.stringify(sortKeysDeep(receiptBody));
  const receiptSha = await sha256Hex(canonical);
  const sig = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    pair.privateKey,
    new TextEncoder().encode(canonical),
  );
  return {
    ...receiptBody,
    integrity: {
      receipt_sha256: receiptSha,
      signature_alg: "ECDSA-P256-SHA256",
      public_key_jwk: { kty: pubJwk.kty, crv: pubJwk.crv, x: pubJwk.x, y: pubJwk.y },
      signature_b64url: bytesToBase64Url(new Uint8Array(sig)),
    },
  };
}

export const RECEIPTS_STORAGE_KEY = "silicongate-receipts-v1";

function loadPersistedReceipts() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(RECEIPTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePersistedReceipts(receipts) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(receipts.slice(0, 50)));
  } catch {}
}

class GateState {
  constructor() {
    this.version = 1;
    this.lastPassportJson = "";
    this.lastEvaluation = null;
    this.receipts = loadPersistedReceipts();
  }

  getState() {
    return {
      version: this.version,
      policy: RELEASE_POLICY,
      hasLoadedPassport: Boolean(this.lastPassportJson),
      lastEvaluation: this.lastEvaluation,
      receiptCount: this.receipts.length,
      latestReceipt: this.receipts[this.receipts.length - 1] || null,
      receipts: this.receipts,
    };
  }

  async checkPassport(passportJson, expectedContractSha256) {
    const raw = passportJson || this.lastPassportJson;
    if (!raw) {
      return { ok: false, reason: "No passport JSON provided or loaded on the desk." };
    }
    this.lastPassportJson = typeof raw === "string" ? raw : JSON.stringify(raw);
    const evaluation = await evaluatePassport(raw, expectedContractSha256 || null);
    this.lastEvaluation = evaluation;
    this.version += 1;
    return { ok: true, version: this.version, evaluation };
  }

  checkAcceptance(args) {
    if (!this.lastEvaluation) {
      return { ok: false, reason: "Evaluate a passport first before recording delivery acceptance." };
    }
    if (!this.lastEvaluation.accepted) {
      return { ok: false, reason: `Cannot accept rejected passport: ${this.lastEvaluation.reasons.join("; ")}` };
    }
    if (args?.expectedVersion !== undefined && args.expectedVersion !== this.version) {
      return { ok: false, reason: `State version mismatch (expected ${this.version}). Re-read state first.` };
    }
    return { ok: true, evaluation: this.lastEvaluation, engineer: args?.receivingEngineer || "SiliconGate Release Officer" };
  }

  async recordAcceptance(args) {
    const check = this.checkAcceptance(args);
    if (!check.ok) {
      return check;
    }
    const receipt = await signAcceptanceReceipt(check.evaluation, check.engineer);
    this.receipts.push(receipt);
    savePersistedReceipts(this.receipts);
    this.version += 1;
    return { ok: true, receipt };
  }
}

export const gateState = new GateState();
