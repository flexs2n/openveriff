import { attachFireworksProvider } from "./fireworks-provider.js";

function openStudioConfirmDialog(content) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "ov-confirm-title");
    const rows = Object.entries(content.details || {})
      .map(([k, v]) => `<dt>${k}</dt><dd class="mono">${v}</dd>`)
      .join("");
    dialog.innerHTML = `
      <h2 id="ov-confirm-title">${content.title}</h2>
      <p>${content.sentence}</p>
      <dl>${rows}</dl>
      <details>
        <summary>Technical details</summary>
        <pre>${content.exact || ""}</pre>
      </details>
      <div class="dialog-actions">
        <button id="ov-dlg-confirm" class="btn primary" type="button">${content.confirm}</button>
        <button id="ov-dlg-decline" class="btn secondary assistant-decline" type="button">${content.decline}</button>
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
    dialog.querySelector("#ov-dlg-confirm").addEventListener("click", () => finish(true));
    dialog.querySelector("#ov-dlg-decline").addEventListener("click", () => finish(false));
    dialog.addEventListener("cancel", () => finish(false));
    dialog.showModal();
  });
}

globalThis.__OPENVERIFF_CONFIRM__ = openStudioConfirmDialog;

async function bootStudioAssistant() {
  const statusEl = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    const TURN_TIMEOUT_MS = 300000;
    const origMakeCtx = booted.engine._makeCtx.bind(booted.engine);
    booted.engine._makeCtx = (args) => {
      if (args?.composition && !args.composition._extendedDeadline) {
        args.composition._extendedDeadline = true;
        args.composition.deadline = Date.now() + TURN_TIMEOUT_MS;
        if (args.composition.clock) {
          args.composition.clock.resume();
        }
      }
      return origMakeCtx(args);
    };
    attachFireworksProvider("#agent-app");
    const defaultConfirm = booted.engine.onActionConfirm;
    booted.engine.onActionConfirm = async (items) => {
      const pageOrigin = new URL(document.URL).origin;
      if (items.length === 1 && items[0].origin === pageOrigin && items[0].action === "seal_verification_passport") {
        const ctrl = globalThis.__OPENVERIFF_STUDIO__;
        const check = ctrl ? ctrl.checkSealPreconditions(items[0].arguments || {}) : { ok: true, summary: {} };
        if (!check.ok) {
          throw new Error(check.reason);
        }
        return openStudioConfirmDialog({
          title: "Seal Verification Passport (ECDSA P-256)?",
          sentence: "Sign an immutable openveriff-passport/v1 artifact bound to exact source, contract, and solver hashes. Zero bytes of proprietary RTL leave the browser.",
          details: check.summary,
          exact: `${items[0].action} on ${items[0].origin} (${items[0].effect})\n${JSON.stringify(items[0].arguments, null, 2)}`,
          confirm: "Seal & Sign Passport",
          decline: "Do not seal",
        });
      }
      return defaultConfirm(items);
    };
    const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    if (statusEl) {
      statusEl.textContent = needsKey
        ? "Zero-key WASM workbench active above. Add your Otari / Fireworks.ai / OpenRouter / provider key below to chat with the 3-agent Neuro SAN network."
        : "Connected to OpenVeriff 3-agent Neuro SAN network.";
    }
    const firstMsg = document.querySelector("#ns-msgs .ns-msg.bot");
    if (firstMsg && !needsKey) {
      firstMsg.textContent = "I am the OpenVeriff Design Assurance Lead. I can run local @yowasp/yosys formal proofs, inspect counterexamples, fetch IP contracts from OpenIP Foundry, test RogueSilicon defenses, and seal Zero-RTL Passports for SiliconGate.";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "Assistant could not connect. Use the zero-key WebAssembly formal workbench directly above.";
    }
    console.error("OpenVeriff Studio assistant boot failed", err);
  }
}

bootStudioAssistant();
