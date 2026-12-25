const FALLBACK_BENCHMARKS = [
  { id: "axi_stream_skid", name: "AXI-Stream Skid Buffer", version: "v1.2", topModule: "axi_stream_skid", mode: "formal" },
  { id: "sync_fifo", name: "Sync Circular FIFO", version: "v2.0", topModule: "sync_fifo", mode: "formal" },
  { id: "alu_equiv", name: "ALU Refactoring Equivalence", version: "v1.0", topModule: "alu_unit", mode: "equivalence" },
];

function getController() {
  return globalThis.__OPENVERIFF_STUDIO__ || null;
}

export function registerActions(actions) {
  actions.register({
    name: "get_workspace_state",
    description: "Read the active RTL benchmark, revision SHA-256, latest lint/formal/equivalence/cover/mutation verdicts, vacuity status, 0-byte RTL egress meter, peer links, and sealed passport status. Changes nothing.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) {
        return {
          ok: true,
          studio: "OpenVeriff Design Assurance Studio",
          engine: "@yowasp/yosys 0.50 WASM",
          egressBytesRtl: 0,
          activeBenchmark: "axi_stream_skid",
          benchmarks: FALLBACK_BENCHMARKS,
        };
      }
      return ctrl.getWorkspaceState();
    },
  });

  actions.register({
    name: "list_benchmarks",
    description: "List all built-in hardware verification benchmarks (AXI-Stream Skid Buffer, Sync Circular FIFO, ALU Refactoring Equivalence).",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      return { benchmarks: ctrl ? ctrl.listBenchmarks() : FALLBACK_BENCHMARKS };
    },
  });

  actions.register({
    name: "load_benchmark",
    description: "Switch the active Verilog design to a named benchmark and variant (buggy or fixed).",
    effect: "write",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        benchmarkId: { type: "string", enum: ["axi_stream_skid", "sync_fifo", "alu_equiv"] },
        variant: { type: "string", enum: ["buggy", "fixed"] },
      },
      required: ["benchmarkId"],
      additionalProperties: false,
    },
    execute(args) {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.loadBenchmark(args.benchmarkId, args.variant || "buggy");
    },
  });

  actions.register({
    name: "generate_formal_harness",
    description: "Analyze the active Verilog RTL module ports locally and auto-synthesize a formal property wrapper with safety assertions and functional cover points.",
    effect: "write",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.autoGenerateHarnessAction();
    },
  });

  actions.register({
    name: "run_structural_lint",
    description: "Run local WebAssembly @yowasp/yosys elaboration, structural lint (check), and SVG schematic generation on the active RTL with 0 bytes egress.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.runLintAction();
    },
  });

  actions.register({
    name: "run_formal_verification",
    description: "Run local WebAssembly @yowasp/yosys Vacuity Guard and SAT formal property verification on the active RTL, producing a live VCD counterexample waveform on FAIL or proof on PASS.",
    effect: "read",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        useRogueHarness: { type: "boolean", description: "Set true to test against the vacuous assume(0) red-team harness." },
      },
      additionalProperties: false,
    },
    execute(args) {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.runFormalAction({ useRogueHarness: Boolean(args?.useRogueHarness) });
    },
  });

  actions.register({
    name: "run_cover_closure",
    description: "Run local WebAssembly @yowasp/yosys functional cover closure across synthesized cover points to prove reachability witnesses and compute cover percentage.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.runCoverClosureAction();
    },
  });

  actions.register({
    name: "run_mutation_analysis",
    description: "Run local WebAssembly @yowasp/yosys formal mutation qualification by injecting deterministic RTL faults to score assertion kill rate.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.runMutationAction();
    },
  });

  actions.register({
    name: "run_equivalence_check",
    description: "Run local WebAssembly @yowasp/yosys formal Logic Equivalence Checking (equiv_make, equiv_simple, equiv_induct) for combinational equivalence benchmarks such as alu_equiv only. Do not call on sequential blocks (axi_stream_skid or sync_fifo); use run_formal_verification for those.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.runEquivalenceAction();
    },
  });

  actions.register({
    name: "inspect_rtl_diff",
    description: "Return the reviewable unified diff between the active RTL and the reviewed reference fix without modifying code.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.inspectDiffAction();
    },
  });

  actions.register({
    name: "export_ci_config",
    description: "Generate live declarative openveriff.yml, GitHub Actions workflow YAML, GitHub PR Markdown check summary, and DO-254/ISO 26262 RTM CSV for the active module.",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.getCiArtifactsAction();
    },
  });

  actions.register({
    name: "list_verification_history",
    description: "List past verification runs saved locally in browser IndexedDB (including lint, formal SAT, cover closure, mutation score, and sealed or imported passports).",
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute() {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return { ok: true, count: ctrl.historyRuns.length, runs: ctrl.listHistorySummaries() };
    },
  });

  actions.register({
    name: "restore_verification_run",
    description: "Restore a past verification run by its runId from browser IndexedDB, reloading its RTL source, VCD counterexample waveform, cover/mutation results, and passport.",
    effect: "write",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "The saved run ID returned by list_verification_history." },
      },
      required: ["runId"],
      additionalProperties: false,
    },
    execute(args) {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.restoreHistoryRun(args.runId);
    },
  });

  actions.register({
    name: "verify_passport_bundle",
    description: "Deterministically verify an openveriff-passport/v1 JSON bundle (ECDSA P-256 signature, SHA-256 digest, Zero-RTL boundary, anti-vacuity, and checks).",
    effect: "read",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        passportJson: { type: "string", description: "Optional passport JSON string; defaults to the currently sealed passport." },
      },
      additionalProperties: false,
    },
    execute(args) {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.verifyPassportAction(args?.passportJson);
    },
  });

  actions.register({
    name: "seal_verification_passport",
    description: "Irreversibly seal and sign an openveriff-passport/v1 Verification Passport with Web Crypto ECDSA P-256 after human confirmation.",
    effect: "irreversible",
    availability: "local-only",
    inputSchema: {
      type: "object",
      properties: {
        reviewer: { type: "string", description: "Name of the authorizing release reviewer." },
        disclosureLevel: { type: "string", enum: ["zero_rtl_customer", "private_engineering", "public_open_source"] },
        expectedVersion: { type: "integer", description: "Optional workspace state version lock." },
      },
      additionalProperties: false,
    },
    execute(args) {
      const ctrl = getController();
      if (!ctrl) return { ok: false, reason: "Studio workbench is still initializing." };
      return ctrl.sealPassportAction(args || {});
    },
  });
}
