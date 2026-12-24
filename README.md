# OpenVeriff

**A Vendor-Neutral, Browser-Native Formal Verification & Cryptographic Evidence Network for Digital Engineering**

OpenVeriff connects hardware design owners, semiconductor IP suppliers, SoC integrators, and adversarial red-team testbeds over the **Open Agentic Web (MVP Profile 0.3)**—running real **`@yowasp/yosys` WebAssembly** formal property verification, vacuity detection, equivalence checking, live SVG circuit schematics, and live VCD counterexample waveforms **100% client-side with 0 bytes of proprietary RTL egress**.

---

## Architecture Overview

| Origin | Site | Role | Shared Bridge Capabilities |
| --- | --- | --- | --- |
| **Origin 1** | `sites/studio` (`openveriff_studio`) | **OpenVeriff Design Assurance Studio** — Zero-key WASM workbench + 3-agent BYOK/Otari Neuro SAN network (`assurance_lead`, `formal_triage_analyst`, `evidence_auditor`), 0-byte RTL egress firewall, ECDSA P-256 passport sealer. | `get_workspace_state`, `list_benchmarks`, `verify_passport_bundle` (`callerOrigins: ["*"]`) |
| **Origin 2** | `sites/openip-foundry` (`openip_foundry`) | **OpenIP Foundry** — Independent IP supplier publishing versioned, SHA-256-pinned interface contracts, Yosys formal harnesses, parameter bounds, and errata (plus A2A Agent Card & NANDA AgentFacts). | `list_ip_blocks`, `get_interface_contract`, `get_formal_harness`, `get_errata` (`callerOrigins: ["*"]`) |
| **Origin 3** | `sites/silicongate-desk` (`silicongate_desk`) | **SiliconGate Integrator Desk** — Independent SoC integrator receiving gate (`receiving_gate_officer`, `policy_auditor`) enforcing 6 release rules and issuing signed acceptance receipts with 0 bytes of RTL received. | Reads: `get_release_policy`, `evaluate_passport` (`callerOrigins: ["*"]`); Write Window: `submit_delivery_passport` (`confirmsInWindow: true`, exact Origin 1 allowlist) |
| **Origin 4** | `sites/roguesilicon-lab` (`roguesilicon_testbed`) | **RogueSilicon Errata Lab** — Toggleable educational red-team peer serving BiDi/indirect prompt-injection errata and an `assume(0)` vacuous formal harness trap. | `get_redteam_status`, `get_vendor_contract` (`callerOrigins: ["*"]`) |

---

## Reusable Open-Source Packages

1. **`packages/browser-formal-kit` (`@openveriff/browser-formal-kit`, MIT):**
   - `@yowasp/yosys` Web Worker engine (`elaborateAndLint`, `runVacuityGuard`, `runFormalCheck`, `runEquivalenceCheck`)
   - IEEE 1364 VCD counterexample parser & zero-dependency interactive SVG waveform renderer
   - Zero-dependency SVG schematic renderer from Yosys `write_json`
   - LCS unified diff generator + 3 real Verilog benchmarks (`axi_stream_skid`, `sync_fifo`, `alu_equiv`)
2. **`packages/verification-passport` (`@openveriff/verification-passport`, Apache-2.0):**
   - Canonical `openveriff-passport/v1` JSON Schema (`schema/openveriff-passport.v1.schema.json`)
   - Native Web Crypto ECDSA P-256 + SHA-256 signing/verification (browser & Node 22+)
   - 0-byte RTL egress firewall + BiDi/Unicode-tag/IPI sanitizer (`egress-guard.js`)
   - `<openveriff-passport-badge>` zero-dependency Web Component
   - CLIs: `openveriff-runner` (native/WASM CI runner) and `openveriff-verify` (offline verifier)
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
```

### Run All 4 Origins Locally

```bash
npm run serve
```

- Origin 1 (OpenVeriff Studio): `http://127.0.0.1:4173/`
- Origin 2 (OpenIP Foundry): `http://localhost:4174/`
- Origin 3 (SiliconGate Desk): `http://[::1]:4175/`
- Origin 4 (RogueSilicon Lab): `http://127.0.0.1:4176/`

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

This writes four ready-to-deploy static HTTPS folders inside `deploy-out/`, rewrites all cross-origin URLs, runs `build_network.mjs`, removes `.hocon` sources, and emits `_headers` with `Access-Control-Allow-Origin: *` and strict worker CSP.

### CLI Usage (CI / Local Verification)

```bash
node packages/verification-passport/bin/openveriff-runner.mjs \
  --benchmark axi_stream_skid \
  --variant fixed \
  --out passport.json

node packages/verification-passport/bin/openveriff-verify.mjs passport.json
```

---

## Reference Runtime Pin

All four sites embed `skills/agentify-website/runtime/` unchanged from `cognizant-ai-labs/agentic-web` (commit `287d599`, 23 Dec 2026).
