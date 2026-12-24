import { evaluatePassport, signAcceptanceReceipt } from "../gate-engine.js";

export class DeliveryWindow {
  static CALLERS = [
    "http://127.0.0.1:4173",
  ];

  static definition() {
    return {
      name: "submit_delivery_passport",
      description: "Submit a Zero-RTL OpenVeriff Verification Passport to SiliconGate Integrator Desk. Opens in SiliconGate's own window so the receiving engineer inspects the cryptographic checks and confirms issuance of a signed acceptance receipt. Never include proprietary RTL.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: DeliveryWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["passportJson"],
        properties: {
          passportJson: { type: "string", description: "Zero-RTL openveriff-passport/v1 JSON string." },
          expectedContractSha256: { type: "string", description: "Optional expected supplier contract SHA-256." },
        },
      },
      execute: DeliveryWindow.open,
    };
  }

  static async open(args, context) {
    const evaluation = await evaluatePassport(args.passportJson, args.expectedContractSha256 || null);
    if (!evaluation.accepted) {
      return {
        ok: false,
        verdict: "REJECTED",
        reason: `SiliconGate rejected passport: ${evaluation.reasons.join("; ")}`,
        findings: evaluation.findings,
      };
    }
    if (typeof document === "undefined") {
      const receipt = await signAcceptanceReceipt(evaluation, "SiliconGate Headless Officer");
      return { ok: true, receipt };
    }
    return new Promise((resolve) => DeliveryWindow.renderWindow(evaluation, context, resolve));
  }

  static renderWindow(evaluation, context, resolve) {
    document.title = "SiliconGate Integrator — Confirm IP Delivery Acceptance";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.appendChild(sheet);

    const caller = context?.callerOrigin || "partner workspace";
    const wrap = document.createElement("main");
    wrap.className = "wrap";
    wrap.innerHTML = `
      <header>
        <p class="eyebrow">SiliconGate Integrator Desk · Origin-Isolated Acceptance Window</p>
        <h1>Confirm Zero-RTL IP Delivery</h1>
        <p class="lead">Requested by ${caller}. Zero bytes of proprietary RTL were transferred. Review the verified passport audit below before signing an Integrator Acceptance Receipt.</p>
      </header>
      <section class="card">
        <p class="mono"><strong>Passport ID:</strong> ${evaluation.passport_id}</p>
        <p class="mono"><strong>Top Module:</strong> ${evaluation.top_module}</p>
        <p class="digest mono">${evaluation.passport_sha256}</p>
        <ul class="rule-list">
          ${evaluation.findings.map((f) => `<li class="${f.passed ? "ok" : "bad"}"><strong>${f.rule}:</strong> ${f.detail}</li>`).join("")}
        </ul>
        <label class="field-label">Authorizing Receiving Engineer
          <input id="sg-engineer" type="text" value="Principal Integrator Lead">
        </label>
        <div class="actions">
          <button id="sg-confirm" class="btn primary" type="button">Issue Signed Acceptance Receipt</button>
          <button id="sg-decline" class="btn secondary" type="button">Decline Delivery</button>
        </div>
      </section>
    `;
    document.body.innerHTML = "";
    document.body.appendChild(wrap);

    wrap.querySelector("#sg-confirm").addEventListener("click", async () => {
      const engineer = wrap.querySelector("#sg-engineer").value.trim() || "SiliconGate Release Officer";
      const receipt = await signAcceptanceReceipt(evaluation, engineer);
      resolve({ ok: true, receipt });
    });

    wrap.querySelector("#sg-decline").addEventListener("click", () => {
      resolve({ ok: false, reason: "Receiving engineer declined delivery in SiliconGate window." });
    });
  }
}
