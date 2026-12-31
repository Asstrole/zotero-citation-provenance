/* Citation Provenance for Zotero 7+ — Preferences Pane Controller (MIT) */
/* global Zotero, window, document, AporiaPipelineGuideZotero */
"use strict";

window.CitationProvenancePrefs = {
  init() {
    try {
      const pgz =
        (typeof Zotero !== "undefined" && Zotero ? Zotero.AporiaPipelineGuideZotero : null) ||
        window.AporiaPipelineGuideZotero ||
        (typeof AporiaPipelineGuideZotero !== "undefined" ? AporiaPipelineGuideZotero : null);
      if (pgz && typeof pgz.enhancePreferenceBrandRow === "function") {
        pgz.enhancePreferenceBrandRow(document, {
          rowSelector: ".zcp-brand-row",
          textMarkId: "zcp-pref-aa-mark",
          sealId: "zcp-pref-aa-seal",
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance Preferences (Zotero)",
        });
      }
      if (pgz && typeof pgz.mountZoteroAvionicsSlots === "function") {
        pgz.mountZoteroAvionicsSlots(document, document.getElementById("zcp-prefpane"));
      }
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
      const openAporia = () => {
        if (Zotero.TaxonomyTriage?.api?.openCommandCenterWindow) {
          Zotero.TaxonomyTriage.api.openCommandCenterWindow({ parentWin: window, tab: "cockpit" });
        } else {
          Zotero.CitationProvenance?.api?.openAuditWindow?.({ tab: "findings", parentWin: window });
        }
      };
      for (const aaId of ["zcp-pref-aa-mark", "zcp-pref-aa-seal"]) {
        const aaBtn = document.getElementById(aaId);
        if (aaBtn && !aaBtn._zcpBound) {
          aaBtn._zcpBound = true;
          aaBtn.addEventListener("click", openAporia);
        }
      }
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
      { id: "zotero-library-sentinel", label: "L0 Library Sentinel" },
      { id: "zotero-taxonomy-notetaker", label: "L1 Note-Taker" },
      { id: "zotero-qualitative-studio", label: "L1.5 Qualitative Studio" },
      { id: "zotero-taxonomy-triage", label: "L2 Taxonomy Triage" },
      { id: "zotero-taxonomy-constellation", label: "L3 Constellation" },
      { id: "zotero-evidence-loom", label: "L3.5 Evidence Loom" },
      { id: "zotero-citation-provenance", label: "L4 Citation Provenance" },
      { id: "zotero-atelier-organon", label: "L5 Atelier Organon" },
    ];
    for (const item of expected) {
      const active = Boolean(reg && typeof reg.getPlugin === "function" && reg.getPlugin(item.id));
      const pill = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      pill.className = "aa-lcd-readout zcp-suite-pill" + (active ? " is-active" : "");
      const dot = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      dot.className = "zcp-suite-dot";
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(active ? `${item.label} (Active)` : item.label));
      host.appendChild(pill);
    }
  },
};
