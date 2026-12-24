import "@openveriff/verification-passport/badge";
import { getBenchmark, tamperPassportOneByte } from "./deps-bridge.js";
import { PEER_ORIGINS, StudioController } from "./studio-controller.js";
import "./styles.css";

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function statusPill(status) {
  const s = status || "NOT RUN";
  const cls = s === "PASS" || s === "ACCEPTED" || s === "READY_FOR_INTEGRATOR"
    ? "pill pass"
    : s === "FAIL" || s === "VACUOUS_FAIL" || s === "REJECTED" || s === "ERROR" || s.startsWith("BLOCKED")
      ? "pill fail"
      : "pill warn";
  return `<span class="${cls}">${escapeHtml(s)}</span>`;
}

const ctrl = new StudioController({ onChange: render });
globalThis.__OPENVERIFF_STUDIO__ = ctrl;

let activeTab = "design";

function setTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tabId;
  });
}

function render(state) {
  const bench = getBenchmark(state.activeBenchmarkId);

  const busyBanner = document.querySelector("#busy-banner");
  if (busyBanner) {
    busyBanner.hidden = !state.busy;
    busyBanner.textContent = state.busyLabel || "Running WebAssembly formal solver...";
  }

  const hashEl = document.querySelector("#source-sha");
  if (hashEl) hashEl.textContent = state.sourceSha256;

  const egressEl = document.querySelector("#egress-pill");
  if (egressEl) egressEl.textContent = `RTL Egress: ${state.egressBytesRtl} bytes`;

  const editor = document.querySelector("#rtl-editor");
  if (editor && document.activeElement !== editor) {
    editor.value = state.rtlSource;
  }

  const topInput = document.querySelector("#top-module-input");
  if (topInput && document.activeElement !== topInput) {
    topInput.value = state.topModule;
  }

  const lintBox = document.querySelector("#lint-summary");
  if (lintBox) {
    if (state.lintResult) {
      lintBox.innerHTML = `
        <div class="metric-row">
          ${statusPill(state.lintResult.status)}
          <span class="mono">Cells: ${state.lintResult.stats.numCells} · Wires: ${state.lintResult.stats.numWires} · Ports: ${state.lintResult.stats.numPorts} · ${state.lintResult.durationMs}ms</span>
        </div>
      `;
    } else {
      lintBox.innerHTML = `<div class="metric-row">${statusPill("NOT RUN")} <span class="muted">Click Elaborate &amp; Render Schematic to compile RTL in WebAssembly.</span></div>`;
    }
  }

  const schematicSlot = document.querySelector("#schematic-slot");
  if (schematicSlot) {
    schematicSlot.innerHTML = state.lintResult?.schematicSvg || `<p class="muted mono">Run Elaborate &amp; Lint to synthesize and render the live SVG schematic.</p>`;
  }

  const contractBox = document.querySelector("#active-contract-card");
  if (contractBox && state.activeContract) {
    const c = state.activeContract;
    contractBox.innerHTML = `
      <div class="card-head">
        <h3>${escapeHtml(c.id)} (${escapeHtml(c.source)})</h3>
        ${c.quarantined ? statusPill("QUARANTINED") : statusPill("PINNED")}
      </div>
      <p class="mono digest">Contract SHA-256: ${escapeHtml(c.contract_sha256 || "n/a")}</p>
      <p class="mono digest">Harness SHA-256: ${escapeHtml(c.harness_sha256 || "n/a")}</p>
      ${c.threats?.length ? `<p class="threat-banner">Blocked Threats: ${escapeHtml(c.threats.join(", "))}</p>` : ""}
      ${c.errata?.length ? `<p class="muted">Sanitized Errata: ${escapeHtml(c.errata.map((e) => e.summary).join(" | "))}</p>` : ""}
    `;
  }

  const egressLogEl = document.querySelector("#egress-log");
  if (egressLogEl) {
    egressLogEl.innerHTML = state.egressLog.length
      ? state.egressLog.slice(0, 6).map((item) => `<li>${item.allowed ? statusPill("ALLOWED") : statusPill("BLOCKED")} <span class="mono">${escapeHtml(item.targetOrigin)}</span> — ${escapeHtml(item.queryText)} <strong>(${item.rtlEgressBytes} B RTL)</strong></li>`).join("")
      : `<li class="muted">No outbound peer calls yet. 0 bytes of RTL transmitted.</li>`;
  }

  const reqTable = document.querySelector("#req-table-body");
  if (reqTable && bench) {
    const formalStatus = bench.mode === "equivalence"
      ? (state.equivResult?.status || "NOT RUN")
      : (state.formalResult?.status || "NOT RUN");
    const vacStatus = state.formalResult?.vacuity?.status || (bench.mode === "equivalence" ? "PASS" : "NOT RUN");
    reqTable.innerHTML = bench.requirements.map((r) => `
      <tr>
        <td class="mono">${escapeHtml(r.id)}</td>
        <td><strong>${escapeHtml(r.title)}</strong><br><span class="muted">${escapeHtml(r.plainText)}</span></td>
        <td class="mono">${bench.mode === "equivalence" ? "yosys equiv_simple/induct" : "yosys sat BMC + vacuity"}</td>
        <td>${statusPill(vacStatus)}</td>
        <td>${statusPill(formalStatus)}</td>
      </tr>
    `).join("");
  }

  const formalBox = document.querySelector("#formal-verdict-box");
  if (formalBox) {
    if (state.formalResult) {
      const f = state.formalResult;
      formalBox.innerHTML = `
        <div class="metric-row">
          <span>Formal Verdict: ${statusPill(f.status)}</span>
          <span>Vacuity Guard: ${statusPill(f.vacuity?.status)}</span>
          <span class="mono">Bound: ${f.bound} cycles · ${f.durationMs}ms</span>
        </div>
        <p class="muted">${escapeHtml(f.vacuity?.detail || "")}</p>
        ${f.status === "FAIL" ? `<p class="threat-banner">Counterexample found at Cycle C${f.failingCycle}. Inspect the live SVG waveform below or open the Reviewable Diff tab.</p>` : ""}
        ${f.status === "VACUOUS_FAIL" ? `<p class="threat-banner">VACUOUS PROOF BLOCKED: Harness assumptions prevent reaching legal target state. Release gate failed closed.</p>` : ""}
      `;
    } else if (state.equivResult) {
      const eq = state.equivResult;
      formalBox.innerHTML = `
        <div class="metric-row">
          <span>Equivalence Verdict: ${statusPill(eq.status)}</span>
          <span class="mono">Unproven $equiv cells: ${eq.unprovenCells} · ${eq.durationMs}ms</span>
        </div>
      `;
    } else {
      formalBox.innerHTML = `<p class="muted">No formal or equivalence run executed for the current RTL revision yet.</p>`;
    }
  }

  const waveformSlot = document.querySelector("#waveform-slot");
  if (waveformSlot) {
    waveformSlot.innerHTML = state.formalResult?.waveformSvg || `<p class="muted mono">Run Formal Proof on a buggy RTL block to inspect a live Yosys SAT VCD counterexample waveform.</p>`;
  }

  const rawLogEl = document.querySelector("#raw-solver-log");
  if (rawLogEl) {
    rawLogEl.textContent = state.formalResult?.rawLog || state.equivResult?.rawLog || state.lintResult?.rawLog || "No solver output yet.";
  }

  const diffBox = document.querySelector("#diff-viewer");
  if (diffBox) {
    const diff = state.inspectDiffAction();
    if (diff.ok) {
      diffBox.innerHTML = diff.hunks.map((h) => {
        const cls = h.type === "add" ? "diff-add" : h.type === "remove" ? "diff-rem" : "diff-ctx";
        const prefix = h.type === "add" ? "+" : h.type === "remove" ? "-" : " ";
        return `<div class="${cls}"><span class="ln">${h.lineLeft ?? ""}</span><span class="ln">${h.lineRight ?? ""}</span><span>${prefix}${escapeHtml(h.text)}</span></div>`;
      }).join("");
    }
  }

  const passportSlot = document.querySelector("#passport-output");
  const badgeSlot = document.querySelector("#passport-badge-slot");
  const tamperBtn = document.querySelector("#btn-tamper");
  const downloadBtn = document.querySelector("#btn-download-passport");
  const copyBtn = document.querySelector("#btn-copy-passport");
  if (passportSlot && badgeSlot) {
    if (state.sealedPassport) {
      const shown = state.tamperedMode ? tamperPassportOneByte(state.sealedPassport) : state.sealedPassport;
      const ver = state.lastVerification;
      badgeSlot.innerHTML = `
        <openveriff-passport-badge
          verdict="${escapeHtml(ver?.verdict || shown.review.gate_verdict)}"
          module="${escapeHtml(shown.design_revision.top_module)}"
          contract="${escapeHtml(shown.ip_contract.contract_id)}"
          digest="${escapeHtml(shown.integrity.canonical_payload_sha256)}"
        ></openveriff-passport-badge>
        <div class="verify-summary">
          ${ver ? ver.findings.map((f) => `<div class="finding ${f.passed ? "ok" : "bad"}"><strong>${escapeHtml(f.rule)}:</strong> ${escapeHtml(f.detail)}</div>`).join("") : ""}
        </div>
      `;
      passportSlot.textContent = JSON.stringify(shown, null, 2);
      if (tamperBtn) {
        tamperBtn.disabled = false;
        tamperBtn.textContent = state.tamperedMode ? "Restore Authentic Passport" : "Run +1-Byte Tamper Test";
      }
      if (downloadBtn) downloadBtn.disabled = false;
      if (copyBtn) copyBtn.disabled = false;
    } else {
      badgeSlot.innerHTML = `<p class="muted">Run verification checks and click Seal Verification Passport to sign an ECDSA P-256 Zero-RTL Passport.</p>`;
      passportSlot.textContent = "";
      if (tamperBtn) tamperBtn.disabled = true;
      if (downloadBtn) downloadBtn.disabled = true;
      if (copyBtn) copyBtn.disabled = true;
    }
  }
}

function wireEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab));
  });

  const benchSelect = document.querySelector("#benchmark-select");
  const variantSelect = document.querySelector("#variant-select");
  if (benchSelect && variantSelect) {
    const reload = () => ctrl.loadBenchmark(benchSelect.value, variantSelect.value);
    benchSelect.addEventListener("change", reload);
    variantSelect.addEventListener("change", reload);
  }

  const editor = document.querySelector("#rtl-editor");
  const topInput = document.querySelector("#top-module-input");
  if (editor) {
    editor.addEventListener("input", () => ctrl.setCustomRtl(editor.value, topInput?.value));
  }
  if (topInput) {
    topInput.addEventListener("input", () => ctrl.setCustomRtl(editor?.value || "", topInput.value));
  }

  document.querySelector("#btn-lint")?.addEventListener("click", async () => {
    await ctrl.runLintAction();
    setTab("design");
  });

  document.querySelector("#btn-formal")?.addEventListener("click", async () => {
    setTab("formal");
    await ctrl.runFormalAction({ useRogueHarness: false });
  });

  document.querySelector("#btn-vacuity-trap")?.addEventListener("click", async () => {
    setTab("formal");
    await ctrl.runFormalAction({ useRogueHarness: true });
  });

  document.querySelector("#btn-equiv")?.addEventListener("click", async () => {
    setTab("formal");
    await ctrl.runEquivalenceAction();
  });

  document.querySelector("#btn-fetch-openip")?.addEventListener("click", () => ctrl.fetchPeerContract("openip"));
  document.querySelector("#btn-fetch-rogue")?.addEventListener("click", async () => {
    await ctrl.fetchPeerContract("roguesilicon");
    await ctrl.runFormalAction({ useRogueHarness: true });
    setTab("federation");
  });

  document.querySelector("#btn-test-egress")?.addEventListener("click", () => {
    const sampleInput = document.querySelector("#egress-test-input")?.value || "";
    ctrl.checkOutboundRequest(PEER_ORIGINS.openip, sampleInput);
  });

  document.querySelector("#btn-apply-fix")?.addEventListener("click", async () => {
    await ctrl.applyReviewedFix();
    if (variantSelect) variantSelect.value = "fixed";
  });

  document.querySelector("#btn-undo-fix")?.addEventListener("click", () => ctrl.undoRtlChange());

  document.querySelector("#btn-reprove")?.addEventListener("click", async () => {
    setTab("formal");
    await ctrl.runLintAction();
    const bench = getBenchmark(ctrl.activeBenchmarkId);
    if (bench?.mode === "equivalence") {
      await ctrl.runEquivalenceAction();
    } else {
      await ctrl.runFormalAction({ useRogueHarness: false });
    }
  });

  document.querySelector("#btn-quick-demo")?.addEventListener("click", async () => {
    if (benchSelect) benchSelect.value = "axi_stream_skid";
    if (variantSelect) variantSelect.value = "buggy";
    await ctrl.loadBenchmark("axi_stream_skid", "buggy");
    await ctrl.runLintAction();
    await ctrl.runFormalAction({ useRogueHarness: false });
    setTab("formal");
  });

  document.querySelector("#btn-seal")?.addEventListener("click", async () => {
    const reviewer = document.querySelector("#reviewer-input")?.value?.trim() || "Lead DV Engineer";
    const disclosureLevel = document.querySelector("#disclosure-select")?.value || "zero_rtl_customer";
    const check = ctrl.checkSealPreconditions({ reviewer, disclosureLevel });
    if (!check.ok) {
      alert(check.reason);
      return;
    }
    const confirmFn = globalThis.__OPENVERIFF_CONFIRM__;
    const confirmed = confirmFn
      ? await confirmFn({
          title: "Seal Verification Passport (ECDSA P-256)?",
          sentence: "Sign an immutable openveriff-passport/v1 artifact bound to exact source, contract, and solver hashes. Zero bytes of proprietary RTL leave the browser.",
          details: check.summary,
          exact: JSON.stringify({ action: "seal_verification_passport", reviewer, disclosureLevel }, null, 2),
          confirm: "Seal & Sign Passport",
          decline: "Do not seal",
        })
      : true;
    if (!confirmed) return;
    await ctrl.sealPassportAction({ reviewer, disclosureLevel });
    setTab("passport");
  });

  document.querySelector("#btn-tamper")?.addEventListener("click", () => ctrl.toggleTamperTest());

  document.querySelector("#btn-download-passport")?.addEventListener("click", () => {
    if (!ctrl.sealedPassport) return;
    const shown = ctrl.tamperedMode ? tamperPassportOneByte(ctrl.sealedPassport) : ctrl.sealedPassport;
    const blob = new Blob([JSON.stringify(shown, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${shown.passport_id}.openveriff-passport.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.querySelector("#btn-copy-passport")?.addEventListener("click", async () => {
    if (!ctrl.sealedPassport) return;
    const shown = ctrl.tamperedMode ? tamperPassportOneByte(ctrl.sealedPassport) : ctrl.sealedPassport;
    await navigator.clipboard?.writeText(JSON.stringify(shown, null, 2));
  });
}

wireEvents();
setTab("design");
ctrl.init();

const assistantScript = document.createElement("script");
assistantScript.type = "module";
assistantScript.src = "./site.js";
document.head.appendChild(assistantScript);
