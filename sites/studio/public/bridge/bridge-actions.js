const PUBLIC_BENCHMARKS = [
  { id: "axi_stream_skid", name: "AXI-Stream Skid Buffer", version: "v1.2", topModule: "axi_stream_skid", mode: "formal" },
  { id: "sync_fifo", name: "Sync Circular FIFO", version: "v2.0", topModule: "sync_fifo", mode: "formal" },
  { id: "alu_equiv", name: "ALU Refactoring Equivalence", version: "v1.0", topModule: "alu_unit", mode: "equivalence" },
];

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
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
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

async function verifyPassportOffline(passportJson) {
  let passport;
  try {
    passport = typeof passportJson === "string" ? JSON.parse(passportJson) : passportJson;
  } catch {
    return { ok: false, accepted: false, reason: "Invalid JSON passport." };
  }
  if (!passport || passport.schema !== "openveriff-passport/v1" || !passport.integrity) {
    return { ok: true, accepted: false, reason: "Missing openveriff-passport/v1 schema or integrity block." };
  }
  const { integrity, ...payload } = passport;
  const canonical = JSON.stringify(sortKeysDeep(payload));
  const recomputed = await sha256Hex(canonical);
  const hashOk = recomputed === integrity.canonical_payload_sha256;
  let sigOk = false;
  try {
    const key = await globalThis.crypto.subtle.importKey(
      "jwk",
      { ...integrity.public_key_jwk, ext: true, key_ops: ["verify"] },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    sigOk = await globalThis.crypto.subtle.verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      key,
      base64UrlToBytes(integrity.signature_b64url || ""),
      new TextEncoder().encode(canonical),
    );
  } catch {
    sigOk = false;
  }
  const valid = hashOk && sigOk;
  return {
    ok: true,
    accepted: valid,
    verdict: valid ? "SIGNATURE_VALID" : "TAMPER_DETECTED",
    topModule: passport.design_revision?.top_module || "unknown",
    passportId: passport.passport_id || "unknown",
    disclosureLevel: passport.disclosure_level || "unknown",
  };
}

export function registerActions(actions) {
  actions.register({
    name: "get_workspace_state",
    description: "Read OpenVeriff Studio's public capabilities, WebAssembly formal engine version, and supported RTL benchmarks (never exposes visitor RTL).",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({
      studio: "OpenVeriff Design Assurance Studio",
      engine: "@yowasp/yosys 0.50 WASM",
      egressPolicy: "0-byte RTL egress",
      passportSchema: "openveriff-passport/v1",
      benchmarks: PUBLIC_BENCHMARKS,
    }),
  });

  actions.register({
    name: "list_benchmarks",
    description: "List built-in public hardware formal verification benchmarks.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ benchmarks: PUBLIC_BENCHMARKS }),
  });

  actions.register({
    name: "verify_passport_bundle",
    description: "Verify the ECDSA P-256 signature and canonical SHA-256 integrity of an openveriff-passport/v1 JSON bundle.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        passportJson: { type: "string", description: "Canonical openveriff-passport/v1 JSON string." },
      },
      required: ["passportJson"],
      additionalProperties: false,
    },
    execute: (args) => verifyPassportOffline(args.passportJson),
  });
}
