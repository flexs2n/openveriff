import { RELEASE_POLICY, evaluatePassport } from "../gate-engine.js";
import { DeliveryWindow } from "./delivery-window.js";

export function registerActions(actions) {
  actions.register({
    name: "get_release_policy",
    description: "Read SiliconGate Integrator Desk's 6 mandatory release policy rules.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ policy: RELEASE_POLICY }),
  });

  actions.register({
    name: "evaluate_passport",
    description: "Deterministically verify a Zero-RTL openveriff-passport/v1 JSON bundle against SiliconGate's release policy.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        passportJson: { type: "string", description: "Canonical openveriff-passport/v1 JSON string." },
        expectedContractSha256: { type: "string", description: "Optional expected supplier contract SHA-256." },
      },
      required: ["passportJson"],
      additionalProperties: false,
    },
    execute: (args) => evaluatePassport(args.passportJson, args.expectedContractSha256 || null),
  });

  actions.register(DeliveryWindow.definition());
}
