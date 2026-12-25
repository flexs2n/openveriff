import "@openveriff/verification-passport/badge";
import { getBenchmark, renderSchematicSvg, renderWaveformSvg, tamperPassportOneByte } from "./deps-bridge.js";
import { PEER_ORIGINS, StudioController } from "./studio-controller.js";
import { buildLineNumbersHtml, highlightVerilogHtml } from "./verilog-highlight.js";
import "./styles.css";

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function statusTag(status) {
  const s = status || "NOT RUN";
  const cls = s === "PASS" || s === "ACCEPTED" || s === "READY_FOR_INTEGRATOR" || s === "PINNED" || s === "ALLOWED" || s === "COVERED" || s === "KILLED"
    ? "tag pass"
    : s === "FAIL" || s.startsWith("FAIL ") || s === "VACUOUS_FAIL" || s === "REJECTED" || s === "ERROR" || s === "BLOCKED" || s === "QUARANTINED" || s === "UNREACHABLE" || s === "SURVIVED" || s.startsWith("BLOCKED")
      ? "tag fail"
      : "tag warn";
  return `<span class="${cls}">${escapeHtml(s)}</span>`;
}

function triggerDownload(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const ctrl = new StudioController({ onChange: render });
globalThis.__OPENVERIFF_STUDIO__ = ctrl;

let rightTab = "waveform";
let bottomTab = "rtm";
let ciArtifactTab = "pr";

function setRightTab(id) {
  rightTab = id;
  document.querySelectorAll(".rtab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.rtab === id);
  });
  document.querySelectorAll(".rpnl").forEach((p) => {
    p.hidden = p.dataset.rpnl !== id;
  });
}

function setBottomTab(id) {
  bottomTab = id;
  document.querySelectorAll(".btab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.btab === id);
  });
  document.querySelectorAll(".bpnl").forEach((p) => {
    p.hidden = p.dataset.bpnl !== id;
  });
}

function setCiArtifactTab(id) {
  ciArtifactTab = id;
  document.querySelectorAll(".ctab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ctab === id);
  });
  renderCiArtifacts(ctrl);
}

function renderCiArtifacts(state) {
  const preview = document.querySelector("#ci-artifact-preview");
  if (!preview) return;
  const artifacts = state.getCiArtifactsAction();
  if (ciArtifactTab === "yaml") preview.textContent = artifacts.configYaml;
  else if (ciArtifactTab === "gh") preview.textContent = artifacts.workflowYaml;
  else if (ciArtifactTab === "rtm") preview.textContent = artifacts.rtmCsv;
  else if (ciArtifactTab === "harness") preview.textContent = artifacts.harnessVerilog || "Click Auto-Harness to synthesize a formal property & cover wrapper.";
  else preview.textContent = artifacts.prSummaryMarkdown;
}

function updateCursorPosition(textarea) {
  const pos = textarea.selectionStart || 0;
  const before = textarea.value.slice(0, pos);
  const lines = before.split("\n");
  const ln = lines.length;
  const col = lines[lines.length - 1].length + 1;
  const el = document.querySelector("#sb-cursor");
  if (el) el.textContent = `Ln ${ln}, Col ${col}`;
}

function render(state) {
  const bench = getBenchmark(state.activeBenchmarkId);
  const faultLines = state.getFaultLineNumbers();

  const busyEl = document.querySelector("#sb-engine");
  if (busyEl) {
    busyEl.textContent = state.busy ? state.busyLabel : "@yowasp/yosys 0.50-wasm · IDLE";
    busyEl.classList.toggle("is-busy", state.busy);
  }

  const shaShort = state.sourceSha256 ? state.sourceSha256.slice(0, 19) : "sha256:...";
  const sbFile = document.querySelector("#sb-file");
  if (sbFile) sbFile.textContent = `${state.topModule}.v (${state.activeVariant})`;
  const sbSha = document.querySelector("#sb-sha");
  if (sbSha) sbSha.textContent = shaShort;
  const sbEgress = document.querySelector("#sb-egress");
  if (sbEgress) sbEgress.textContent = `RTL EGRESS: ${state.egressBytesRtl} B`;
  const topEgress = document.querySelector("#egress-pill");
  if (topEgress) topEgress.textContent = `EGRESS ${state.egressBytesRtl} B`;

  const editor = document.querySelector("#rtl-editor");
  const gutter = document.querySelector("#code-gutter");
  const highlightLayer = document.querySelector("#code-highlight");
  if (editor && document.activeElement !== editor) {
    editor.value = state.rtlSource;
  }
  if (gutter) gutter.innerHTML = buildLineNumbersHtml(state.rtlSource, faultLines);
  if (highlightLayer) highlightLayer.innerHTML = highlightVerilogHtml(state.rtlSource, faultLines);

  const topInput = document.querySelector("#top-module-input");
  if (topInput && document.activeElement !== topInput) {
    topInput.value = state.topModule;
  }

  const waveMeta = document.querySelector("#wave-meta");
  const waveformSlot = document.querySelector("#waveform-slot");
  if (waveMeta) {
    if (state.formalResult) {
      const f = state.formalResult;
      waveMeta.innerHTML = `
        <span>FORMAL ${statusTag(f.status)}</span>
        <span>VACUITY ${statusTag(f.vacuity?.status)}</span>
        <span class="mono muted">DEPTH ${f.bound} · CURSOR C${state.waveformCursor}${f.failingCycle >= 0 ? ` · FAIL C${f.failingCycle}` : ""} · ${f.durationMs}ms</span>
      `;
    } else if (state.equivResult) {
      const eq = state.equivResult;
      waveMeta.innerHTML = `
        <span>EQUIV ${statusTag(eq.status)}</span>
        <span class="mono muted">UNPROVEN $equiv: ${eq.unprovenCells} · ${eq.durationMs}ms</span>
      `;
    } else {
      waveMeta.innerHTML = `<span>FORMAL ${statusTag("NOT RUN")}</span><span class="mono muted">Press Ctrl+Enter or click Formal SAT to run solver</span>`;
    }
  }
  if (waveformSlot) {
    if (state.formalResult?.parsedVcd) {
      waveformSlot.innerHTML = renderWaveformSvg(state.formalResult.parsedVcd, {
        failingCycle: state.formalResult.failingCycle,
        cursorCycle: state.waveformCursor,
        radix: state.waveformRadix,
        zoom: state.waveformZoom,
        filter: state.waveformFilter,
      });
    } else if (state.formalResult?.status === "PASS") {
      waveformSlot.innerHTML = `<div class="empty-trace ok">PROVEN PASS across ${state.formalResult.bound} cycles · Vacuity witness confirmed (${escapeHtml(state.formalResult.vacuity?.detail || "")})</div>`;
    } else if (state.formalResult?.status === "VACUOUS_FAIL") {
      waveformSlot.innerHTML = `<div class="empty-trace err">VACUOUS_FAIL · ${escapeHtml(state.formalResult.vacuity?.detail || "Target state unreachable under harness assumptions.")}</div>`;
    } else if (state.equivResult) {
      waveformSlot.innerHTML = `<div class="empty-trace ${state.equivResult.status === "PASS" ? "ok" : "err"}">EQUIVALENCE ${escapeHtml(state.equivResult.status)} · Unproven $equiv cells: ${state.equivResult.unprovenCells}</div>`;
    } else {
      waveformSlot.innerHTML = `<div class="empty-trace">No counterexample VCD trace loaded. Run Formal SAT on buggy RTL to generate a cycle-accurate trace.</div>`;
    }
  }

  const zoomLabel = document.querySelector("#wave-zoom-label");
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.waveformZoom * 100)}%`;

  const lintBar = document.querySelector("#lint-summary");
  const schematicSlot = document.querySelector("#schematic-slot");
  const cellInspector = document.querySelector("#cell-inspector");
  if (lintBar) {
    if (state.lintResult) {
      lintBar.innerHTML = `${statusTag(state.lintResult.status)} <span class="mono muted">CELLS ${state.lintResult.stats.numCells} · WIRES ${state.lintResult.stats.numWires} · PORTS ${state.lintResult.stats.numPorts} · PROBLEMS ${state.lintResult.checkProblems} · ${state.lintResult.durationMs}ms</span>`;
    } else {
      lintBar.innerHTML = `${statusTag("NOT RUN")} <span class="mono muted">Click Lint (Ctrl+Shift+L) to synthesize RTLIL netlist</span>`;
    }
  }
  if (schematicSlot) {
    schematicSlot.innerHTML = state.lintResult?.netlistJson
      ? renderSchematicSvg(state.lintResult.netlistJson, state.topModule, { selectedKind: state.selectedCellId })
      : `<div class="empty-trace">Run Lint to generate synthesized cell netlist SVG.</div>`;
  }
  if (cellInspector) {
    cellInspector.textContent = state.selectedCellInfo || "Click any synthesized cell block in the schematic to inspect its Yosys cell types.";
  }

  const ciMetrics = document.querySelector("#ci-metrics-strip");
  const ciCoverBadge = document.querySelector("#ci-cover-badge");
  const ciCoverTable = document.querySelector("#ci-cover-table");
  const ciMutBadge = document.querySelector("#ci-mut-badge");
  const ciMutTable = document.querySelector("#ci-mut-table");
  const ciArtifacts = state.getCiArtifactsAction();

  if (ciMetrics) {
    const covPct = state.coverResult ? state.coverResult.coveragePercent : 0;
    const mutPct = state.mutationResult ? state.mutationResult.mutationScorePercent : 0;
    const covLabel = state.coverResult ? `${state.coverResult.coveredPoints}/${state.coverResult.totalPoints} (${covPct}%)` : "NOT RUN";
    const mutLabel = state.mutationResult ? `${state.mutationResult.killedMutants}/${state.mutationResult.totalMutants} (${mutPct}%)` : "NOT RUN";
    const harnessLabel = state.autoHarness ? `${state.autoHarness.protocol} (${state.autoHarness.portsCount}p)` : "spec/manual";

    ciMetrics.innerHTML = `
      <div class="ci-metric">
        <span class="ci-metric-label">PR CI GATE</span>
        <div class="ci-metric-val">${statusTag(ciArtifacts.gatePassed ? "PASS" : "BLOCKED")}</div>
      </div>
      <div class="ci-metric">
        <span class="ci-metric-label">AUTO-HARNESS</span>
        <div class="ci-metric-val mono">${escapeHtml(harnessLabel)}</div>
      </div>
      <div class="ci-metric">
        <span class="ci-metric-label">COVER CLOSURE</span>
        <div class="ci-metric-val mono">${escapeHtml(covLabel)}</div>
        <div class="ci-meter"><div class="ci-meter-fill ${covPct === 100 && state.coverResult ? "ok" : ""}" style="width:${covPct}%"></div></div>
      </div>
      <div class="ci-metric">
        <span class="ci-metric-label">MUTATION SCORE</span>
        <div class="ci-metric-val mono">${escapeHtml(mutLabel)}</div>
        <div class="ci-meter"><div class="ci-meter-fill ${mutPct === 100 && state.mutationResult ? "ok" : ""}" style="width:${mutPct}%"></div></div>
      </div>
    `;
  }

  if (ciCoverBadge && ciCoverTable) {
    if (state.coverResult && state.coverResult.points.length > 0) {
      ciCoverBadge.innerHTML = `${statusTag(state.coverResult.status)} <span class="mono muted">${state.coverResult.coveredPoints}/${state.coverResult.totalPoints} (${state.coverResult.coveragePercent}%) · ${state.coverResult.durationMs}ms</span>`;
      ciCoverTable.innerHTML = `
        <table class="rtm-table">
          <thead><tr><th>CVR ID</th><th>Signal</th><th>Witness Target</th><th>Status</th><th>Time</th></tr></thead>
          <tbody>
            ${state.coverResult.points.map((p) => `
              <tr>
                <td class="mono">${escapeHtml(p.id)}</td>
                <td class="mono">${escapeHtml(p.signal)}</td>
                <td class="muted">${escapeHtml(p.description)}</td>
                <td>${statusTag(p.status)}</td>
                <td class="mono muted">${p.durationMs}ms</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else {
      ciCoverBadge.innerHTML = statusTag("NOT RUN");
      ciCoverTable.innerHTML = `<div class="empty-trace">Click <strong>Cover Closure</strong> or <strong>Run Full PR Gate</strong> to prove reachability of all functional cover points via @yowasp/yosys.</div>`;
    }
  }

  if (ciMutBadge && ciMutTable) {
    if (state.mutationResult && state.mutationResult.results.length > 0) {
      ciMutBadge.innerHTML = `${statusTag(state.mutationResult.status)} <span class="mono muted">${state.mutationResult.killedMutants}/${state.mutationResult.totalMutants} killed (${state.mutationResult.mutationScorePercent}%) · ${state.mutationResult.durationMs}ms</span>`;
      ciMutTable.innerHTML = `
        <table class="rtm-table">
          <thead><tr><th>Mutant ID</th><th>Line</th><th>Injected Fault</th><th>Outcome</th><th>Solver</th><th>Time</th></tr></thead>
          <tbody>
            ${state.mutationResult.results.map((r) => `
              <tr>
                <td class="mono">${escapeHtml(r.id)}</td>
                <td class="mono muted">L${r.line}</td>
                <td class="muted">${escapeHtml(r.description)}</td>
                <td>${statusTag(r.outcome)}</td>
                <td class="mono muted">${escapeHtml(r.solverStatus)}</td>
                <td class="mono muted">${r.durationMs}ms</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else {
      ciMutBadge.innerHTML = statusTag("NOT RUN");
      ciMutTable.innerHTML = `<div class="empty-trace">Click <strong>Mutation Score</strong> to inject deterministic RTL faults and verify that formal properties catch every mutant.</div>`;
    }
  }

  renderCiArtifacts(state);

  const histCountEl = document.querySelector("#history-count");
  if (histCountEl) histCountEl.textContent = `(${state.historyRuns.length})`;
  const histSlot = document.querySelector("#history-table-slot");
  if (histSlot) {
    const items = state.listHistorySummaries();
    if (items.length === 0) {
      histSlot.innerHTML = `<div class="empty-trace">No saved runs yet. Every Lint, Formal SAT, Cover Closure, Mutation Score, or Sealed Passport is automatically persisted locally in IndexedDB and survives browser refreshes.</div>`;
    } else {
      histSlot.innerHTML = `
        <table class="rtm-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Module / Rev</th>
              <th>Event</th>
              <th>Formal</th>
              <th>Cover / Mut</th>
              <th>Passport</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((item) => {
              const activeCls = item.id === state.activeRunId ? " class=\"hist-active\"" : "";
              const timeStr = String(item.createdAt || "").replace("T", " ").slice(0, 19);
              const covStr = item.coverPercent !== null ? `${item.coverPercent}%` : "—";
              const mutStr = item.mutationPercent !== null ? `${item.mutationPercent}%` : "—";
              const formalLabel = item.formalStatus === "FAIL" && item.failingCycle >= 0 ? `FAIL @C${item.failingCycle}` : item.formalStatus;
              return `
                <tr${activeCls}>
                  <td class="mono muted">${escapeHtml(timeStr)}</td>
                  <td class="mono"><strong>${escapeHtml(item.topModule)}</strong> <span class="muted">(${escapeHtml(item.variant)})</span></td>
                  <td class="mono muted">${escapeHtml(item.eventType)}</td>
                  <td>${statusTag(formalLabel)}</td>
                  <td class="mono muted">${escapeHtml(covStr)} / ${escapeHtml(mutStr)}</td>
                  <td>${item.passportId ? statusTag(item.gateVerdict || "SEALED") : `<span class="mono muted">—</span>`}</td>
                  <td class="toolbar-group">
                    <button class="btn sm primary" data-hist-restore="${escapeHtml(item.id)}" type="button">Restore</button>
                    <button class="btn sm danger" data-hist-delete="${escapeHtml(item.id)}" type="button">Del</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      `;
    }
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

  const contractBox = document.querySelector("#active-contract-card");
  if (contractBox && state.activeContract) {
    const c = state.activeContract;
    contractBox.innerHTML = `
      <div class="kv-head">
        <span class="mono"><strong>${escapeHtml(c.id)}</strong> · ${escapeHtml(c.source)}</span>
        ${c.quarantined ? statusTag("QUARANTINED") : statusTag("PINNED")}
      </div>
      <div class="kv-grid mono">
        <span class="muted">ORIGIN</span><span>${escapeHtml(c.supplier_origin)} (${escapeHtml(c.transport || "local")})</span>
        <span class="muted">CONTRACT_SHA</span><span>${escapeHtml(c.contract_sha256 || "n/a")}</span>
        <span class="muted">HARNESS_SHA</span><span>${escapeHtml(c.harness_sha256 || "n/a")}</span>
      </div>
      ${c.threats?.length ? `<div class="alert-line">QUARANTINED THREATS: ${escapeHtml(c.threats.join(", "))}</div>` : ""}
      ${c.errata?.length ? `<div class="mono muted" style="margin-top:6px">ERRATA: ${escapeHtml(c.errata.map((e) => e.summary).join(" | "))}</div>` : ""}
    `;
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
        <div class="rule-rows">
          ${ver ? ver.findings.map((f) => `<div class="rule-row ${f.passed ? "ok" : "bad"}"><span class="mono">${escapeHtml(f.rule)}</span><span>${escapeHtml(f.detail)}</span></div>`).join("") : ""}
        </div>
      `;
      passportSlot.textContent = JSON.stringify(shown, null, 2);
      if (tamperBtn) {
        tamperBtn.disabled = false;
        tamperBtn.textContent = state.tamperedMode ? "Restore Authentic" : "+1-Byte Tamper";
      }
      if (downloadBtn) downloadBtn.disabled = false;
      if (copyBtn) copyBtn.disabled = false;
    } else {
      badgeSlot.innerHTML = `<div class="empty-trace">No passport sealed for current revision. Seal after running verification to produce ECDSA P-256 Zero-RTL evidence.</div>`;
      passportSlot.textContent = "";
      if (tamperBtn) tamperBtn.disabled = true;
      if (downloadBtn) downloadBtn.disabled = true;
      if (copyBtn) copyBtn.disabled = true;
    }
  }

  const reqTable = document.querySelector("#req-table-body");
  if (reqTable && bench) {
    const reqs = state.autoHarness?.requirements || bench.requirements;
    const isEquiv = bench.mode === "equivalence" && !state.autoHarness;
    const formalStatus = isEquiv
      ? (state.equivResult?.status || "NOT RUN")
      : (state.formalResult?.status || "NOT RUN");
    const vacStatus = state.formalResult?.vacuity?.status || (isEquiv ? "PASS" : "NOT RUN");
    const dur = state.formalResult?.durationMs ?? state.equivResult?.durationMs ?? null;
    const rows = reqs.map((r) => `
      <tr>
        <td class="mono">${escapeHtml(r.id)}</td>
        <td><strong>${escapeHtml(r.title)}</strong> — <span class="muted">${escapeHtml(r.plainText)}</span></td>
        <td class="mono">${isEquiv ? "equiv_simple/induct" : "sat -seq 8 -prove"}</td>
        <td>${statusTag(vacStatus)}</td>
        <td>${statusTag(formalStatus)}</td>
        <td class="mono muted">${dur !== null ? `${dur}ms` : "—"}</td>
      </tr>
    `);
    rows.push(`
      <tr>
        <td class="mono">REQ-QUAL-COVER</td>
        <td><strong>Functional Cover Closure</strong> — <span class="muted">Reachability witnesses across synthesized cover points</span></td>
        <td class="mono">yosys_cover_closure</td>
        <td>${statusTag(state.coverResult ? "PASS" : "NOT RUN")}</td>
        <td>${statusTag(state.coverResult?.status || "NOT RUN")}</td>
        <td class="mono muted">${state.coverResult ? `${state.coverResult.coveragePercent}% · ${state.coverResult.durationMs}ms` : "—"}</td>
      </tr>
      <tr>
        <td class="mono">REQ-QUAL-MUTATION</td>
        <td><strong>Formal Mutation Qualification</strong> — <span class="muted">Deterministic RTL fault injection kill score</span></td>
        <td class="mono">yosys_formal_mutation</td>
        <td>${statusTag(state.mutationResult ? "PASS" : "NOT RUN")}</td>
        <td>${statusTag(state.mutationResult?.status || "NOT RUN")}</td>
        <td class="mono muted">${state.mutationResult ? `${state.mutationResult.mutationScorePercent}% · ${state.mutationResult.durationMs}ms` : "—"}</td>
      </tr>
    `);
    reqTable.innerHTML = rows.join("");
  }

  const rawLogEl = document.querySelector("#raw-solver-log");
  if (rawLogEl) {
    rawLogEl.textContent = state.formalResult?.rawLog || state.equivResult?.rawLog || state.lintResult?.rawLog || "yosys> ready (run lint, auto-harness, formal SAT, cover closure, or mutation score)";
  }

  const egressLogEl = document.querySelector("#egress-log");
  if (egressLogEl) {
    const rows = [
      ...state.egressLog.map((item) => `<li><span class="mono muted">${item.at}</span> ${item.allowed ? statusTag("ALLOWED") : statusTag("BLOCKED")} <span class="mono">${escapeHtml(item.targetOrigin)}</span> ${escapeHtml(item.queryText)} <span class="mono">(${item.rtlEgressBytes}B RTL)</span></li>`),
      ...state.quarantineLog.map((q) => `<li><span class="mono muted">${q.at}</span> ${statusTag("QUARANTINED")} <span class="mono">${escapeHtml(q.origin)}</span> [${escapeHtml(q.threats.join(", "))}]</li>`),
    ];
    egressLogEl.innerHTML = rows.length
      ? rows.slice(0, 12).join("")
      : `<li class="mono muted">0 outbound peer requests · 0 bytes proprietary RTL egress.</li>`;
  }
}

function wireEvents() {
  document.querySelectorAll(".rtab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setRightTab(btn.dataset.rtab));
  });
  document.querySelectorAll(".btab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setBottomTab(btn.dataset.btab));
  });
  document.querySelectorAll(".ctab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setCiArtifactTab(btn.dataset.ctab));
  });

  const benchSelect = document.querySelector("#benchmark-select");
  const variantSelect = document.querySelector("#variant-select");
  if (benchSelect && variantSelect) {
    const reload = () => ctrl.loadBenchmark(benchSelect.value, variantSelect.value);
    benchSelect.addEventListener("change", reload);
    variantSelect.addEventListener("change", reload);
  }

  const editor = document.querySelector("#rtl-editor");
  const gutter = document.querySelector("#code-gutter");
  const highlightLayer = document.querySelector("#code-highlight");
  const topInput = document.querySelector("#top-module-input");

  if (editor) {
    editor.addEventListener("input", () => {
      ctrl.setCustomRtl(editor.value, topInput?.value);
      updateCursorPosition(editor);
    });
    editor.addEventListener("scroll", () => {
      if (gutter) gutter.scrollTop = editor.scrollTop;
      if (highlightLayer) {
        highlightLayer.scrollTop = editor.scrollTop;
        highlightLayer.scrollLeft = editor.scrollLeft;
      }
    });
    editor.addEventListener("keyup", () => updateCursorPosition(editor));
    editor.addEventListener("click", () => updateCursorPosition(editor));
    editor.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const start = editor.selectionStart;
        const end = editor.selectionEnd;
        editor.value = `${editor.value.slice(0, start)}  ${editor.value.slice(end)}`;
        editor.selectionStart = editor.selectionEnd = start + 2;
        ctrl.setCustomRtl(editor.value, topInput?.value);
      }
    });
  }
  if (topInput) {
    topInput.addEventListener("input", () => ctrl.setCustomRtl(editor?.value || "", topInput.value));
  }

  const waveformSlot = document.querySelector("#waveform-slot");
  if (waveformSlot) {
    waveformSlot.addEventListener("click", (e) => {
      const target = e.target.closest("[data-cycle]");
      if (target) {
        ctrl.setWaveformOption("cursor", Number.parseInt(target.dataset.cycle, 10));
      }
    });
  }

  const schematicSlot = document.querySelector("#schematic-slot");
  if (schematicSlot) {
    schematicSlot.addEventListener("click", (e) => {
      const cell = e.target.closest("[data-cell-id]");
      if (cell) {
        ctrl.selectSchematicCell(cell.dataset.cellId, cell.dataset.cellInfo);
      }
    });
  }

  document.querySelector("#wave-zoom-in")?.addEventListener("click", () => ctrl.setWaveformOption("zoom", ctrl.waveformZoom + 0.25));
  document.querySelector("#wave-zoom-out")?.addEventListener("click", () => ctrl.setWaveformOption("zoom", ctrl.waveformZoom - 0.25));
  document.querySelector("#wave-radix")?.addEventListener("change", (e) => ctrl.setWaveformOption("radix", e.target.value));
  document.querySelector("#wave-filter")?.addEventListener("input", (e) => ctrl.setWaveformOption("filter", e.target.value));
  document.querySelector("#wave-jump-fail")?.addEventListener("click", () => {
    if (ctrl.formalResult && ctrl.formalResult.failingCycle >= 0) {
      ctrl.setWaveformOption("cursor", ctrl.formalResult.failingCycle);
    }
  });

  const runPrimaryCheck = async () => {
    const bench = getBenchmark(ctrl.activeBenchmarkId);
    setRightTab("waveform");
    if (bench?.mode === "equivalence" && !ctrl.autoHarness) {
      await ctrl.runEquivalenceAction();
    } else {
      await ctrl.runFormalAction({ useRogueHarness: false });
    }
  };

  const runFullPrGate = async () => {
    setRightTab("ci");
    const bench = getBenchmark(ctrl.activeBenchmarkId);
    await ctrl.runLintAction();
    if (bench?.mode === "equivalence") {
      await ctrl.runEquivalenceAction();
      await ctrl.runMutationAction();
    } else {
      await ctrl.autoGenerateHarnessAction();
      await ctrl.runFormalAction({ useRogueHarness: false });
      await ctrl.runCoverClosureAction();
      if (ctrl.formalResult?.status === "PASS") {
        await ctrl.runMutationAction();
      }
    }
  };

  document.querySelector("#btn-lint")?.addEventListener("click", async () => {
    await ctrl.runLintAction();
    setRightTab("schematic");
  });
  document.querySelector("#btn-auto-harness")?.addEventListener("click", async () => {
    await ctrl.autoGenerateHarnessAction();
    setRightTab("ci");
    setCiArtifactTab("harness");
  });
  document.querySelector("#btn-formal")?.addEventListener("click", runPrimaryCheck);
  document.querySelector("#btn-cover")?.addEventListener("click", async () => {
    setRightTab("ci");
    await ctrl.runCoverClosureAction();
  });
  document.querySelector("#btn-mutation")?.addEventListener("click", async () => {
    setRightTab("ci");
    await ctrl.runMutationAction();
  });
  document.querySelector("#btn-equiv")?.addEventListener("click", async () => {
    setRightTab("waveform");
    await ctrl.runEquivalenceAction();
  });
  document.querySelector("#btn-vacuity-trap")?.addEventListener("click", async () => {
    setRightTab("waveform");
    await ctrl.runFormalAction({ useRogueHarness: true });
  });

  document.querySelector("#btn-ci-run-all")?.addEventListener("click", runFullPrGate);
  document.querySelector("#btn-ci-cover")?.addEventListener("click", () => ctrl.runCoverClosureAction());
  document.querySelector("#btn-ci-mut")?.addEventListener("click", () => ctrl.runMutationAction());
  document.querySelector("#btn-dl-config")?.addEventListener("click", () => {
    triggerDownload("openveriff.yml", ctrl.getCiArtifactsAction().configYaml, "text/yaml;charset=utf-8");
  });
  document.querySelector("#btn-dl-workflow")?.addEventListener("click", () => {
    triggerDownload("openveriff-ci.yml", ctrl.getCiArtifactsAction().workflowYaml, "text/yaml;charset=utf-8");
  });
  document.querySelector("#btn-dl-rtm")?.addEventListener("click", () => {
    triggerDownload(`${ctrl.topModule}-rtm-matrix.csv`, ctrl.getCiArtifactsAction().rtmCsv, "text/csv;charset=utf-8");
  });
  document.querySelector("#btn-copy-pr")?.addEventListener("click", async () => {
    await navigator.clipboard?.writeText(ctrl.getCiArtifactsAction().prSummaryMarkdown);
  });

  const importFileInput = document.querySelector("#import-passport-file");
  const openImportPicker = () => importFileInput?.click();
  document.querySelector("#btn-import-passport")?.addEventListener("click", openImportPicker);
  document.querySelector("#btn-import-passport-2")?.addEventListener("click", openImportPicker);
  importFileInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await ctrl.importPassportJsonAction(text);
    importFileInput.value = "";
    if (res.ok) {
      setRightTab("passport");
    }
  });
  document.querySelector("#btn-clear-history")?.addEventListener("click", () => ctrl.clearHistoryRuns());
  document.querySelector("#history-table-slot")?.addEventListener("click", async (e) => {
    const restoreBtn = e.target.closest("[data-hist-restore]");
    if (restoreBtn) {
      const res = await ctrl.restoreHistoryRun(restoreBtn.dataset.histRestore);
      if (res.ok) {
        if (benchSelect && ctrl.activeBenchmarkId) benchSelect.value = ctrl.activeBenchmarkId;
        if (variantSelect && (ctrl.activeVariant === "buggy" || ctrl.activeVariant === "fixed")) {
          variantSelect.value = ctrl.activeVariant;
        }
        if (res.eventType === "passport" || res.eventType === "passport_import") setRightTab("passport");
        else if (res.eventType === "cover" || res.eventType === "mutation") setRightTab("ci");
        else if (res.eventType === "lint") setRightTab("schematic");
        else setRightTab("waveform");
      }
      return;
    }
    const delBtn = e.target.closest("[data-hist-delete]");
    if (delBtn) {
      await ctrl.deleteHistoryRun(delBtn.dataset.histDelete);
    }
  });

  document.querySelector("#btn-fetch-openip")?.addEventListener("click", () => ctrl.fetchPeerContract("openip"));
  document.querySelector("#btn-fetch-rogue")?.addEventListener("click", async () => {
    await ctrl.fetchPeerContract("roguesilicon");
    await ctrl.runFormalAction({ useRogueHarness: true });
    setBottomTab("egress");
  });
  document.querySelector("#btn-test-egress")?.addEventListener("click", () => {
    const val = document.querySelector("#egress-test-input")?.value || "";
    ctrl.checkOutboundRequest(PEER_ORIGINS.openip, val);
    setBottomTab("egress");
  });

  document.querySelector("#btn-apply-fix")?.addEventListener("click", async () => {
    await ctrl.applyReviewedFix();
    if (variantSelect) variantSelect.value = "fixed";
  });
  document.querySelector("#btn-undo-fix")?.addEventListener("click", () => ctrl.undoRtlChange());
  document.querySelector("#btn-reprove")?.addEventListener("click", async () => {
    await ctrl.runLintAction();
    await runPrimaryCheck();
  });

  document.querySelector("#btn-seal")?.addEventListener("click", async () => {
    const reviewer = document.querySelector("#reviewer-input")?.value?.trim() || "Lead DV Engineer";
    const disclosureLevel = document.querySelector("#disclosure-select")?.value || "zero_rtl_customer";
    const check = ctrl.checkSealPreconditions({ reviewer, disclosureLevel });
    if (!check.ok) return;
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
    setRightTab("passport");
  });

  document.querySelector("#btn-tamper")?.addEventListener("click", () => ctrl.toggleTamperTest());
  document.querySelector("#btn-download-passport")?.addEventListener("click", () => {
    if (!ctrl.sealedPassport) return;
    const shown = ctrl.tamperedMode ? tamperPassportOneByte(ctrl.sealedPassport) : ctrl.sealedPassport;
    triggerDownload(`${shown.passport_id}.openveriff-passport.json`, JSON.stringify(shown, null, 2), "application/json");
  });
  document.querySelector("#btn-copy-passport")?.addEventListener("click", async () => {
    if (!ctrl.sealedPassport) return;
    const shown = ctrl.tamperedMode ? tamperPassportOneByte(ctrl.sealedPassport) : ctrl.sealedPassport;
    await navigator.clipboard?.writeText(JSON.stringify(shown, null, 2));
  });

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runPrimaryCheck();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      ctrl.runLintAction().then(() => setRightTab("schematic"));
    }
  });
}

wireEvents();
setRightTab("waveform");
setBottomTab("rtm");
ctrl.init();

const assistantScript = document.createElement("script");
assistantScript.type = "module";
assistantScript.src = "./site.js";
document.head.appendChild(assistantScript);
