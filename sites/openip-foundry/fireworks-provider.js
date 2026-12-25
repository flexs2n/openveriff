const FIREWORKS_CONFIG = {
  name: "Fireworks AI",
  keyUrl: "https://app.fireworks.ai/settings/users/api-keys",
  router: "https://api.fireworks.ai/inference/v1",
  defaultModel: "accounts/fireworks/models/deepseek-v3",
  models: [
    "accounts/fireworks/models/deepseek-v3",
    "accounts/fireworks/models/kimi-k2-instruct-0905",
    "accounts/fireworks/models/qwen3-235b-a22b",
    "accounts/fireworks/models/llama-v3p3-70b-instruct",
  ],
  keyPrefix: "fw_",
  otherPrefixes: ["otk_", "sk-or-", "AIza", "AQ.", "gsk_", "sk-proj-", "sk-svcacct-", "sk-ant-"],
};

function populateModelOptions(datalistEl) {
  if (!datalistEl) return;
  const existing = new Set(Array.from(datalistEl.options).map((o) => o.value));
  for (const model of FIREWORKS_CONFIG.models) {
    if (!existing.has(model)) {
      const opt = document.createElement("option");
      opt.value = model;
      datalistEl.appendChild(opt);
    }
  }
}

export function attachFireworksProvider(rootSelector = "#agent-app") {
  const root = document.querySelector(rootSelector);
  if (!root) return false;

  const providersBox = root.querySelector(".ns-key-providers");
  const keyEl = root.querySelector("#ns-key");
  const routerEl = root.querySelector("#ns-router");
  const modelEl = root.querySelector("#ns-model");
  const profileNameEl = root.querySelector("#ns-profile-name");
  const modelOptionsEl = root.querySelector("#ns-model-options");
  const hintEl = root.querySelector("#ns-profile-hint");
  const advancedEl = root.querySelector(".ns-settings-advanced");

  if (!keyEl || !routerEl || !modelEl) return false;

  let manageEl = root.querySelector(".ns-fireworks-key");
  if (!manageEl) {
    const anchor = root.querySelector(".ns-otari-key") || root.querySelector(".ns-openrouter-key") || keyEl.closest("label");
    if (anchor) {
      manageEl = document.createElement("div");
      manageEl.className = "ns-fireworks-key";
      manageEl.hidden = true;
      manageEl.innerHTML = `<a href="${FIREWORKS_CONFIG.keyUrl}" target="_blank" rel="noopener noreferrer">Manage this key on Fireworks AI <span aria-hidden="true">↗</span></a><div class="ns-hint">Manage serverless inference usage, limits, or revoke your fw_ key.</div>`;
      anchor.insertAdjacentElement("afterend", manageEl);
    }
  }

  const refreshManageLink = () => {
    if (manageEl) {
      manageEl.hidden = !keyEl.value.trim().startsWith(FIREWORKS_CONFIG.keyPrefix);
    }
  };

  const applyFireworksDefaults = (message) => {
    routerEl.value = FIREWORKS_CONFIG.router;
    if (!modelEl.value.trim() || !modelEl.value.trim().startsWith("accounts/fireworks/")) {
      modelEl.value = FIREWORKS_CONFIG.defaultModel;
    }
    if (profileNameEl) {
      profileNameEl.value = FIREWORKS_CONFIG.name;
    }
    populateModelOptions(modelOptionsEl);
    routerEl.dispatchEvent(new Event("input", { bubbles: true }));
    if (hintEl && message) {
      hintEl.textContent = message;
      hintEl.className = "ns-hint";
    }
    refreshManageLink();
  };

  if (providersBox && !providersBox.querySelector('[data-ns-provider="Fireworks AI"]')) {
    const link = document.createElement("a");
    link.href = FIREWORKS_CONFIG.keyUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.dataset.nsProvider = FIREWORKS_CONFIG.name;
    link.dataset.router = FIREWORKS_CONFIG.router;
    link.dataset.model = FIREWORKS_CONFIG.defaultModel;
    link.innerHTML = `${FIREWORKS_CONFIG.name} <span aria-hidden="true">↗</span><small>Fast open models</small>`;
    link.addEventListener("click", () => {
      const currentKey = keyEl.value.trim();
      if (FIREWORKS_CONFIG.otherPrefixes.some((p) => currentKey.startsWith(p))) {
        keyEl.value = "";
      }
      if (advancedEl) advancedEl.open = true;
      applyFireworksDefaults("Fireworks AI selected. Create an fw_ key at app.fireworks.ai, paste it here, and select Save and start.");
    });
    providersBox.appendChild(link);
  }

  keyEl.addEventListener("input", () => {
    const key = keyEl.value.trim();
    refreshManageLink();
    if (key.startsWith(FIREWORKS_CONFIG.keyPrefix)) {
      applyFireworksDefaults("Fireworks AI key detected (api.fireworks.ai/inference/v1). Recommended model pre-filled — select Save and start.");
    }
  });

  if (keyEl.value.trim().startsWith(FIREWORKS_CONFIG.keyPrefix)) {
    populateModelOptions(modelOptionsEl);
    refreshManageLink();
  }

  return true;
}
