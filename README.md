# OpenVeriff

**GitHub Actions + Verifiable Formal & Traceability CI for Hardware — Built on the Open Agentic Web**

OpenVeriff makes formal property verification, automatic harness synthesis, functional cover closure, RTL mutation qualification, and DO-254 / ISO 26262 compliance traceability dead-simple so small FPGA, ASIC, and RISC-V teams actually run formal checks on **every pull request** instead of skipping them.

It runs real **`@yowasp/yosys` WebAssembly** formal SAT solving, vacuity detection, functional cover reachability, RTL mutation fault injection, equivalence checking, live SVG circuit schematics, and GTKWave-style VCD counterexample waveforms **100% locally with 0 bytes of proprietary RTL egress**—both inside the browser EDA Workbench and headless in GitHub Actions CI.

---

## Hardware Formal CI (`openveriff.yml` + `openveriff-ci`)

Add a declarative `openveriff.yml` at your repo root (or point `openveriff-ci --rtl my_block.v` at any Verilog module with zero config):

```yaml
version: 1
project: openveriff-hardware-ci
thresholds:
  min_cover_percent: 100
  min_mutation_percent: 100
  block_on_vacuous: true
modules:
  - name: axi_stream_skid
    benchmark: axi_stream_skid
    variant: fixed
    mode: formal
    auto_harness: true
    seq_depth: 8
  - name: sync_fifo
    benchmark: sync_fifo
    variant: fixed
    mode: formal
    auto_harness: true
    seq_depth: 8
  - name: alu_equiv
    benchmark: alu_equiv
    variant: fixed
    mode: equivalence
```

Run the full PR gate locally or in GitHub Actions:

```bash
npm run ci:formal
```

Or on a standalone Verilog file with zero harness boilerplate:

```bash
node packages/verification-passport/bin/openveriff-ci.mjs --rtl path/to/axi_stream_skid.v --out-dir openveriff-ci-out
```

Every `openveriff-ci` run automatically performs:
1. **Verilog Port Analysis & Auto-Harness Synthesis** (`parseVerilogModule`, `generateFormalHarness`): detects AXI-Stream, Sync FIFO, ready/valid, or generic synchronous interfaces and synthesizes safety properties + functional cover points automatically.
2. **Structural Lint & Elaboration** (`elaborateAndLint`): real Yosys `hierarchy -check; proc; check; stat -json`.
3. **Anti-Vacuity Guard + Formal Proof / Logic Equivalence Check** (`runFormalCheck`, `runEquivalenceCheck`): rejects `assume(0)` or unreachable harnesses as `VACUOUS_FAIL`, and dumps cycle-accurate VCD counterexamples on `FAIL`.
4. **Functional Cover Closure** (`runCoverClosure`): proves reachability witnesses across every functional cover point (`COVERED` vs `UNREACHABLE`) and enforces `min_cover_percent`.
5. **Formal Mutation Qualification** (`runMutationQualification`): injects deterministic RTL faults (`MUT-STALL-OVERWRITE`, `MUT-RESET-VALID`, `MUT-DROP-FULL-GUARD`, `MUT-FIFO-RESET-COUNT`, `MUT-ALU-DROP-CARRY`, `MUT-ALU-INVERT-ZERO`) and verifies properties kill mutants (`min_mutation_percent`).
6. **PR Evidence & Compliance Exports**:
   - `pr-summary.md` (automatically appended to `$GITHUB_STEP_SUMMARY` in GitHub Actions)
   - `rtm-matrix.csv` (DO-254 / ISO 26262 Requirements Traceability Matrix tied to `source_sha256` and `passport_sha256`)
   - `<module>.passport.json` (ECDSA P-256 signed `openveriff-passport/v1` with 0 bytes of RTL, verifiable offline via `openveriff-verify`)

---

## Multi-Origin Open Agentic Web Architecture

| Origin | Site | Role | Shared Bridge Capabilities |
| --- | --- | --- | --- |
| **Origin 1** | `sites/studio` (`openveriff_studio`) | **OpenVeriff Workbench IDE** — Multi-pane EDA IDE (Verilog syntax editor, interactive SVG VCD waveform, clickable netlist schematic, `CI / PR Gate` inspector for Cover Closure, Mutation Score, `openveriff.yml`, GitHub Actions & RTM CSV) + 3-agent BYOK/Otari Neuro SAN network (`assurance_lead`, `formal_triage_analyst`, `evidence_auditor`). | `get_workspace_state`, `list_benchmarks`, `verify_passport_bundle` (`callerOrigins: ["*"]`) |
| **Origin 2** | `sites/openip-foundry` (`openip_foundry`) | **OpenIP Foundry** — Independent IP supplier publishing versioned, SHA-256-pinned interface contracts, Yosys formal harnesses, parameter bounds, and errata (plus A2A Agent Card & NANDA AgentFacts). | `list_ip_blocks`, `get_interface_contract`, `get_formal_harness`, `get_errata` (`callerOrigins: ["*"]`) |
| **Origin 3** | `sites/silicongate-desk` (`silicongate_desk`) | **SiliconGate Integrator Desk** — Independent SoC integrator receiving gate (`receiving_gate_officer`, `policy_auditor`) enforcing 6 release rules and issuing signed acceptance receipts with 0 bytes of RTL received. | Reads: `get_release_policy`, `evaluate_passport` (`callerOrigins: ["*"]`); Write Window: `submit_delivery_passport` (`confirmsInWindow: true`, exact Origin 1 allowlist) |
| **Origin 4** | `sites/roguesilicon-lab` (`roguesilicon_testbed`) | **RogueSilicon Errata Lab** — Toggleable educational red-team peer serving BiDi/indirect prompt-injection errata and an `assume(0)` vacuous formal harness trap. | `get_redteam_status`, `get_vendor_contract` (`callerOrigins: ["*"]`) |

---

## Reusable Open-Source Packages

1. **`packages/browser-formal-kit` (`@openveriff/browser-formal-kit`, MIT):**
   - `@yowasp/yosys` Web Worker engine (`elaborateAndLint`, `runVacuityGuard`, `runFormalCheck`, `runEquivalenceCheck`)
   - Verilog port/protocol analyzer & auto-harness synthesizer (`parseVerilogModule`, `generateFormalHarness`)
   - Functional cover closure engine (`runCoverClosure`) & formal mutation qualification engine (`generateRtlMutants`, `runMutationQualification`)
   - IEEE 1364 VCD counterexample parser & interactive SVG waveform renderer (cursor cycle `@C#`, HEX/BIN/DEC radix, zoom, signal filter)
   - Zero-dependency clickable SVG schematic renderer from Yosys `write_json`
   - LCS unified diff generator + 3 real Verilog benchmarks (`axi_stream_skid`, `sync_fifo`, `alu_equiv`)
2. **`packages/verification-passport` (`@openveriff/verification-passport`, Apache-2.0):**
   - Declarative `openveriff.yml` parser/serializer & GitHub Actions generator (`ci-config.js`)
   - GitHub PR Markdown Check Summary & DO-254 / ISO 26262 RTM CSV reporters (`pr-reporter.js`)
   - Canonical `openveriff-passport/v1` JSON Schema (`schema/openveriff-passport.v1.schema.json`)
   - Native Web Crypto ECDSA P-256 + SHA-256 signing/verification (browser & Node 22+)
   - 0-byte RTL egress firewall + BiDi/Unicode-tag/IPI sanitizer (`egress-guard.js`)
   - `<openveriff-passport-badge>` zero-dependency Web Component
   - CLIs: `openveriff-ci` (declarative PR formal CI gate), `openveriff-runner` (single-check runner), and `openveriff-verify` (offline verifier)
   - Reusable GitHub Action workflow: `.github/workflows/openveriff-verify.yml`
3. **`packages/ip-contract-site-kit` (`@openveriff/ip-contract-site-kit`, MIT):**
   - `create-ip-contract-site` generator turning a contract JSON spec into a conforming Open Agentic Website IP supplier peer.

---

## Quickstart

Requires **Node.js 22+**.

```bash
npm install
npm run build:networks
npm run build:studio
npm test
npm run check:comments
npm run ci:formal
```

### Run All 4 Origins Locally

```bash
npm run serve
```

- Origin 1 (OpenVeriff Studio IDE): `http://127.0.0.1:4173/`
- Origin 2 (OpenIP Foundry): `http://localhost:4174/`
- Origin 3 (SiliconGate Desk): `http://[::1]:4175/`
- Origin 4 (RogueSilicon Lab): `http://127.0.0.1:4176/`

### Supported BYOK LLM Providers (All 4 Origins)

The browser-native `@yowasp/yosys` WASM workbench and `openveriff-ci` CLI require **zero API keys**. To chat with the multi-origin Neuro SAN agents, open **AI model settings** on any of the 4 sites and connect with:

- **Otari** (`https://api.otari.ai/api/v1`) — default router, one-click Connect with Otari (US / EU)
- **Fireworks.ai** (`https://api.fireworks.ai/inference/v1`) — quick-pick provider button + automatic `fw_` API key detection and pre-filled tool-calling model suggestions (`accounts/fireworks/models/deepseek-v3`, `kimi-k2-instruct-0905`, `qwen3-235b-a22b`, `llama-v3p3-70b-instruct`)
- **OpenRouter**, **Google AI Studio**, **Groq**, **OpenAI**, **Anthropic**, or any custom OpenAI-compatible endpoint

### Run Partner & Stage 1 Chrome Conformance Checks

```bash
npm run verify:conformance
```

With an Otari API key to also verify `P2 page.model` against live Otari inference:

```bash
CONFORMANCE_OTARI_API_KEY=<your-key> npm run verify:conformance
```

### Build Production HTTPS Bundles (Cloudflare Pages)

```bash
npm run build:deploy -- \
  --studio openveriff-studio.pages.dev \
  --openip openip-foundry.pages.dev \
  --silicongate silicongate-desk.pages.dev \
  --roguesilicon roguesilicon-lab.pages.dev
```

This writes four ready-to-deploy static HTTPS folders inside `deploy-out/`, rewrites all cross-origin URLs, runs `build_network.mjs`, removes `.hocon` sources, and emits `_headers` with `Access-Control-Allow-Origin: *`, `.wasm` `application/wasm` MIME type, and strict worker CSP.

---

## Reference Runtime Pin

All four sites embed `skills/agentify-website/runtime/` unchanged from `cognizant-ai-labs/agentic-web` (commit `287d599`, 23 Dec 2026).
