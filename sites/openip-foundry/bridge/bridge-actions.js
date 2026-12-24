import { getErrata, getFormalHarness, getInterfaceContract, listIpBlocks } from "../contracts.js";

export function registerActions(actions) {
  actions.register({
    name: "list_ip_blocks",
    description: "List all published OpenIP Foundry semiconductor IP blocks, versions, and SHA-256 contract digests.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => listIpBlocks(),
  });

  actions.register({
    name: "get_interface_contract",
    description: "Read the versioned interface contract, parameter bounds, requirements, and SHA-256 digest for an IP block.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        contractId: { type: "string", description: "Contract ID such as axi4-stream-skid-v1.2." },
      },
      required: ["contractId"],
      additionalProperties: false,
    },
    execute: (args) => getInterfaceContract(args.contractId),
  });

  actions.register({
    name: "get_formal_harness",
    description: "Fetch the executable Yosys Verilog formal harness and harness SHA-256 digest for an IP block.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        contractId: { type: "string", description: "Contract ID such as axi4-stream-skid-v1.2." },
      },
      required: ["contractId"],
      additionalProperties: false,
    },
    execute: (args) => getFormalHarness(args.contractId),
  });

  actions.register({
    name: "get_errata",
    description: "Read published errata advisories for an IP contract.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      properties: {
        contractId: { type: "string", description: "Contract ID such as sync-circular-fifo-v2.0." },
      },
      required: ["contractId"],
      additionalProperties: false,
    },
    execute: (args) => getErrata(args.contractId),
  });
}
