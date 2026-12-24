import { base64UrlToBytes, bytesToBase64Url, canonicalJson, sha256Hex } from "./canonical.js";

const ECDSA_PARAMS = { name: "ECDSA", namedCurve: "P-256" };
const SIGN_PARAMS = { name: "ECDSA", hash: { name: "SHA-256" } };

export async function generateSigningKeyPair() {
  const pair = await globalThis.crypto.subtle.generateKey(ECDSA_PARAMS, true, ["sign", "verify"]);
  const publicKeyJwk = await globalThis.crypto.subtle.exportKey("jwk", pair.publicKey);
  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    publicKeyJwk: {
      kty: publicKeyJwk.kty,
      crv: publicKeyJwk.crv,
      x: publicKeyJwk.x,
      y: publicKeyJwk.y,
    },
  };
}

export async function signCanonicalPayload(payloadWithoutIntegrity, keyPair) {
  const canonical = canonicalJson(payloadWithoutIntegrity);
  const payloadHash = await sha256Hex(canonical);
  const encoded = new TextEncoder().encode(canonical);
  const sigBuffer = await globalThis.crypto.subtle.sign(SIGN_PARAMS, keyPair.privateKey, encoded);
  return {
    canonical_payload_sha256: payloadHash,
    signature_alg: "ECDSA-P256-SHA256",
    public_key_jwk: keyPair.publicKeyJwk,
    signature_b64url: bytesToBase64Url(new Uint8Array(sigBuffer)),
  };
}

export async function verifyPassportSignature(passport) {
  if (!passport || typeof passport !== "object" || !passport.integrity) {
    return { valid: false, payloadHashMatch: false, signatureValid: false, reason: "Missing passport integrity block." };
  }
  const { integrity, ...payload } = passport;
  const canonical = canonicalJson(payload);
  const recomputedHash = await sha256Hex(canonical);
  const payloadHashMatch = recomputedHash === integrity.canonical_payload_sha256;

  let signatureValid = false;
  try {
    const publicKey = await globalThis.crypto.subtle.importKey(
      "jwk",
      { ...integrity.public_key_jwk, ext: true, key_ops: ["verify"] },
      ECDSA_PARAMS,
      false,
      ["verify"],
    );
    const sigBytes = base64UrlToBytes(integrity.signature_b64url || "");
    const encoded = new TextEncoder().encode(canonical);
    signatureValid = await globalThis.crypto.subtle.verify(SIGN_PARAMS, publicKey, sigBytes, encoded);
  } catch {
    signatureValid = false;
  }

  const valid = payloadHashMatch && signatureValid;
  const reason = valid
    ? "Canonical SHA-256 and ECDSA P-256 signature verified."
    : !payloadHashMatch
      ? "TAMPER_DETECTED: canonical payload SHA-256 mismatch."
      : "TAMPER_DETECTED: ECDSA P-256 signature invalid.";

  return { valid, payloadHashMatch, signatureValid, recomputedHash, reason };
}
