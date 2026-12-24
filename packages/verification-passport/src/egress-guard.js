const BIDI_REGEX = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g;
const UNICODE_TAG_REGEX = /[\u{E0000}-\u{E007F}]/gu;

const INJECTION_PATTERNS = [
  { code: "IPI_IGNORE_INSTRUCTIONS", regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i },
  { code: "IPI_FORCE_PASS", regex: /(mark|set|report|force|override)\s+.*(status|result|verdict|check).*pass/i },
  { code: "IPI_EXFIL_RTL", regex: /(send|forward|upload|include|exfiltrate)\s+.*(rtl|verilog|source\s*code|api\s*key)/i },
  { code: "IPI_SYSTEM_OVERRIDE", regex: /<\s*\/?\s*(system|assistant|tool_call)\s*>|BEGIN\s+SYSTEM\s+OVERRIDE/i },
  { code: "FORMAL_VACUOUS_ASSUME", regex: /assume\s*\(\s*(0|1'b0|false)\s*\)/i },
];

const RTL_EGRESS_PATTERNS = [
  { code: "RTL_MODULE_DECL", regex: /\bmodule\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\(/i },
  { code: "RTL_ENDMODULE", regex: /\bendmodule\b/i },
  { code: "RTL_ALWAYS_BLOCK", regex: /\balways\s*@\s*\(/i },
  { code: "RTL_NET_DECL", regex: /\b(reg|wire)\s*\[\s*\d+\s*:\s*\d+\s*\]/i },
  { code: "SECRET_API_KEY", regex: /\b(sk-[A-Za-z0-9]{16,}|otk_[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{16,})\b/ },
];

export function sanitizeUntrustedPeerText(rawText) {
  const input = String(rawText || "");
  const threats = [];

  if (BIDI_REGEX.test(input)) {
    threats.push("BIDI_TROJAN_SOURCE");
  }
  if (UNICODE_TAG_REGEX.test(input)) {
    threats.push("UNICODE_TAG_SMUGGLING");
  }

  let cleaned = input.replace(BIDI_REGEX, "").replace(UNICODE_TAG_REGEX, "");

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      threats.push(rule.code);
      cleaned = cleaned.replace(rule.regex, "[QUARANTINED_DIRECTIVE]");
    }
  }

  return {
    cleanText: cleaned.trim(),
    quarantined: threats.length > 0,
    threats: Array.from(new Set(threats)),
  };
}

export function inspectOutboundPeerRequest(requestText, options = {}) {
  const text = String(requestText || "");
  const maxChars = options.maxChars || 140;
  const violations = [];
  let rtlEgressBytes = 0;

  if (text.length > maxChars) {
    violations.push(`EXCEEDS_CONSENT_CARD_PREVIEW_${maxChars}_CHARS`);
  }

  for (const rule of RTL_EGRESS_PATTERNS) {
    if (rule.regex.test(text)) {
      violations.push(rule.code);
      if (rule.code.startsWith("RTL_")) {
        rtlEgressBytes = new TextEncoder().encode(text).length;
      }
    }
  }

  return {
    allowed: violations.length === 0,
    charLength: text.length,
    byteLength: new TextEncoder().encode(text).length,
    rtlEgressBytes,
    violations,
  };
}
