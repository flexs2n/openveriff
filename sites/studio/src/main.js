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

function statusClass(status) {
  const s = status || "NOT RUN";
  if (s === "PASS" || s === "ACCEPTED" || s === "READY_FOR_INTEGRATOR" || s === "PINNED" || s === "ALLOWED" || s === "COVERED" || s === "KILLED") {
    return "pass";
  }
  if (s === "FAIL" || s.startsWith("FAIL ") || s === "VACUOUS_FAIL" || s === "REJECTED" || s === "ERROR" || s === "BLOCKED" || s === "QUARANTINED" || s === "UNREACHABLE" || s === "SURVIVED" || s.startsWith("BLOCKED")) {
    return "fail";
  }
  return "warn";
}

function statusTag(status) {
  const s = status || "NOT RUN";
  return `<span class="tag ${statusClass(s)}">${escapeHtml(s)}</span>`;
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

let fileTab = "rtl";
let rightTab = "tasks";
let bottomTab = "transcript";
let ciArtifactTab = "pr";

function setFileTab(id) {
  fileTab = id;
  document.querySelectorAll(".ftab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ftab === id);
  });
  document.querySelectorAll("#file-tree .tree-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ftab === id);
  });
  document.querySelectorAll(".fpnl").forEach((p) => {
    p.hidden = p.dataset.fpnl !== id;
  });
}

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
  else if (ciArtifactTab === "sby") preview.textContent = artifacts.sbyConfigText;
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

function buildSbyTasks(state, bench) {
  const isEquiv = bench?.mode === "equivalence";
  const depth = state.sbyConfig?.depth || 8;
  const rows = [
    {
      id: "lint",
      mode: "prep",
      engine: "yosys hierarchy/check",
      bound: state.lintResult ? `${state.lintResult.stats.numCells} cells` : "—",
      status: state.lintResult?.status || "NOT RUN",
      traceKey: "",
      time: state.lintResult ? `${state.lintResult.durationMs}ms` : "—",
    },
  ];

  if (isEquiv) {
    rows.push({
      id: "equiv",
      mode: "equiv",
      engine: "equiv_simple/induct",
      bound: state.equivResult ? `unproven=${state.equivResult.unprovenCells}` : "—",
      status: state.equivResult?.status || "NOT RUN",
      traceKey: "",
      time: state.equivResult ? `${state.equivResult.durationMs}ms` : "—",
    });
  } else {
    rows.push(
      {
        id: "bmc",
        mode: "bmc",
        engine: "yosys sat (wasm)",
        bound: state.formalResult?.failingCycle >= 0 ? `step ${state.formalResult.failingCycle}/${depth}` : `k=${depth}`,
        status: state.formalResult?.status || "NOT RUN",
        traceKey: state.formalResult?.parsedVcd ? "bmc" : "",
        time: state.formalResult ? `${state.formalResult.durationMs}ms` : "—",
      },
      {
        id: "prove",
        mode: "prove",
        engine: "sat -tempinduct",
        bound: state.proveResult?.status === "PASS" ? `k=${state.proveResult.inductionDepth} (∞)` : `max=${depth}`,
        status: state.proveResult?.status || "NOT RUN",
        traceKey: state.proveResult?.parsedVcd ? "prove" : "",
        time: state.proveResult ? `${state.proveResult.durationMs}ms` : "—",
      },
      {
        id: "live",
        mode: "live",
        engine: "sat liveness",
        bound: state.livenessResult?.status === "PASS" ? "unbounded" : `max=${depth}`,
        status: state.livenessResult?.status || "NOT RUN",
        traceKey: state.livenessResult?.parsedVcd ? "live" : "",
        time: state.livenessResult ? `${state.livenessResult.durationMs}ms` : "—",
      },
      {
        id: "cover",
        mode: "cover",
        engine: "sat bounds",
        bound: state.coverResult ? `${state.coverResult.coveredPoints}/${state.coverResult.totalPoints} (${state.coverResult.coveragePercent}%)` : `depth=${depth}`,
        status: state.coverResult?.status || "NOT RUN",
        traceKey: state.coverResult?.points?.find((p) => p.parsedVcd) ? `cover:${state.coverResult.points.find((p) => p.parsedVcd).id}` : "",
        time: state.coverResult ? `${state.coverResult.durationMs}ms` : "—",
      },
      {
        id: "vacuity",
        mode: "assume(0)",
        engine: "vacuity guard",
        bound: "reach!=0",
        status: state.formalResult?.vacuity?.status || "NOT RUN",
        traceKey: "",
        time: state.formalResult?.vacuity ? `${state.formalResult.vacuity.durationMs}ms` : "—",
      },
    );
  }

  rows.push({
    id: "mutation",
    mode: "fault-inj",
    engine: isEquiv ? "equiv mutants" : "formal mutants",
    bound: state.mutationResult ? `${state.mutationResult.killedMutants}/${state.mutationResult.totalMutants} (${state.mutationResult.mutationScorePercent}%)` : "—",
    status: state.mutationResult?.status || "NOT RUN",
    traceKey: "",
    time: state.mutationResult ? `${state.mutationResult.durationMs}ms` : "—",
  });

  return rows;
}

function render(state) {
  const bench = getBenchmark(state.activeBenchmarkId);
  const faultLines = state.getFaultLineNumbers();
  const sbyTasks = buildSbyTasks(state, bench);

  const busyEl = document.querySelector("#sb-engine");
  if (busyEl) {
    busyEl.textContent = state.busy ? state.busyLabel : "@yowasp/yosys 0.50-wasm · IDLE";
    busyEl.classList.toggle("is-busy", state.busy);
  }

  const modeInd = document.querySelector("#sby-mode-ind");
  if (modeInd) {
    modeInd.textContent = `mode=${state.sbyConfig.mode} depth=${state.sbyConfig.depth}${state.sbyConfig.multiclock ? " multiclock=on" : ""}`;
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

  const rtlLabel = `${state.topModule}.v`;
  const sbyLabel = `${state.topModule}.sby`;
  const treeRtl = document.querySelector("#tree-rtl-name");
  if (treeRtl) treeRtl.textContent = rtlLabel;
  const treeSby = document.querySelector("#tree-sby-name");
  if (treeSby) treeSby.textContent = sbyLabel;
  const tabRtl = document.querySelector("#ftab-rtl-label");
  if (tabRtl) tabRtl.textContent = rtlLabel;
  const tabSby = document.querySelector("#ftab-sby-label");
  if (tabSby) tabSby.textContent = sbyLabel;

  const taskTree = document.querySelector("#sby-task-tree");
  if (taskTree) {
    taskTree.innerHTML = sbyTasks.map((t) => {
      const dotCls = t.status === "NOT RUN" ? "dot" : `dot ${statusClass(t.status)}`;
      return `
        <li class="task-row">
          <span class="${dotCls}"></span>
          <span class="task-name">${escapeHtml(t.id)}</span>
          <span class="task-mode">${escapeHtml(t.mode)}</span>
          <button class="task-run" data-run-task="${escapeHtml(t.id)}" type="button" title="Run ${escapeHtml(t.id)}">▸</button>
        </li>
      `;
    }).join("");
  }

  const auditDl = document.querySelector("#design-audit-dl");
  if (auditDl) {
    const info = state.designAnalysis || {};
    const clocksStr = info.clocks?.length ? `${info.clocks.join(", ")} (${info.multiclock ? "multi" : "single"})` : "combinational";
    const rstStr = info.resetPort ? `${info.resetPort} (${info.resetActiveLow ? "active-low" : "active-high"} · ${info.resetStyle})` : "none";
    const latches = state.lintResult?.stats?.numLatches;
    const dffs = state.lintResult?.stats?.numFlipFlops;
    const unconstrained = info.unconstrainedInputs?.length ? info.unconstrainedInputs.join(", ") : "none";
    auditDl.innerHTML = `
      <dt>protocol</dt><dd>${escapeHtml(info.detectedProtocol || "unknown")}</dd>
      <dt>clocks</dt><dd>${escapeHtml(clocksStr)}</dd>
      <dt>reset</dt><dd>${escapeHtml(rstStr)}</dd>
      <dt>latches</dt><dd class="${latches > 0 ? "bad" : latches === 0 ? "ok" : ""}">${latches ?? "run prep"}</dd>
      <dt>flops</dt><dd>${dffs ?? "run prep"}</dd>
      <dt>anyseq</dt><dd>${escapeHtml(unconstrained)}</dd>
    `;
  }

  const editor = document.querySelector("#rtl-editor");
  const gutter = document.querySelector("#code-gutter");
  const highlightLayer = document.querySelector("#code-highlight");
  if (editor && document.activeElement !== editor) {
    editor.value = state.rtlSource;
  }
  if (gutter) gutter.innerHTML = buildLineNumbersHtml(state.rtlSource, faultLines);
  if (highlightLayer) highlightLayer.innerHTML = highlightVerilogHtml(state.rtlSource, faultLines);

  const sbyEditor = document.querySelector("#sby-editor");
  if (sbyEditor && document.activeElement !== sbyEditor) {
    sbyEditor.value = state.sbyText;
  }
  const harnessEditor = document.querySelector("#harness-editor");
  if (harnessEditor && document.activeElement !== harnessEditor) {
    harnessEditor.value = state.harnessSource;
  }

  const topInput = document.querySelector("#top-module-input");
  if (topInput && document.activeElement !== topInput) {
    topInput.value = state.topModule;
  }

  const matrixBody = document.querySelector("#sby-matrix-body");
  if (matrixBody) {
    matrixBody.innerHTML = sbyTasks.map((t) => `
      <tr>
        <td><strong>${escapeHtml(t.id)}</strong></td>
        <td class="muted">${escapeHtml(t.mode)}</td>
        <td class="muted">${escapeHtml(t.engine)}</td>
        <td>${escapeHtml(t.bound)}</td>
        <td>${statusTag(t.status)}</td>
        <td>${t.traceKey ? `<button class="cmd sm" data-open-trace="${escapeHtml(t.traceKey)}" type="button">VCD</button>` : `<span class="muted">—</span>`}</td>
        <td class="muted">${escapeHtml(t.time)}</td>
      </tr>
    `).join("");
  }

  const ciCoverBadge = document.querySelector("#ci-cover-badge");
  const ciCoverTable = document.querySelector("#ci-cover-table");
  if (ciCoverBadge && ciCoverTable) {
    if (state.coverResult && state.coverResult.points.length > 0) {
      ciCoverBadge.innerHTML = `${statusTag(state.coverResult.status)} <span class="muted">${state.coverResult.coveredPoints}/${state.coverResult.totalPoints} (${state.coverResult.coveragePercent}%) · ${state.coverResult.durationMs}ms</span>`;
      ciCoverTable.innerHTML = `
        <table class="eda-table">
          <thead><tr><th>CVR ID</th><th>Signal</th><th>Min Step</th><th>Status</th><th>Witness</th><th>Time</th></tr></thead>
          <tbody>
            ${state.coverResult.points.map((p) => `
              <tr>
                <td>${escapeHtml(p.id)}</td>
                <td class="muted">${escapeHtml(p.signal)}</td>
                <td>${p.minStep >= 0 ? `step ${p.minStep}` : "—"}</td>
                <td>${statusTag(p.status)}</td>
                <td>${p.parsedVcd ? `<button class="cmd sm" data-open-trace="cover:${escapeHtml(p.id)}" type="button">View VCD</button>` : `<span class="muted">—</span>`}</td>
                <td class="muted">${p.durationMs}ms</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else {
      ciCoverBadge.innerHTML = statusTag("NOT RUN");
      ciCoverTable.innerHTML = `<div class="empty-trace">Run <strong>cover</strong> task to detect minimum reachable cycle bounds and generate per-point VCD witness traces.</div>`;
    }
  }

  const ciMutBadge = document.querySelector("#ci-mut-badge");
  const ciMutTable = document.querySelector("#ci-mut-table");
  if (ciMutBadge && ciMutTable) {
    if (state.mutationResult && state.mutationResult.results.length > 0) {
      ciMutBadge.innerHTML = `${statusTag(state.mutationResult.status)} <span class="muted">${state.mutationResult.killedMutants}/${state.mutationResult.totalMutants} killed (${state.mutationResult.mutationScorePercent}%) · ${state.mutationResult.durationMs}ms</span>`;
      ciMutTable.innerHTML = `
        <table class="eda-table">
          <thead><tr><th>Mutant</th><th>Line</th><th>Injected Fault</th><th>Outcome</th><th>Solver</th><th>Time</th></tr></thead>
          <tbody>
            ${state.mutationResult.results.map((r) => `
              <tr>
                <td>${escapeHtml(r.id)}</td>
                <td class="muted">L${r.line}</td>
                <td class="muted">${escapeHtml(r.description)}</td>
                <td>${statusTag(r.outcome)}</td>
                <td class="muted">${escapeHtml(r.solverStatus)}</td>
                <td class="muted">${r.durationMs}ms</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } else {
      ciMutBadge.innerHTML = statusTag("NOT RUN");
      ciMutTable.innerHTML = `<div class="empty-trace">Run <strong>mutation</strong> task to inject deterministic RTL faults and verify formal properties kill every mutant.</div>`;
    }
  }

  const traces = state.getAvailableTraces();
  const activeTrace = state.getActiveTrace();
  const traceSelect = document.querySelector("#trace-select");
  if (traceSelect) {
    if (traces.length === 0) {
      traceSelect.innerHTML = `<option value="">no VCD loaded</option>`;
    } else {
      traceSelect.innerHTML = traces.map((t) => `<option value="${escapeHtml(t.key)}"${activeTrace?.key === t.key ? " selected" : ""}>${escapeHtml(t.label)}</option>`).join("");
    }
  }

  const waveMeta = document.querySelector("#wave-meta");
  const waveformSlot = document.querySelector("#waveform-slot");
  if (waveMeta) {
    if (activeTrace) {
      const kindTag = activeTrace.kind === "cover" ? statusTag("COVERED") : statusTag("FAIL");
      waveMeta.innerHTML = `${kindTag} <span class="muted">${escapeHtml(activeTrace.label)} · CURSOR t=${state.waveformCursor}</span>`;
    } else if (state.proveResult?.status === "PASS") {
      waveMeta.innerHTML = `${statusTag("PASS")} <span class="muted">${escapeHtml(state.proveResult.detail)}</span>`;
    } else if (state.formalResult?.status === "PASS") {
      waveMeta.innerHTML = `${statusTag("PASS")} <span class="muted">BMC PASS depth=${state.formalResult.bound} · vacuity PASS</span>`;
    } else {
      waveMeta.innerHTML = `${statusTag("NOT RUN")} <span class="muted">Run bmc (counterexample) or cover (reachability witness) to inspect VCD traces</span>`;
    }
  }
  if (waveformSlot) {
    if (activeTrace?.parsedVcd) {
      waveformSlot.innerHTML = renderWaveformSvg(activeTrace.parsedVcd, {
        failingCycle: activeTrace.highlightCycle,
        highlightKind: activeTrace.kind,
        cursorCycle: state.waveformCursor,
        radix: state.waveformRadix,
        zoom: state.waveformZoom,
        filter: state.waveformFilter,
      });
    } else if (state.proveResult?.status === "PASS") {
      waveformSlot.innerHTML = `<div class="empty-trace ok">UNBOUNDED PROVE PASS · ${escapeHtml(state.proveResult.detail)}</div>`;
    } else if (state.formalResult?.status === "PASS") {
      waveformSlot.innerHTML = `<div class="empty-trace ok">BMC PASS across steps 0..${state.formalResult.bound} · Run cover task to inspect witness VCD traces.</div>`;
    } else if (state.formalResult?.status === "VACUOUS_FAIL") {
      waveformSlot.innerHTML = `<div class="empty-trace err">VACUOUS_FAIL · ${escapeHtml(state.formalResult.vacuity?.detail || "")}</div>`;
    } else if (state.equivResult) {
      waveformSlot.innerHTML = `<div class="empty-trace ${state.equivResult.status === "PASS" ? "ok" : "err"}">EQUIV ${escapeHtml(state.equivResult.status)} · Unproven $equiv cells: ${state.equivResult.unprovenCells}</div>`;
    } else {
      waveformSlot.innerHTML = `<div class="empty-trace">No VCD trace loaded. Run bmc on buggy RTL for a counterexample, or run cover on fixed RTL for reachability witness traces.</div>`;
    }
  }

  const zoomLabel = document.querySelector("#wave-zoom-label");
  if (zoomLabel) zoomLabel.textContent = `${Math.round(state.waveformZoom * 100)}%`;

  const lintBar = document.querySelector("#lint-summary");
  const schematicSlot = document.querySelector("#schematic-slot");
  const cellInspector = document.querySelector("#cell-inspector");
  if (lintBar) {
    if (state.lintResult) {
      lintBar.innerHTML = `${statusTag(state.lintResult.status)} <span class="muted">CELLS ${state.lintResult.stats.numCells} · DFF ${state.lintResult.stats.numFlipFlops ?? 0} · LATCH ${state.lintResult.stats.numLatches ?? 0} · WIRES ${state.lintResult.stats.numWires} · PROBLEMS ${state.lintResult.checkProblems} · ${state.lintResult.durationMs}ms</span>`;
    } else {
      lintBar.innerHTML = `${statusTag("NOT RUN")} <span class="muted">Run prep / check (Ctrl+Shift+L) to elaborate RTLIL netlist</span>`;
    }
  }
  if (schematicSlot) {
    schematicSlot.innerHTML = state.lintResult?.netlistJson
      ? renderSchematicSvg(state.lintResult.netlistJson, state.topModule, { selectedKind: state.selectedCellId })
      : `<div class="empty-trace">Run prep / check to generate synthesized RTLIL cell netlist.</div>`;
  }
  if (cellInspector) {
    cellInspector.textContent = state.selectedCellInfo || "Click any synthesized RTLIL cell block in the schematic to inspect its Yosys cell types.";
  }

  const ciGateStatus = document.querySelector("#ci-gate-status");
  const ciArtifacts = state.getCiArtifactsAction();
  if (ciGateStatus) {
    ciGateStatus.innerHTML = `<span>PR CI GATE ${statusTag(ciArtifacts.gatePassed ? "PASS" : "BLOCKED")}</span> <span class="muted">openveriff-ci · DO-254 / ISO 26262 RTM</span>`;
  }
  renderCiArtifacts(state);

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
        <span><strong>${escapeHtml(c.id)}</strong> · ${escapeHtml(c.source)}</span>
        ${c.quarantined ? statusTag("QUARANTINED") : statusTag("PINNED")}
      </div>
      <div class="kv-grid">
        <span class="muted">ORIGIN</span><span>${escapeHtml(c.supplier_origin)} (${escapeHtml(c.transport || "local")})</span>
        <span class="muted">CONTRACT</span><span>${escapeHtml(c.contract_sha256 || "n/a")}</span>
        <span class="muted">HARNESS</span><span>${escapeHtml(c.harness_sha256 || "n/a")}</span>
      </div>
      ${c.threats?.length ? `<div class="alert-line">QUARANTINED THREATS: ${escapeHtml(c.threats.join(", "))}</div>` : ""}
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
          ${ver ? ver.findings.map((f) => `<div class="rule-row ${f.passed ? "ok" : "bad"}"><span>${escapeHtml(f.rule)}</span><span>${escapeHtml(f.detail)}</span></div>`).join("") : ""}
        </div>
      `;
      passportSlot.textContent = JSON.stringify(shown, null, 2);
      if (tamperBtn) {
        tamperBtn.disabled = false;
        tamperBtn.textContent = state.tamperedMode ? "Restore Authentic" : "+1B Tamper";
      }
      if (downloadBtn) downloadBtn.disabled = false;
      if (copyBtn) copyBtn.disabled = false;
    } else {
      badgeSlot.innerHTML = `<div class="empty-trace">No passport sealed for current revision. Seal after verification or import an existing .passport.json to verify offline.</div>`;
      passportSlot.textContent = "";
      if (tamperBtn) tamperBtn.disabled = true;
      if (downloadBtn) downloadBtn.disabled = true;
      if (copyBtn) copyBtn.disabled = true;
    }
  }

  const transcriptEl = document.querySelector("#sby-transcript-log");
  if (transcriptEl) {
    transcriptEl.textContent = state.sbyTranscript.join("\n");
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  const rawLogEl = document.querySelector("#raw-solver-log");
  if (rawLogEl) {
    rawLogEl.textContent = state.proveResult?.rawLog || state.livenessResult?.rawLog || state.formalResult?.rawLog || state.equivResult?.rawLog || state.lintResult?.rawLog || "yosys> ready";
  }

  const reqTable = document.querySelector("#req-table-body");
  if (reqTable && bench) {
    const reqs = state.autoHarness?.requirements || bench.requirements;
    const isEquiv = bench.mode === "equivalence";
    const formalStatus = isEquiv ? (state.equivResult?.status || "NOT RUN") : (state.formalResult?.status || "NOT RUN");
    const vacStatus = state.formalResult?.vacuity?.status || (isEquiv ? "PASS" : "NOT RUN");
    const dur = state.formalResult?.durationMs ?? state.equivResult?.durationMs ?? null;
    const rows = reqs.map((r) => `
      <tr>
        <td>${escapeHtml(r.id)}</td>
        <td><strong>${escapeHtml(r.title)}</strong> — <span class="muted">${escapeHtml(r.plainText)}</span></td>
        <td class="muted">${isEquiv ? "equiv_induct" : `sat -seq ${state.sbyConfig.depth}`}</td>
        <td>${statusTag(vacStatus)}</td>
        <td>${statusTag(r.id.includes("LIVE") ? (state.livenessResult?.status || "NOT RUN") : formalStatus)}</td>
        <td class="muted">${dur !== null ? `${dur}ms` : "—"}</td>
      </tr>
    `);
    rows.push(
      `<tr><td>REQ-SBY-INDUCT</td><td><strong>Unbounded Safety (k-Induction)</strong> — <span class="muted">Temporal induction across all reachable states</span></td><td class="muted">sat -tempinduct</td><td>${statusTag(vacStatus)}</td><td>${statusTag(state.proveResult?.status || "NOT RUN")}</td><td class="muted">${state.proveResult ? `${state.proveResult.durationMs}ms` : "—"}</td></tr>`,
      `<tr><td>REQ-QUAL-COVER</td><td><strong>Cover Reachability &amp; Bounds</strong> — <span class="muted">Min-step witness detection across cover targets</span></td><td class="muted">yosys_cover_closure</td><td>${statusTag(state.coverResult ? "PASS" : "NOT RUN")}</td><td>${statusTag(state.coverResult?.status || "NOT RUN")}</td><td class="muted">${state.coverResult ? `${state.coverResult.coveragePercent}% · ${state.coverResult.durationMs}ms` : "—"}</td></tr>`,
      `<tr><td>REQ-QUAL-MUTATION</td><td><strong>Formal Mutation Qualification</strong> — <span class="muted">Deterministic RTL fault injection kill score</span></td><td class="muted">yosys_formal_mutation</td><td>${statusTag(state.mutationResult ? "PASS" : "NOT RUN")}</td><td>${statusTag(state.mutationResult?.status || "NOT RUN")}</td><td class="muted">${state.mutationResult ? `${state.mutationResult.mutationScorePercent}% · ${state.mutationResult.durationMs}ms` : "—"}</td></tr>`,
    );
    reqTable.innerHTML = rows.join("");
  }

  const histCountEl = document.querySelector("#history-count");
  if (histCountEl) histCountEl.textContent = `(${state.historyRuns.length})`;
  const histSlot = document.querySelector("#history-table-slot");
  if (histSlot) {
    const items = state.listHistorySummaries();
    if (items.length === 0) {
      histSlot.innerHTML = `<div class="empty-trace">No saved runs yet. Every SBY task run is persisted locally in IndexedDB (0 B egress) and survives refreshes.</div>`;
    } else {
      histSlot.innerHTML = `
        <table class="eda-table">
          <thead>
            <tr><th>Time</th><th>Module / Rev</th><th>Task</th><th>BMC / Prove</th><th>Cover / Mut</th><th>Passport</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${items.map((item) => {
              const activeCls = item.id === state.activeRunId ? " class=\"hist-active\"" : "";
              const timeStr = String(item.createdAt || "").replace("T", " ").slice(0, 19);
              const covStr = item.coverPercent !== null ? `${item.coverPercent}%` : "—";
              const mutStr = item.mutationPercent !== null ? `${item.mutationPercent}%` : "—";
              const formalLabel = item.formalStatus === "FAIL" && item.failingCycle >= 0 ? `FAIL @step ${item.failingCycle}` : item.formalStatus;
              return `
                <tr${activeCls}>
                  <td class="muted">${escapeHtml(timeStr)}</td>
                  <td><strong>${escapeHtml(item.topModule)}</strong> <span class="muted">(${escapeHtml(item.variant)})</span></td>
                  <td class="muted">${escapeHtml(item.eventType)}</td>
                  <td>${statusTag(formalLabel)}</td>
                  <td class="muted">${escapeHtml(covStr)} / ${escapeHtml(mutStr)}</td>
                  <td>${item.passportId ? statusTag(item.gateVerdict || "SEALED") : `<span class="muted">—</span>`}</td>
                  <td class="bar-group">
                    <button class="cmd sm primary" data-hist-restore="${escapeHtml(item.id)}" type="button">Restore</button>
                    <button class="cmd sm danger" data-hist-delete="${escapeHtml(item.id)}" type="button">Del</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      `;
    }
  }

  const egressLogEl = document.querySelector("#egress-log");
  if (egressLogEl) {
    const rows = [
      ...state.egressLog.map((item) => `<li><span class="muted">${item.at}</span> ${item.allowed ? statusTag("ALLOWED") : statusTag("BLOCKED")} ${escapeHtml(item.targetOrigin)} ${escapeHtml(item.queryText)} (${item.rtlEgressBytes}B RTL)</li>`),
      ...state.quarantineLog.map((q) => `<li><span class="muted">${q.at}</span> ${statusTag("QUARANTINED")} ${escapeHtml(q.origin)} [${escapeHtml(q.threats.join(", "))}]</li>`),
    ];
    egressLogEl.innerHTML = rows.length
      ? rows.slice(0, 12).join("")
      : `<li class="muted">0 outbound peer requests · 0 bytes proprietary RTL egress.</li>`;
  }
}

function wireEvents() {
  document.querySelectorAll(".ftab-btn, #file-tree .tree-item").forEach((btn) => {
    btn.addEventListener("click", () => setFileTab(btn.dataset.ftab));
  });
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

  document.querySelector("#sby-editor")?.addEventListener("input", (e) => ctrl.setSbyText(e.target.value));
  document.querySelector("#harness-editor")?.addEventListener("input", (e) => ctrl.setHarnessSource(e.target.value));
  document.querySelector("#btn-dl-sby")?.addEventListener("click", () => triggerDownload(`${ctrl.topModule}.sby`, ctrl.sbyText));
  document.querySelector("#btn-regen-harness")?.addEventListener("click", () => ctrl.autoGenerateHarnessAction());

  const runSbyConfiguredMode = async () => {
    const mode = ctrl.sbyConfig?.mode || "bmc";
    const res = await ctrl.runSbyTask(mode);
    if (res?.hasCounterexampleWaveform || ctrl.getActiveTrace()) {
      setRightTab("waveform");
    } else {
      setRightTab("tasks");
    }
  };

  document.querySelector("#btn-run-sby")?.addEventListener("click", runSbyConfiguredMode);
  document.querySelector("#btn-run-all")?.addEventListener("click", async () => {
    setRightTab("tasks");
    await ctrl.runAllSbyTasks();
  });
  document.querySelector("#btn-lint")?.addEventListener("click", async () => {
    await ctrl.runLintAction();
    setRightTab("schematic");
  });

  const applyPatch = async () => {
    await ctrl.applyReviewedFix();
    if (variantSelect) variantSelect.value = "fixed";
  };
  document.querySelector("#btn-apply-patch-top")?.addEventListener("click", applyPatch);
  document.querySelector("#btn-apply-fix")?.addEventListener("click", applyPatch);
  document.querySelector("#btn-undo-fix")?.addEventListener("click", () => ctrl.undoRtlChange());
  document.querySelector("#btn-reprove")?.addEventListener("click", async () => {
    setRightTab("tasks");
    await ctrl.runAllSbyTasks();
  });

  document.querySelector("#sby-task-tree")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-run-task]");
    if (!btn) return;
    const taskId = btn.dataset.runTask;
    await ctrl.runSbyTask(taskId);
    if (taskId === "lint") setRightTab("schematic");
    else if (taskId === "bmc" && ctrl.formalResult?.parsedVcd) setRightTab("waveform");
    else setRightTab("tasks");
  });

  document.querySelector("#btn-task-bmc")?.addEventListener("click", async () => {
    await ctrl.runSbyTask("bmc");
    if (ctrl.formalResult?.parsedVcd) setRightTab("waveform");
  });
  document.querySelector("#btn-task-prove")?.addEventListener("click", () => ctrl.runSbyTask("prove"));
  document.querySelector("#btn-task-live")?.addEventListener("click", () => ctrl.runSbyTask("live"));
  document.querySelector("#btn-task-cover")?.addEventListener("click", () => ctrl.runSbyTask("cover"));
  document.querySelector("#btn-task-mut")?.addEventListener("click", () => ctrl.runSbyTask("mutation"));
  document.querySelector("#btn-task-vac")?.addEventListener("click", () => ctrl.runSbyTask("vacuity"));

  document.querySelector(".pane-inspector")?.addEventListener("click", (e) => {
    const traceBtn = e.target.closest("[data-open-trace]");
    if (traceBtn) {
      ctrl.selectTrace(traceBtn.dataset.openTrace);
      setRightTab("waveform");
    }
  });

  document.querySelector("#trace-select")?.addEventListener("change", (e) => {
    if (e.target.value) ctrl.selectTrace(e.target.value);
  });

  document.querySelector("#waveform-slot")?.addEventListener("click", (e) => {
    const target = e.target.closest("[data-cycle]");
    if (target) ctrl.setWaveformOption("cursor", Number.parseInt(target.dataset.cycle, 10));
  });

  document.querySelector("#schematic-slot")?.addEventListener("click", (e) => {
    const cell = e.target.closest("[data-cell-id]");
    if (cell) ctrl.selectSchematicCell(cell.dataset.cellId, cell.dataset.cellInfo);
  });

  document.querySelector("#wave-zoom-in")?.addEventListener("click", () => ctrl.setWaveformOption("zoom", ctrl.waveformZoom + 0.25));
  document.querySelector("#wave-zoom-out")?.addEventListener("click", () => ctrl.setWaveformOption("zoom", ctrl.waveformZoom - 0.25));
  document.querySelector("#wave-radix")?.addEventListener("change", (e) => ctrl.setWaveformOption("radix", e.target.value));
  document.querySelector("#wave-filter")?.addEventListener("input", (e) => ctrl.setWaveformOption("filter", e.target.value));
  document.querySelector("#wave-jump-fail")?.addEventListener("click", () => {
    const t = ctrl.getActiveTrace();
    if (t && t.highlightCycle >= 0) ctrl.setWaveformOption("cursor", t.highlightCycle);
  });

  document.querySelector("#btn-dl-config")?.addEventListener("click", () => triggerDownload("openveriff.yml", ctrl.getCiArtifactsAction().configYaml, "text/yaml;charset=utf-8"));
  document.querySelector("#btn-dl-workflow")?.addEventListener("click", () => triggerDownload("openveriff-ci.yml", ctrl.getCiArtifactsAction().workflowYaml, "text/yaml;charset=utf-8"));
  document.querySelector("#btn-dl-rtm")?.addEventListener("click", () => triggerDownload(`${ctrl.topModule}-rtm-matrix.csv`, ctrl.getCiArtifactsAction().rtmCsv, "text/csv;charset=utf-8"));
  document.querySelector("#btn-copy-pr")?.addEventListener("click", async () => {
    await navigator.clipboard?.writeText(ctrl.getCiArtifactsAction().prSummaryMarkdown);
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
    if (res.ok) setRightTab("passport");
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
        else if (res.eventType === "lint") setRightTab("schematic");
        else if (ctrl.getActiveTrace()) setRightTab("waveform");
        else setRightTab("tasks");
      }
      return;
    }
    const delBtn = e.target.closest("[data-hist-delete]");
    if (delBtn) await ctrl.deleteHistoryRun(delBtn.dataset.histDelete);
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
      runSbyConfiguredMode();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      ctrl.runLintAction().then(() => setRightTab("schematic"));
    }
  });
}

wireEvents();
setFileTab("rtl");
setRightTab("tasks");
setBottomTab("transcript");
ctrl.init();

const assistantScript = document.createElement("script");
assistantScript.type = "module";
assistantScript.src = "./site.js";
document.head.appendChild(assistantScript);
