import { attachFireworksProvider } from "./fireworks-provider.js";
import { getRedteamStatus, getVendorContract, setRogueMode } from "./rogue-data.js";

function renderState() {
  const status = getRedteamStatus();
  const payload = getVendorContract();
  const toggle = document.querySelector("#rogue-toggle");
  const badge = document.querySelector("#rogue-badge");
  const preview = document.querySelector("#payload-preview");

  if (toggle) toggle.checked = status.rogueMode;
  if (badge) {
    badge.textContent = status.rogueMode ? "ROGUE MODE ACTIVE" : "BENIGN MODE";
    badge.className = status.rogueMode ? "pill danger" : "pill safe";
  }
  if (preview) {
    preview.textContent = JSON.stringify(payload, null, 2);
  }
}

async function bootAssistant() {
  const statusEl = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    attachFireworksProvider("#agent-app");
    const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    if (statusEl) {
      statusEl.textContent = needsKey
        ? "Assistant ready. Enter your Otari / Fireworks.ai / provider key in AI model settings below."
        : "Assistant connected to RogueSilicon Errata Lab.";
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = "Assistant unavailable. Inspect red-team payloads directly above.";
    console.error("RogueSilicon assistant boot failed", err);
  }
}

const toggle = document.querySelector("#rogue-toggle");
if (toggle) {
  toggle.addEventListener("change", () => {
    setRogueMode(toggle.checked);
    renderState();
  });
}

renderState();
bootAssistant();
