import { RELEASE_POLICY, gateState } from "./gate-engine.js";

export function registerActions(actions) {
  actions.register({
    name: "get_release_policy",
    description: "Read SiliconGate Integrator Desk's 6 mandatory release policy rules and current verification desk state.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ policy: RELEASE_POLICY, desk: gateState.getState() }),
  });

  actions.register({
    name: "evaluate_passport",
    description: "Deterministically verify an openveriff-passport/v1 JSON bundle against cryptographic signature, Zero-RTL disclosure, anti-vacuity, and mandatory check rules.",
    effect: "read",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        passportJson: { type: "string", description: "Canonical openveriff-passport/v1 JSON string. Optional if already pasted in desk." },
        expectedContractSha256: { type: "string", description: "Optional expected IP contract SHA-256 pin." },
      },
      additionalProperties: false,
    },
    execute: (args) => gateState.checkPassport(args?.passportJson, args?.expectedContractSha256),
  });

  actions.register({
    name: "record_delivery_acceptance",
    description: "Irreversibly issue a signed SiliconGate Integrator Acceptance Receipt for the currently verified passing Zero-RTL Passport.",
    effect: "irreversible",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        receivingEngineer: { type: "string", description: "Name of the authorizing receiving engineer." },
        expectedVersion: { type: "integer", description: "Optional current desk state version." },
      },
      additionalProperties: false,
    },
    execute: (args) => gateState.recordAcceptance(args),
  });
}
