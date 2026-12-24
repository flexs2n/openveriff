export class OpenVeriffPassportBadge extends HTMLElement {
  static get observedAttributes() {
    return ["verdict", "module", "contract", "digest"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    this.render();
  }

  attributeChangedCallback() {
    this.render();
  }

  render() {
    const verdict = (this.getAttribute("verdict") || "UNVERIFIED").toUpperCase();
    const mod = this.getAttribute("module") || "rtl_block";
    const contract = this.getAttribute("contract") || "openveriff-passport/v1";
    const digest = (this.getAttribute("digest") || "").slice(0, 20);
    const tone = verdict === "ACCEPTED" || verdict === "PASS" ? "#10b981" : verdict === "REJECTED" || verdict === "FAIL" ? "#ef4444" : "#f59e0b";

    this.shadowRoot.innerHTML = `
      <style>
        .badge {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 8px 14px;
          border-radius: 8px;
          background: #0f172a;
          border: 1px solid ${tone};
          color: #f8fafc;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12px;
        }
        .pill {
          background: ${tone};
          color: #09101d;
          font-weight: 800;
          padding: 2px 8px;
          border-radius: 999px;
        }
        .meta { color: #94a3b8; }
      </style>
      <div class="badge" part="badge">
        <span class="pill">${verdict}</span>
        <span>${mod}</span>
        <span class="meta">${contract}</span>
        ${digest ? `<span class="meta">${digest}</span>` : ""}
      </div>
    `;
  }
}

if (typeof customElements !== "undefined" && !customElements.get("openveriff-passport-badge")) {
  customElements.define("openveriff-passport-badge", OpenVeriffPassportBadge);
}
