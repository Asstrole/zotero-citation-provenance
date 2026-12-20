/* Citation Provenance Auditor for Zotero 7+ — Preferences Pane Controller (MIT) */
/* global Zotero, window, document */
"use strict";

window.CitationProvenancePrefs = {
  init() {
    try {
      this.renderSuitePills();
      const bind = (id, fn) => {
        const node = document.getElementById(id);
        if (node && !node._zcpBound) {
          node._zcpBound = true;
          node.addEventListener("command", () => fn.call(this));
        }
      };
      bind("zcp-pref-open-workspace", () => {
        Zotero.CitationProvenance?.api?.openAuditWindow?.({ tab: "findings", parentWin: window });
      });
      bind("zcp-pref-clear-cache", () => {
        Zotero.CitationProvenance?.api?.clearCaches?.();
        this.showStatus("Cleared cached PDF text layers, local retraction cache, and DOI shield cache.");
      });
    } catch (e) {
      Zotero.logError(e);
    }
  },

  showStatus(msg) {
    const node = document.getElementById("zcp-pref-status");
    if (!node) return;
    node.textContent = String(msg || "");
    node.hidden = !msg;
  },

  renderSuitePills() {
    const host = document.getElementById("zcp-suite-pills");
    if (!host) return;
    while (host.firstChild) host.removeChild(host.firstChild);
    const reg = Zotero.ResearcherSuiteRegistry;
    const expected = [
      { id: "zotero-taxonomy-notetaker", label: "L1 Note-Taker" },
      { id: "zotero-taxonomy-triage", label: "L2 Taxonomy Triage" },
      { id: "zotero-taxonomy-constellation", label: "L3 Constellation" },
      { id: "zotero-citation-provenance", label: "L4 Citation Provenance" },
    ];
    for (const item of expected) {
      const active = Boolean(reg && typeof reg.getPlugin === "function" && reg.getPlugin(item.id));
      const pill = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      pill.className = "zcp-suite-pill" + (active ? " is-active" : "");
      const dot = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      dot.className = "zcp-suite-dot";
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(active ? `${item.label} (Active)` : item.label));
      host.appendChild(pill);
    }
  },
};
