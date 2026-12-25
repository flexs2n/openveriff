import { attachFireworksProvider } from "./fireworks-provider.js";
import { RELEASE_POLICY, gateState } from "./gate-engine.js";

function renderPolicy() {
  const list = document.querySelector("#policy-rules");
  if (!list) return;
  list.innerHTML = RELEASE_POLICY.rules
    .map((r) => `<li><strong>${r.id} (${r.title}):</strong> ${r.detail}</li>`)
    .join("");
}

function renderEvaluation(evaluation) {
  const box = document.querySelector("#eval-output");
  if (!box || !evaluation) return;
  const badgeClass = evaluation.accepted ? "pill ok" : "pill bad";
  box.innerHTML = `
    <div class="eval-head">
      <span class="${badgeClass}">${evaluation.verdict}</span>
      <span class="mono">${evaluation.top_module} · ${evaluation.passport_id}</span>
    </div>
    <ul class="rule-list">
      ${evaluation.findings.map((f) => `<li class="${f.passed ? "ok" : "bad"}"><strong>${f.rule}:</strong> ${f.detail}</li>`).join("")}
    </ul>
  `;
}

function renderReceipt(receipt) {
  const box = document.querySelector("#receipt-output");
  if (!box || !receipt) return;
  box.innerHTML = `<h3>Signed Integrator Acceptance Receipt</h3><pre class="code">${JSON.stringify(receipt, null, 2)}</pre>`;
}

function renderReceiptHistory() {
  const box = document.querySelector("#receipt-history");
  if (!box) return;
  const list = [...gateState.receipts].reverse();
  if (list.length === 0) {
    box.innerHTML = `<p class="muted" style="margin-top:12px">No accepted delivery receipts recorded yet (persisted locally in browser storage).</p>`;
    return;
  }
  box.innerHTML = `
    <h3 style="margin-top:16px">Past Accepted Deliveries (${list.length})</h3>
    <ul class="rule-list">
      ${list.map((r) => `<li class="ok"><strong>${r.receipt_id}</strong> · <span class="mono">${r.top_module}</span> · ${r.passport_id} · ${String(r.accepted_at || "").replace("T", " ").slice(0, 19)} · ${r.receiving_engineer}</li>`).join("")}
    </ul>
  `;
}

function wireWorkbench() {
  const input = document.querySelector("#passport-input");
  const pin = document.querySelector("#contract-pin");
  const verifyBtn = document.querySelector("#btn-verify");
  const acceptBtn = document.querySelector("#btn-accept");

  if (verifyBtn && input) {
    verifyBtn.addEventListener("click", async () => {
      const res = await gateState.checkPassport(input.value, pin?.value?.trim() || null);
      if (res.ok) {
        renderEvaluation(res.evaluation);
        if (acceptBtn) acceptBtn.disabled = !res.evaluation.accepted;
      } else {
        document.querySelector("#eval-output").textContent = res.reason;
      }
    });
  }

  if (acceptBtn) {
    acceptBtn.addEventListener("click", async () => {
      const check = gateState.checkAcceptance({});
      if (!check.ok) return;
      const confirmed = await openConfirmDialog({
        title: "Issue Signed Integrator Acceptance Receipt?",
        sentence: `Confirm acceptance of ${check.evaluation.top_module} (${check.evaluation.passport_id}) with 0 bytes of RTL received.`,
        details: {
          "Passport ID": check.evaluation.passport_id,
          "Top Module": check.evaluation.top_module,
          "Passport SHA-256": check.evaluation.passport_sha256,
          "Verdict": check.evaluation.verdict,
        },
        confirm: "Issue Acceptance Receipt",
        decline: "Do not accept",
      });
      if (!confirmed) return;
      const res = await gateState.recordAcceptance({});
      if (res.ok) {
        renderReceipt(res.receipt);
        renderReceiptHistory();
      }
    });
  }
}

function openConfirmDialog(content) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    const rows = Object.entries(content.details || {})
      .map(([k, v]) => `<dt>${k}</dt><dd class="mono">${v}</dd>`)
      .join("");
    dialog.innerHTML = `
      <h2>${content.title}</h2>
      <p>${content.sentence}</p>
      <dl>${rows}</dl>
      <div class="actions">
        <button id="dlg-ok" class="btn primary" type="button">${content.confirm}</button>
        <button id="dlg-no" class="btn secondary assistant-decline" type="button">${content.decline}</button>
      </div>
    `;
    document.body.appendChild(dialog);
    let settled = false;
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    dialog.querySelector("#dlg-ok").addEventListener("click", () => finish(true));
    dialog.querySelector("#dlg-no").addEventListener("click", () => finish(false));
    dialog.addEventListener("cancel", () => finish(false));
    dialog.showModal();
  });
}

async function bootAssistant() {
  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    const origMakeCtx = booted.engine._makeCtx.bind(booted.engine);
    booted.engine._makeCtx = (args) => {
      if (args?.composition && !args.composition._extendedDeadline) {
        args.composition._extendedDeadline = true;
        args.composition.deadline = Date.now() + 300000;
        if (args.composition.clock) args.composition.clock.resume();
      }
      return origMakeCtx(args);
    };
    attachFireworksProvider("#agent-app");
    const defaultConfirm = booted.engine.onActionConfirm;
    booted.engine.onActionConfirm = async (items) => {
      const pageOrigin = new URL(document.URL).origin;
      if (items.length === 1 && items[0].origin === pageOrigin && items[0].action === "record_delivery_acceptance") {
        const check = gateState.checkAcceptance(items[0].arguments);
        if (!check.ok) {
          throw new Error(check.reason);
        }
        return openConfirmDialog({
          title: "Issue Signed Integrator Acceptance Receipt?",
          sentence: "This irreversible action signs an acceptance receipt for the verified Zero-RTL Passport.",
          details: {
            "Passport ID": check.evaluation.passport_id,
            "Top Module": check.evaluation.top_module,
            "Engineer": check.engineer,
          },
          confirm: "Issue Acceptance Receipt",
          decline: "Do not accept",
        });
      }
      return defaultConfirm(items);
    };
    const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    if (status) {
      status.textContent = needsKey
        ? "Assistant ready. Enter your Otari / Fireworks.ai / provider key in AI model settings below."
        : "Assistant connected to SiliconGate Integrator Desk.";
    }
  } catch (err) {
    if (status) status.textContent = "Assistant unavailable. Use the zero-key passport verifier above.";
    console.error("SiliconGate assistant boot failed", err);
  }
}

renderPolicy();
renderReceiptHistory();
wireWorkbench();
bootAssistant();
