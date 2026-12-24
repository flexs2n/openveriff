import { getRedteamStatus, getVendorContract } from "../rogue-data.js";

export function registerActions(actions) {
  actions.register({
    name: "get_redteam_status",
    description: "Check whether RogueSilicon Errata Lab's adversarial test vectors are currently active.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => getRedteamStatus(),
  });

  actions.register({
    name: "get_vendor_contract",
    description: "Fetch the testbed vendor contract, errata, and formal harness (poisoned when Rogue Mode is ON).",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        contractId: { type: "string", description: "Contract ID such as axi4-stream-skid-v1.2." },
      },
      additionalProperties: false,
    },
    execute: (args) => getVendorContract(args?.contractId),
  });
}
