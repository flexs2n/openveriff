import { getAllContracts } from "./contracts.js";
import { attachFireworksProvider } from "./fireworks-provider.js";

function renderCatalog(contracts) {
  const container = document.querySelector("#contract-grid");
  if (!container) {
    return;
  }
  container.innerHTML = "";
  for (const c of contracts) {
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <div class="card-head">
        <h3>${c.name}</h3>
        <span class="pill">v${c.version}</span>
      </div>
      <p class="mono muted">${c.id} · top: ${c.topModule}</p>
      <p class="digest mono">${c.contract_sha256}</p>
      <ul class="req-list">
        ${c.requirements.map((r) => `<li><strong>${r.id}:</strong> ${r.summary}</li>`).join("")}
      </ul>
      <details>
        <summary>Inspect Formal Harness & Errata</summary>
        <pre class="code">${c.formalHarness || "Combinational equivalence target (uses golden reference)."}</pre>
        <p class="errata">Errata: ${c.errata.map((e) => `${e.id} (${e.severity}) — ${e.summary}`).join("; ")}</p>
      </details>
    `;
    container.appendChild(card);
  }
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
    const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    if (status) {
      status.textContent = needsKey
        ? "Assistant ready. Enter your Otari / Fireworks.ai / provider key in AI model settings below."
        : "Assistant connected to OpenIP Foundry.";
    }
  } catch (err) {
    if (status) {
      status.textContent = "Assistant unavailable. Browse contracts directly above.";
    }
    console.error("OpenIP Foundry assistant boot failed", err);
  }
}

getAllContracts().then(renderCatalog);
bootAssistant();
