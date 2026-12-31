/* Citation Provenance for Zotero 7+ — Standalone OLED Audit Window Controller (MIT)
 * 100% pure DOM rendering (createElement / createElementNS / DOMParser + importNode).
 */
/* global window, document, DOMParser, Zotero, Services, Components, IOUtils, CitationProvenanceCore, AporiaPipelineGuideZotero */
"use strict";

(function () {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SAMPLE_DRAFT = [
    "# Sample Draft (Synthetic Test Data)",
    "",
    'Smith and Jones (2019) argued that "Models of provenance must remain auditable at every stage" (p. 14).',
    "",
    'Rivera (2021) described "a slow first order drift in measured attitudes" (p. 7).',
    "",
    'Okafor (2020) wrote "unindexed claims require primary archival verification" (p. 3).',
    "",
    "## References",
    "",
    "Rivera, A. (2021). *Archival trust*. Example Press. https://doi.org/10.9999/clean.example",
    "Smith, B., & Jones, C. (2019). Provenance in practice. *Journal of Examples*, 4(2), 1-20.",
  ].join("\n");

  const TAB_META = {
    findings: {
      label: "Findings",
      kicker: "VERIFICATION MATRIX",
      title: "Verbatim Quotes, Page Locators & References",
      desc: "Click any row to inspect inline variance diffs and jump directly to the cited PDF page in Zotero Reader.",
      accent: "#fbbf24",
    },
    shield: {
      label: "Retractions & Shield",
      kicker: "INTEGRITY SHIELD",
      title: "Offline Retraction Watch & Opt-In DOI Verification",
      desc: "Native Zotero.Retractions runs 100% offline. Crossref and OpenAlex execute only after explicit confirmation with bare DOIs only.",
      accent: "#f87171",
    },
    notes: {
      label: "Per-File / Notes",
      kicker: "DRAFT & COLLECTION INTAKE",
      title: "Paste External Drafts, Load Files, or Inspect Notes",
      desc: "Audit pasted Word/Google Docs prose, local .md/.txt manuscripts, or multi-note Zotero collections with pooled References.",
      accent: "#38bdf8",
    },
    certificates: {
      label: "Certificates",
      kicker: "PORTABLE PROVENANCE",
      title: "Zotero Notes, OLED HTML, Formula-Safe CSV & Tags",
      desc: "Save #citation-provenance certificates as Zotero Notes, standalone dark/light/print HTML reports, or formula-safe spreadsheets.",
      accent: "#34d399",
    },
  };

  function detectInitialProvenanceTheme() {
    try {
      if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.detectTheme === "function" && typeof document !== "undefined") {
        return AporiaPipelineGuideZotero.detectTheme(document);
      }
      if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
        return "light";
      }
    } catch (_) {}
    return "dark";
  }

  const state = {
    io: null,
    api: null,
    core: null,
    tab: "findings",
    theme: detectInitialProvenanceTheme(),
    filter: "all",
    search: "",
    selectedRowId: null,
    selectedFileFilter: null,
    drawerOpen: true,
    stacked: false,
    drawerSize: 360,
    draftText: "",
    draftLabel: "Pasted Draft",
    statusMsg: "",
    statusKind: "ok",
    modal: null,
    demoBundle: null,
    unsubState: null,
  };

  function el(doc, tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function appendSafeSvg(host, svgMarkup) {
    if (!host || !svgMarkup || typeof DOMParser !== "function") return;
    try {
      const parser = new DOMParser();
      const parsed = parser.parseFromString(svgMarkup, "image/svg+xml");
      const svgRoot = parsed && parsed.documentElement;
      if (svgRoot && String(svgRoot.nodeName || "").toLowerCase() === "svg") {
        const doc = host.ownerDocument || document;
        host.appendChild(doc.importNode(svgRoot, true));
      }
    } catch (_) {}
  }

  function setStatus(msg, kind = "ok") {
    state.statusMsg = msg || "";
    state.statusKind = kind;
    render();
  }

  function dotColorForCategory(category) {
    if (category === "verified" || category === "clean") return "#34d399";
    if (category === "variance" || category === "page" || category === "preprint-superseded") return "#fbbf24";
    if (category === "retraction" || category === "retracted" || category === "unverified" || category === "concern" || category === "erratum") return "#f87171";
    if (category === "missing" || category === "orphan" || category === "uncited") return "#a78bfa";
    return "#94a3b8";
  }

  function pillClassForCategory(category) {
    if (category === "verified" || category === "clean") return "zcp-cell-pill is-ok";
    if (category === "variance" || category === "page" || category === "preprint-superseded") return "zcp-cell-pill is-outdated";
    if (category === "retraction" || category === "retracted" || category === "unverified" || category === "concern" || category === "erratum") return "zcp-cell-pill is-retracted";
    if (category === "missing" || category === "orphan" || category === "uncited") return "zcp-cell-pill is-missing";
    return "zcp-cell-pill is-muted";
  }

  function renderStyledDiff(doc, container, detail) {
    const text = String(detail || "");
    const re = /(\[-[\s\S]*?-\]|\{\+[\s\S]*?\+\})/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) container.appendChild(doc.createTextNode(text.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith("[-")) {
        container.appendChild(el(doc, "span", "zcp-diff-del", tok.slice(2, -2)));
      } else {
        container.appendChild(el(doc, "span", "zcp-diff-ins", tok.slice(2, -2)));
      }
      last = m.index + tok.length;
    }
    if (last < text.length) container.appendChild(doc.createTextNode(text.slice(last)));
  }

  function renderScoreRing(doc, score) {
    const s = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    const wrap = el(doc, "div", "zcp-ring is-arc-gauge");
    const isLight = state.theme === "light";
    const accentHex =
      s >= 90
        ? (isLight ? "#047857" : "#34d399")
        : s >= 60
        ? (isLight ? "#b45309" : "#fbbf24")
        : (isLight ? "#b91c1c" : "#f87171");
    const pgz =
      (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
      (typeof window !== "undefined" && window.AporiaPipelineGuideZotero) ||
      null;
    let mounted = null;
    if (pgz && typeof pgz.renderZoteroSemicircularGaugeSvg === "function" && typeof pgz.mountZoteroAvionicsSvg === "function") {
      const svgMarkup = pgz.renderZoteroSemicircularGaugeSvg({
        value: s,
        max: 100,
        displayValue: String(s),
        subLabel: "INTEGRITY",
        theme: state.theme,
        accentHex,
        width: 98,
        height: 58,
      });
      mounted = pgz.mountZoteroAvionicsSvg(doc, wrap, svgMarkup);
    }
    if (!mounted) {
      const svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 112 66");
      const track = doc.createElementNS(SVG_NS, "path");
      track.setAttribute("d", "M 18 50 A 38 38 0 0 1 94 50");
      track.setAttribute("fill", "none");
      track.setAttribute("stroke", "var(--zcp-border)");
      track.setAttribute("stroke-width", "6.5");
      track.setAttribute("stroke-linecap", "round");
      svg.appendChild(track);
      const ratio = s / 100;
      if (ratio > 0.004) {
        const endAngle = Math.PI * (1 - ratio);
        const endX = (56 + 38 * Math.cos(endAngle)).toFixed(2);
        const endY = (50 - 38 * Math.sin(endAngle)).toFixed(2);
        const arc = doc.createElementNS(SVG_NS, "path");
        arc.setAttribute("d", `M 18 50 A 38 38 0 0 1 ${endX} ${endY}`);
        arc.setAttribute("fill", "none");
        arc.setAttribute("stroke", accentHex);
        arc.setAttribute("stroke-width", "6.5");
        arc.setAttribute("stroke-linecap", "round");
        svg.appendChild(arc);
      }
      const txt = doc.createElementNS(SVG_NS, "text");
      txt.setAttribute("x", "56");
      txt.setAttribute("y", "41");
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("font-size", "13.5");
      txt.setAttribute("font-weight", "800");
      txt.setAttribute("fill", "var(--zcp-fg-strong)");
      txt.textContent = String(s);
      svg.appendChild(txt);
      wrap.appendChild(svg);
    }
    wrap.appendChild(el(doc, "span", "zcp-ring-num is-sr-only", String(s)));
    return wrap;
  }

  function makeTabBanner(doc, tabId) {
    const meta = TAB_META[tabId] || TAB_META.findings;
    const banner = el(doc, "div", "zcp-tab-banner");
    banner.style.setProperty("--banner-accent", meta.accent);
    const svgHost = el(doc, "div", "zcp-tab-banner-svg");
    const markup = state.api?.renderProvenanceTabBannerSvg?.(tabId, state.theme) || "";
    appendSafeSvg(svgHost, markup);
    banner.appendChild(svgHost);
    const copy = el(doc, "div", "zcp-tab-banner-copy");
    copy.appendChild(el(doc, "span", "zcp-tab-banner-kicker", meta.kicker));
    copy.appendChild(el(doc, "h3", "zcp-tab-banner-title", meta.title));
    copy.appendChild(el(doc, "div", "zcp-tab-banner-desc", meta.desc));
    banner.appendChild(copy);
    return banner;
  }

  function getActiveBundle() {
    return state.demoBundle || state.api?.getLastState?.() || null;
  }

  async function runDemoAudit() {
    if (!state.core || typeof state.core.runDemoProvenanceAudit !== "function") {
      setStatus("Demo audit helper unavailable in provenance-core.js.", "error");
      return;
    }
    try {
      const demo = await state.core.runDemoProvenanceAudit();
      state.demoBundle = demo;
      state.selectedFileFilter = null;
      state.selectedRowId = demo.rows && demo.rows[0] ? demo.rows[0].id : null;
      state.filter = "all";
      state.tab = "findings";
      setStatus(`Demo Audit loaded (in-memory, zero library changes): score ${demo.audit.summary.score}/100 across 5 sample citations.`);
    } catch (e) {
      setStatus(`Demo audit failed: ${e.message || e}`, "error");
    }
  }

  function exitDemoAudit() {
    if (!state.demoBundle) return;
    state.demoBundle = null;
    state.selectedFileFilter = null;
    state.selectedRowId = null;
    state.filter = "all";
    setStatus("Exited interactive Demo Audit.");
  }

  function getActiveBundleShareKitSpec() {
    const cur = getActiveBundle();
    const slug = state.api && typeof state.api.sanitizeFileName === "function"
      ? state.api.sanitizeFileName((cur && cur.label) || "Provenance_Audit")
      : String((cur && cur.label) || "Provenance_Audit").replace(/[^A-Za-z0-9._-]+/g, "_");
    const mdId = `ext_prov_md_${slug}`;
    const csvId = `ext_prov_csv_${slug}`;
    return {
      slug,
      mdId,
      csvId,
      matchItem: (it) => Boolean(it && (it.id === mdId || it.id === csvId || String(it.id || "").startsWith(`${mdId}_`) || String(it.id || "").startsWith(`${csvId}_`))),
      buildAssets: async () => {
        const active = getActiveBundle();
        if (!active || !active.audit) {
          setStatus("Run an audit or Demo Audit first before staging certificates into Share Kit.", "warn");
          return [];
        }
        const date = new Date().toISOString().slice(0, 10);
        let rawMd = state.api.buildCertificateMarkdown(active, { note: active.label, date });
        let rawCsv = state.api.buildCertificateCsv(active);
        if (typeof state.api.scrubCertificateTextForIrbFailClosed === "function") {
          rawMd = await state.api.scrubCertificateTextForIrbFailClosed(rawMd);
          rawCsv = await state.api.scrubCertificateTextForIrbFailClosed(rawCsv);
        }
        return [
          {
            id: mdId,
            title: `Provenance Certificate (.md) — ${active.label || slug}`,
            fileName: `Provenance_Certificate_${slug}_${date}.md`,
            ext: ".md",
            stageId: "l4",
            sourceLabel: "Citation Provenance",
            content: rawMd,
            tags: ["#citation-provenance", "#provenance-certificate"],
          },
          {
            id: csvId,
            title: `Provenance Matrix (.csv) — ${active.label || slug}`,
            fileName: `Provenance_Certificate_${slug}_${date}.csv`,
            ext: ".csv",
            stageId: "l4",
            sourceLabel: "Citation Provenance",
            content: rawCsv,
            tags: ["#citation-provenance", "#provenance-certificate"],
          },
        ];
      },
    };
  }

  function getVisibleRows(bundle) {
    if (!bundle || !Array.isArray(bundle.rows)) return [];
    let rows = bundle.rows;
    if (state.selectedFileFilter) {
      rows = rows.filter((r) => r.filePath === state.selectedFileFilter);
    }
    if (state.core && typeof state.core.filterFindings === "function") {
      rows = state.core.filterFindings(rows, state.filter);
    }
    const q = state.search.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) =>
        [r.citation, r.title, r.text, r.detail, r.filePath, r.source]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q))
      );
    }
    return rows;
  }

  function copyToClipboard(text) {
    try {
      const ch = Components?.classes?.["@mozilla.org/widget/clipboardhelper;1"]?.getService(
        Components.interfaces.nsIClipboardHelper
      );
      if (ch) {
        ch.copyString(String(text || ""));
        setStatus("Copied to clipboard.");
        return true;
      }
    } catch (_) {}
    try {
      if (window.navigator?.clipboard?.writeText) {
        window.navigator.clipboard.writeText(String(text || ""));
        setStatus("Copied to clipboard.");
        return true;
      }
    } catch (_) {}
    return false;
  }

  async function saveTextWithPicker(defaultName, content, filterLabel, filterMask) {
    try {
      const fp = Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
      try {
        fp.init(window.browsingContext || window, `Save ${defaultName}`, fp.modeSave);
      } catch (_) {
        fp.init(window, `Save ${defaultName}`, fp.modeSave);
      }
      fp.defaultString = defaultName;
      if (filterLabel && filterMask) fp.appendFilter(filterLabel, filterMask);
      fp.appendFilters(fp.filterAll);
      const rv = await new Promise((resolve) => fp.open(resolve));
      if (rv !== fp.returnOK && rv !== fp.returnReplace) return null;
      let outText = String(content || "");
      if (state.api && typeof state.api.scrubCertificateTextForIrbFailClosed === "function") {
        outText = await state.api.scrubCertificateTextForIrbFailClosed(outText);
      }
      await IOUtils.writeUTF8(fp.file.path, outText);
      setStatus(`Saved ${fp.file.path}`);
      return fp.file.path;
    } catch (e) {
      setStatus(`Save failed: ${e.message || e}`, "error");
      return null;
    }
  }

  async function loadDraftFileWithPicker() {
    try {
      const fp = Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
      try {
        fp.init(window.browsingContext || window, "Load Manuscript (.md, .txt, .docx, .odt)", fp.modeOpen);
      } catch (_) {
        fp.init(window, "Load Manuscript (.md, .txt, .docx, .odt)", fp.modeOpen);
      }
      fp.appendFilter("Manuscripts (*.md; *.txt; *.docx; *.odt)", "*.md; *.txt; *.docx; *.odt");
      fp.appendFilters(fp.filterAll);
      const rv = await new Promise((resolve) => fp.open(resolve));
      if (rv !== fp.returnOK || !fp.file?.path) return;
      const leafName = fp.file.leafName || fp.file.path;
      if (/\.(docx|odt)$/i.test(leafName)) {
        const bytes = await IOUtils.read(fp.file.path);
        const coreRef = state.api?.core || window.CitationProvenanceCore || (window.opener?.Zotero?.CitationProvenance?.core);
        if (!coreRef || typeof coreRef.extractManuscriptFromDocxOrOdt !== "function") {
          throw new Error("Pure-JS .docx/.odt extractor is unavailable.");
        }
        const extracted = coreRef.extractManuscriptFromDocxOrOdt(bytes, leafName);
        state.draftText = extracted.markdown;
        state.draftLabel = leafName;
        setStatus(`Extracted ${state.draftLabel} (${extracted.format.toUpperCase()}, ${extracted.zoteroFieldCitations} Zotero field citation(s)). Click Run Audit on Draft.`);
      } else {
        state.draftText = await IOUtils.readUTF8(fp.file.path);
        state.draftLabel = leafName;
        setStatus(`Loaded ${state.draftLabel} (${state.draftText.length} chars). Click Run Audit on Draft.`);
      }
      render();
    } catch (e) {
      setStatus(`Load failed: ${e.message || e}`, "error");
    }
  }

  function confirmNetworkRequest(payload) {
    return new Promise((resolve) => {
      state.modal = {
        title: "Confirm Bare-DOI Retraction Check",
        doiCount: payload.doiCount || 0,
        hosts: Array.isArray(payload.hosts) ? payload.hosts : [],
        mailto: payload.mailto || "",
        resolve,
      };
      render();
    });
  }

  async function triggerNetworkShieldCheck() {
    const bundle = getActiveBundle();
    const doiEntries = bundle && Array.isArray(bundle.doiEntries) ? bundle.doiEntries : [];
    if (!doiEntries.length) {
      setStatus("No DOIs found in the current audit. Audit a note or draft first.", "warn");
      return;
    }
    setStatus(`Preparing check for ${doiEntries.length} DOI(s)…`, "warn");
    try {
      const res = await state.api.runNetworkShield(doiEntries, {
        userTriggered: true,
        onProgress: (p) => {
          setStatus(`Checking DOIs ${p.done}/${p.total}…`, "warn");
        },
      });
      if (res.cancelled) {
        setStatus("Network retraction check cancelled. Zero requests sent.", "warn");
        return;
      }
      if (!res.shield) {
        setStatus("No network providers enabled or no valid DOIs found.", "warn");
        return;
      }
      const next = state.api.getLastState();
      if (next && next.audit) {
        const t = res.shield.summary;
        state.api.mergeNetworkShieldIntoState?.(res.shield);
        setStatus(`Shield complete: ${t.retracted} retracted, ${t.concern + t.erratum} concern/erratum, ${t.preprintSuperseded} preprint upgrade(s).`);
      } else {
        setStatus("Retraction check finished.");
      }
    } catch (e) {
      setStatus(`Retraction check failed: ${e.message || e}`, "error");
    }
  }

  async function runAuditSelected() {
    const sel = state.api?.getSelectedItems?.() || [];
    if (!sel.length) {
      setStatus("Select a Zotero note or item in the main window first.", "warn");
      return;
    }
    setStatus("Auditing selected item…", "warn");
    try {
      state.demoBundle = null;
      const bundle = await state.api.auditNoteItem(sel[0], { openWindow: false });
      state.selectedFileFilter = null;
      state.selectedRowId = null;
      state.tab = "findings";
      if (bundle) {
        const s = bundle.audit.summary;
        setStatus(`Audited "${bundle.label}": score ${s.score}/100 (${s.exact} exact, ${s.wrongPage} wrong page, ${s.unverified} unverified).`);
      }
    } catch (e) {
      setStatus(`Audit failed: ${e.message || e}`, "error");
    }
  }

  async function runWriteTags() {
    const bundle = getActiveBundle();
    if (!bundle || !bundle.audit) {
      setStatus("Run an audit first before writing #provenance-* tags.", "warn");
      return;
    }
    const targetId = bundle.contextItemIDs && bundle.contextItemIDs[0];
    if (targetId == null) {
      setStatus("No Zotero note linked to this pasted draft; save a certificate note instead.", "warn");
      return;
    }
    try {
      const item = await (state.io.Zotero.Items.getAsync ? state.io.Zotero.Items.getAsync(targetId) : state.io.Zotero.Items.get(targetId));
      const tagInfo = await state.api.applyProvenanceTagsToItem(item, bundle.audit, bundle.shield);
      if (tagInfo) {
        setStatus(`Applied ${tagInfo.provenanceTag} and ${tagInfo.statusTag} to "${bundle.label}".`);
      }
    } catch (e) {
      setStatus(`Tag write-back failed: ${e.message || e}`, "error");
    }
  }

  function attachResizerDrag(handle, container) {
    handle.addEventListener("dblclick", () => {
      state.drawerSize = state.stacked ? 210 : 360;
      render();
    });
    handle.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      handle.classList.add("is-dragging");
      const startPos = state.stacked ? ev.clientY : ev.clientX;
      const startSize = state.drawerSize;
      const onMove = (me) => {
        const delta = startPos - (state.stacked ? me.clientY : me.clientX);
        const min = state.stacked ? 120 : 240;
        const max = state.stacked ? Math.max(240, container.clientHeight - 140) : Math.max(320, container.clientWidth - 280);
        state.drawerSize = Math.max(min, Math.min(max, startSize + delta));
        const drawer = container.querySelector(".zcp-evidence-drawer");
        if (drawer) drawer.style.flexBasis = `${state.drawerSize}px`;
      };
      const onUp = () => {
        handle.classList.remove("is-dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  function renderFindingsTab(doc, host, bundle) {
    host.appendChild(makeTabBanner(doc, "findings"));

    if (!bundle || !bundle.audit) {
      const card = el(doc, "div", "zcp-card");
      card.appendChild(el(doc, "div", "zcp-empty", "No audit run yet. Select a Zotero note and click Audit Selected Note, or switch to Per-File / Notes to paste a draft or load a .md/.txt file."));
      const btnRow = el(doc, "div", "zcp-row-actions");
      btnRow.style.justifyContent = "center";
      const b1 = el(doc, "button", "zcp-btn zcp-btn-cta", "Audit Selected Note");
      b1.type = "button";
      b1.addEventListener("click", runAuditSelected);
      const b2 = el(doc, "button", "zcp-btn", "Paste Draft / Load File");
      b2.type = "button";
      b2.addEventListener("click", () => {
        state.tab = "notes";
        render();
      });
      const b3 = el(doc, "button", "zcp-btn", "🧪 Try Demo Audit");
      b3.type = "button";
      b3.addEventListener("click", runDemoAudit);
      btnRow.appendChild(b1);
      btnRow.appendChild(b2);
      btnRow.appendChild(b3);
      card.appendChild(btnRow);
      host.appendChild(card);
      return;
    }

    const s = bundle.audit.summary || {};
    const allRows = bundle.rows || [];
    const counts = state.core?.filterCounts ? state.core.filterCounts(allRows) : {};
    const scoreNum = Math.max(0, Math.min(100, Number(s.score) ?? 100));
    const litSegs = Math.max(0, Math.min(10, Math.round(scoreNum / 10)));

    // Forensic Score Ring + 10-Segment Illuminated Integrity Bar + 8-Lamp Avionics Annunciator Bezel (1:1 parity with Obsidian AuditView)
    const bezel = el(doc, "div", "zcp-annun-bezel");
    const topGauge = el(doc, "div", "zcp-annun-top");
    topGauge.appendChild(renderScoreRing(doc, scoreNum));
    const segCol = el(doc, "div", "zcp-seg-col");
    const segHead = el(doc, "div", "zcp-seg-head");
    segHead.appendChild(el(doc, "span", "zcp-annun-kicker", "FORENSIC CITATION INTEGRITY METER"));
    segHead.appendChild(el(doc, "span", "zcp-seg-readout", `${scoreNum}/100 · ${allRows.length} FINDING${allRows.length === 1 ? "" : "S"}`));
    segCol.appendChild(segHead);
    const segBar = el(doc, "div", "zcp-seg-meter");
    const segTone = scoreNum >= 90 ? "is-ok" : scoreNum >= 60 ? "is-warn" : "is-bad";
    for (let si = 0; si < 10; si++) {
      segBar.appendChild(el(doc, "span", "zcp-seg-cell" + (si < litSegs ? " is-lit " + segTone : "")));
    }
    segCol.appendChild(segBar);
    topGauge.appendChild(segCol);
    bezel.appendChild(topGauge);

    const retrCount = counts.retractions || s.retracted || 0;
    const noPageCount = counts.locator ?? counts.nopage ?? s.quotesMissingLocator ?? s.missingPageLocator ?? 0;
    const orphanCount = counts.orphans || s.orphanReferences || 0;
    const lampDefs = [
      { id: "verified", lbl: "EXACT MATCH", val: String(s.exact || 0), tone: (s.exact || 0) > 0 ? "is-ok" : "is-muted" },
      { id: "variance", lbl: "VARIANCE DIFF", val: String(s.variance || 0), tone: (s.variance || 0) > 0 ? "is-warn" : "is-ok" },
      { id: "page", lbl: "WRONG PAGE", val: String(s.wrongPage || 0), tone: (s.wrongPage || 0) > 0 ? "is-warn" : "is-ok" },
      { id: "nopage", lbl: "NO PAGE #", val: String(noPageCount), tone: noPageCount > 0 ? "is-warn" : "is-ok" },
      { id: "unverified", lbl: "UNVERIFIED", val: String(s.unverified || 0), tone: (s.unverified || 0) > 0 ? "is-bad" : "is-ok" },
      { id: "missing-only", lbl: "MISSING REFS", val: String(s.missingReferences || 0), tone: (s.missingReferences || 0) > 0 ? "is-vio" : "is-ok" },
      { id: "orphans", lbl: "ORPHAN REFS", val: String(orphanCount), tone: orphanCount > 0 ? "is-vio" : "is-ok" },
      {
        id: "retractions",
        lbl: "DOI SHIELD",
        val: bundle.shield ? (retrCount > 0 ? `${retrCount} FLAG` : "CLEAN") : "STANDBY",
        tone: retrCount > 0 ? "is-bad" : bundle.shield ? "is-ok" : "is-muted",
      },
    ];
    const lampGrid = el(doc, "div", "zcp-lamp-grid");
    for (const ld of lampDefs) {
      const isSel = state.filter === ld.id;
      const lamp = el(doc, "button", `zcp-lamp ${ld.tone}${isSel ? " is-selected" : ""}`);
      lamp.type = "button";
      lamp.setAttribute("aria-pressed", isSel ? "true" : "false");
      lamp.title = `Click to filter by ${ld.lbl} (click again for All)`;
      const lTop = el(doc, "div", "zcp-lamp-top");
      lTop.appendChild(el(doc, "span", `zcp-lamp-led ${ld.tone}`));
      lTop.appendChild(el(doc, "span", "zcp-lamp-val", ld.val));
      lamp.appendChild(lTop);
      lamp.appendChild(el(doc, "div", "zcp-lamp-lbl", ld.lbl));
      lamp.addEventListener("click", () => {
        if (ld.id === "retractions" && !bundle.shield && !retrCount) {
          state.tab = "shield";
        } else {
          state.filter = state.filter === ld.id ? "all" : ld.id;
        }
        render();
      });
      lampGrid.appendChild(lamp);
    }
    bezel.appendChild(lampGrid);
    host.appendChild(bezel);

    // Authoritative ALL (N) reset key + active lamp readout + search + split/stack toggle
    const filterBar = el(doc, "div", "zcp-filter-bar");
    const pills = el(doc, "div", "zcp-pill-group");
    const isAllFilter = state.filter === "all";
    const allResetBtn = el(
      doc,
      "button",
      "zcp-all-reset-key" + (isAllFilter ? " is-active" : ""),
      `ALL (${allRows.length})`
    );
    allResetBtn.type = "button";
    allResetBtn.setAttribute("aria-pressed", isAllFilter ? "true" : "false");
    allResetBtn.setAttribute("title", "Show all findings across all 8 annunciator lamps");
    allResetBtn.addEventListener("click", () => {
      state.filter = "all";
      render();
    });
    pills.appendChild(allResetBtn);
    if (!isAllFilter) {
      const activeLampDef = lampDefs.find((d) => d.id === state.filter);
      const activeLbl = activeLampDef ? activeLampDef.lbl : String(state.filter || "").toUpperCase();
      pills.appendChild(el(doc, "span", "aa-lcd-readout zcp-active-filter-lcd", `LAMP · ${activeLbl}`));
    }
    if (state.selectedFileFilter) {
      const clearF = el(doc, "button", "zcp-all-reset-key is-active", `File: ${state.selectedFileFilter} ×`);
      clearF.type = "button";
      clearF.setAttribute("aria-pressed", "true");
      clearF.addEventListener("click", () => {
        state.selectedFileFilter = null;
        render();
      });
      pills.appendChild(clearF);
    }
    filterBar.appendChild(pills);

    const rightControls = el(doc, "div", "zcp-row-actions");
    const search = el(doc, "input", "zcp-search");
    search.type = "search";
    search.placeholder = "Filter findings, citation, text…";
    search.value = state.search;
    search.addEventListener("input", () => {
      state.search = search.value;
      render();
    });
    const layoutBtn = el(doc, "button", "zcp-btn", state.stacked ? "Side-by-Side" : "Stacked Split");
    layoutBtn.type = "button";
    layoutBtn.addEventListener("click", () => {
      state.stacked = !state.stacked;
      state.drawerSize = state.stacked ? 210 : 360;
      render();
    });
    rightControls.appendChild(search);
    rightControls.appendChild(layoutBtn);
    filterBar.appendChild(rightControls);
    host.appendChild(filterBar);

    const shown = getVisibleRows(bundle);
    const split = el(doc, "div", "zcp-split" + (state.stacked ? " is-stacked" : ""));
    const tablePane = el(doc, "div", "zcp-table-pane");
    const tableWrap = el(doc, "div", "zcp-table-wrap");
    const table = el(doc, "table", "zcp-table");
    const thead = el(doc, "thead");
    const hr = el(doc, "tr");
    for (const h of ["Line", "Status", "Citation", "Page", "Detail", "Actions"]) {
      hr.appendChild(el(doc, "th", "", h));
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el(doc, "tbody");
    if (!shown.length) {
      const tr = el(doc, "tr");
      const td = el(doc, "td", "zcp-empty", "No findings match this filter.");
      td.setAttribute("colspan", "6");
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const r of shown) {
        const tr = el(doc, "tr", state.selectedRowId === r.id ? "is-selected-row" : "");
        tr.addEventListener("click", () => {
          state.selectedRowId = r.id;
          state.drawerOpen = true;
          render();
        });
        tr.appendChild(el(doc, "td", "zcp-mono", r.line ? String(r.line) : "-"));
        const statusTd = el(doc, "td");
        const pill = el(doc, "span", pillClassForCategory(r.category));
        const dot = el(doc, "span", "zcp-dot");
        dot.style.backgroundColor = dotColorForCategory(r.category);
        pill.appendChild(dot);
        pill.appendChild(doc.createTextNode(r.title));
        statusTd.appendChild(pill);
        tr.appendChild(statusTd);

        tr.appendChild(el(doc, "td", "", r.citation || "-"));
        const pgTxt = r.foundPage ? (r.claimedPage && r.claimedPage !== r.foundPage ? `${r.claimedPage} → ${r.foundPage}` : r.foundPage) : r.claimedPage || "-";
        tr.appendChild(el(doc, "td", "zcp-mono", pgTxt));

        const detTd = el(doc, "td");
        if (state.api?.hasInlineDiffTokens?.(r.detail)) renderStyledDiff(doc, detTd, r.detail);
        else detTd.textContent = r.detail || "";
        tr.appendChild(detTd);

        const actTd = el(doc, "td");
        const actWrap = el(doc, "div", "zcp-row-actions");
        const canFixPage = Boolean(
          !state.demoBundle &&
          (r.status === "wrong-page" || r.category === "page") &&
          r.claimedPage &&
          r.foundPage &&
          String(r.claimedPage) !== String(r.foundPage) &&
          Array.isArray(bundle.contextItemIDs) &&
          bundle.contextItemIDs.length > 0 &&
          typeof state.api?.applyNotePageQuickFix === "function"
        );
        if (canFixPage) {
          const fixBtn = el(doc, "button", "zcp-mini-btn", `⚡ Fix → p. ${r.foundPage}`);
          fixBtn.type = "button";
          fixBtn.title = `Surgically update page locator p. ${r.claimedPage} → p. ${r.foundPage} in Zotero Note`;
          fixBtn.addEventListener("click", async (ev) => {
            ev.stopPropagation();
            const res = await state.api.applyNotePageQuickFix(bundle, r);
            if (res && res.ok) setStatus(`Applied Quick-Fix (${res.label}) in Zotero Note.`);
            else setStatus((res && res.reason) || "Quick-Fix unavailable for this finding.", "warn");
          });
          actWrap.appendChild(fixBtn);
        }
        if (r.attachmentID != null) {
          const openBtn = el(doc, "button", "zcp-mini-btn", r.foundPage ? `Open PDF p. ${r.foundPage}` : "Open PDF");
          openBtn.type = "button";
          openBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            state.api.openPdfAtPage(r.attachmentID, r.pageIndex != null ? r.pageIndex : 0);
          });
          actWrap.appendChild(openBtn);
          const pgz = doc.defaultView && doc.defaultView.AporiaPipelineGuideZotero;
          if (pgz && typeof pgz.pairZoteroButtonWithPopout === "function") {
            const cluster = pgz.pairZoteroButtonWithPopout(
              doc,
              openBtn,
              () => state.api.openPdfAtPage(r.attachmentID, r.pageIndex != null ? r.pageIndex : 0, { openInWindow: true }),
              { title: "Open PDF at cited page in a standalone Zotero Reader window" }
            );
            if (cluster) cluster.addEventListener("click", (ev) => ev.stopPropagation());
          }
        }
        if (r.parentItemID != null) {
          const selBtn = el(doc, "button", "zcp-mini-btn", "Select Item");
          selBtn.type = "button";
          selBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            state.api.selectZoteroItem(r.parentItemID);
          });
          actWrap.appendChild(selBtn);
        }
        actTd.appendChild(actWrap);
        tr.appendChild(actTd);
        tbody.appendChild(tr);
      }
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    tablePane.appendChild(tableWrap);
    split.appendChild(tablePane);

    const activeRow = allRows.find((r) => r.id === state.selectedRowId) || shown[0] || null;
    if (state.drawerOpen) {
      const resizer = el(doc, "div", "zcp-resizer" + (state.stacked ? " is-horizontal" : ""));
      resizer.setAttribute("aria-label", "Drag to resize Source Evidence drawer; double-click to reset");
      attachResizerDrag(resizer, split);
      split.appendChild(resizer);

      const drawer = el(doc, "div", "zcp-evidence-drawer");
      drawer.style.flexBasis = `${state.drawerSize}px`;
      const dHead = el(doc, "div", "zcp-drawer-head");
      dHead.appendChild(el(doc, "span", "zcp-drawer-title", `Source Evidence (${shown.length})`));
      const collapseBtn = el(doc, "button", "zcp-mini-btn", state.stacked ? "Collapse ↓" : "Collapse →");
      collapseBtn.type = "button";
      collapseBtn.addEventListener("click", () => {
        state.drawerOpen = false;
        render();
      });
      dHead.appendChild(collapseBtn);
      drawer.appendChild(dHead);

      const dBody = el(doc, "div", "zcp-drawer-body");
      if (!activeRow) {
        dBody.appendChild(el(doc, "div", "zcp-empty", "Select a finding row to inspect quote text, inline diff, and source snippet."));
      } else {
        const metaRow = el(doc, "div", "zcp-row-actions");
        const pill = el(doc, "span", pillClassForCategory(activeRow.category));
        const dot = el(doc, "span", "zcp-dot");
        dot.style.backgroundColor = dotColorForCategory(activeRow.category);
        pill.appendChild(dot);
        pill.appendChild(doc.createTextNode(activeRow.title));
        metaRow.appendChild(pill);
        if (activeRow.citation) metaRow.appendChild(el(doc, "span", "zcp-mono zcp-muted", activeRow.citation));
        dBody.appendChild(metaRow);

        dBody.appendChild(el(doc, "div", "zcp-field-lbl", "Draft Quotation / Entry"));
        dBody.appendChild(el(doc, "div", "zcp-evidence-box", activeRow.text || "(empty)"));

        if (activeRow.detail) {
          dBody.appendChild(el(doc, "div", "zcp-field-lbl", "Verification Detail / Diff"));
          const diffBox = el(doc, "div", "zcp-evidence-box");
          if (state.api?.hasInlineDiffTokens?.(activeRow.detail)) renderStyledDiff(doc, diffBox, activeRow.detail);
          else diffBox.textContent = activeRow.detail;
          dBody.appendChild(diffBox);
        }

        if (activeRow.sourceSnippet) {
          dBody.appendChild(el(doc, "div", "zcp-field-lbl", "Matched Source Text Layer"));
          dBody.appendChild(el(doc, "div", "zcp-evidence-box", activeRow.sourceSnippet));
        }

        if (activeRow.source) {
          dBody.appendChild(el(doc, "div", "zcp-field-lbl", "Source Origin"));
          dBody.appendChild(el(doc, "div", "zcp-muted", activeRow.source));
        }

        const btnBar = el(doc, "div", "zcp-row-actions");
        const canFixDrawerPage = Boolean(
          !state.demoBundle &&
          (activeRow.status === "wrong-page" || activeRow.category === "page") &&
          activeRow.claimedPage &&
          activeRow.foundPage &&
          String(activeRow.claimedPage) !== String(activeRow.foundPage) &&
          Array.isArray(bundle.contextItemIDs) &&
          bundle.contextItemIDs.length > 0 &&
          typeof state.api?.applyNotePageQuickFix === "function"
        );
        if (canFixDrawerPage) {
          const fixBtn = el(doc, "button", "zcp-btn zcp-btn-ok", `⚡ Fix → p. ${activeRow.foundPage}`);
          fixBtn.type = "button";
          fixBtn.addEventListener("click", async () => {
            const res = await state.api.applyNotePageQuickFix(bundle, activeRow);
            if (res && res.ok) setStatus(`Applied Quick-Fix (${res.label}) in Zotero Note.`);
            else setStatus((res && res.reason) || "Quick-Fix unavailable for this finding.", "warn");
          });
          btnBar.appendChild(fixBtn);
        }
        if (activeRow.attachmentID != null) {
          const openBtn = el(doc, "button", "zcp-btn zcp-btn-cta", activeRow.foundPage ? `Open PDF p. ${activeRow.foundPage}` : "Open PDF");
          openBtn.type = "button";
          openBtn.addEventListener("click", () => state.api.openPdfAtPage(activeRow.attachmentID, activeRow.pageIndex != null ? activeRow.pageIndex : 0));
          btnBar.appendChild(openBtn);
          const pgz = doc.defaultView && doc.defaultView.AporiaPipelineGuideZotero;
          if (pgz && typeof pgz.pairZoteroButtonWithPopout === "function") {
            pgz.pairZoteroButtonWithPopout(
              doc,
              openBtn,
              () => state.api.openPdfAtPage(activeRow.attachmentID, activeRow.pageIndex != null ? activeRow.pageIndex : 0, { openInWindow: true }),
              { title: "Open PDF at cited page in a standalone Zotero Reader window" }
            );
          }
        }
        if (activeRow.parentItemID != null) {
          const selBtn = el(doc, "button", "zcp-btn", "Select Item");
          selBtn.type = "button";
          selBtn.addEventListener("click", () => state.api.selectZoteroItem(activeRow.parentItemID));
          btnBar.appendChild(selBtn);
        }
        if (activeRow.diff || activeRow.detail) {
          const copyBtn = el(doc, "button", "zcp-btn", "Copy Diff");
          copyBtn.type = "button";
          copyBtn.addEventListener("click", () => copyToClipboard(activeRow.diff || activeRow.detail));
          btnBar.appendChild(copyBtn);
        }
        dBody.appendChild(btnBar);
      }
      drawer.appendChild(dBody);
      split.appendChild(drawer);
    } else {
      const rail = el(doc, "div", "zcp-collapsed-drawer");
      const expand = el(doc, "button", "zcp-drawer-expand-btn", state.stacked ? "↑" : "←");
      expand.type = "button";
      expand.setAttribute("aria-label", "Expand Source Evidence drawer");
      expand.addEventListener("click", () => {
        state.drawerOpen = true;
        render();
      });
      const vlbl = el(doc, "span", "zcp-drawer-vlabel", `Source Evidence (${shown.length})`);
      vlbl.addEventListener("click", () => {
        state.drawerOpen = true;
        render();
      });
      rail.appendChild(expand);
      rail.appendChild(vlbl);
      split.appendChild(rail);
    }

    host.appendChild(split);
  }

  function renderShieldTab(doc, host, bundle) {
    const scroll = el(doc, "div", "zcp-body-scroll");
    scroll.appendChild(makeTabBanner(doc, "shield"));

    const bar = el(doc, "div", "zcp-card");
    const top = el(doc, "div", "zcp-row-actions");
    const doiCount = bundle?.doiEntries?.length || 0;
    const netBtn = el(doc, "button", "zcp-btn zcp-btn-cta", `Check ${doiCount} DOI(s) via Crossref + OpenAlex`);
    netBtn.type = "button";
    netBtn.addEventListener("click", triggerNetworkShieldCheck);
    const localBtn = el(doc, "button", "zcp-btn", "Run Offline Zotero.Retractions Check");
    localBtn.type = "button";
    localBtn.addEventListener("click", async () => {
      const sel = state.api?.getSelectedItems?.() || [];
      if (!sel.length) {
        setStatus("Select one or more items in Zotero first.", "warn");
        return;
      }
      const res = await state.api.checkItemsShield(sel, { runNetwork: false });
      setStatus(`Offline retraction check complete: ${res.localShield?.summary?.retracted || 0} retracted out of ${sel.length} item(s).`);
    });
    top.appendChild(netBtn);
    top.appendChild(localBtn);
    bar.appendChild(top);
    bar.appendChild(el(doc, "div", "zcp-muted", "Privacy invariant: only bare DOIs leave your device after you confirm the modal. Zero note text, titles, or local paths are transmitted."));
    scroll.appendChild(bar);

    const shieldRows = bundle?.shield?.results || [];
    const wrap = el(doc, "div", "zcp-table-wrap");
    const table = el(doc, "table", "zcp-table");
    const thead = el(doc, "thead");
    const hr = el(doc, "tr");
    for (const h of ["DOI / Key", "Status", "Title", "Notice / Published Upgrade", "Sources"]) hr.appendChild(el(doc, "th", "", h));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el(doc, "tbody");
    if (!shieldRows.length) {
      const tr = el(doc, "tr");
      const td = el(doc, "td", "zcp-empty", "No retraction or preprint records checked yet.");
      td.setAttribute("colspan", "5");
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const s of shieldRows) {
        const tr = el(doc, "tr");
        tr.appendChild(el(doc, "td", "zcp-mono", s.doi || s.itemKey || "-"));
        const stTd = el(doc, "td");
        const pill = el(doc, "span", pillClassForCategory(s.status));
        const dot = el(doc, "span", "zcp-dot");
        dot.style.backgroundColor = dotColorForCategory(s.status);
        pill.appendChild(dot);
        pill.appendChild(doc.createTextNode(s.status));
        stTd.appendChild(pill);
        tr.appendChild(stTd);
        tr.appendChild(el(doc, "td", "", s.title || ""));
        const topFlag = s.flags && s.flags[0];
        const det = topFlag
          ? topFlag.publishedDoi
            ? `Published as ${topFlag.publishedDoi}`
            : topFlag.noticeDoi
            ? `Notice ${topFlag.noticeDoi}${topFlag.date ? " (" + topFlag.date + ")" : ""}`
            : topFlag.detail || ""
          : s.label || "";
        tr.appendChild(el(doc, "td", "", det));
        tr.appendChild(
          el(
            doc,
            "td",
            "zcp-muted zcp-mono",
            Object.entries(s.sources || {})
              .map(([k, v]) => `${k}:${v}`)
              .join(" ")
          )
        );
        tbody.appendChild(tr);
      }
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    scroll.appendChild(wrap);
    host.appendChild(scroll);
  }

  function renderNotesTab(doc, host, bundle) {
    const scroll = el(doc, "div", "zcp-body-scroll");
    scroll.appendChild(makeTabBanner(doc, "notes"));

    const intake = el(doc, "div", "zcp-card");
    intake.appendChild(el(doc, "div", "zcp-field-lbl", `External Draft Input (${state.draftLabel})`));
    const ta = el(doc, "textarea", "zcp-textarea");
    ta.placeholder = "Paste Markdown, plain text, or Word/Google Docs draft text containing citations, quotes, and a ## References section…";
    ta.value = state.draftText;
    ta.addEventListener("input", () => {
      state.draftText = ta.value;
    });
    intake.appendChild(ta);

    const btns = el(doc, "div", "zcp-row-actions");
    const runBtn = el(doc, "button", "zcp-btn zcp-btn-cta", "Run Audit on Draft");
    runBtn.type = "button";
    runBtn.addEventListener("click", async () => {
      if (!state.draftText.trim()) {
        setStatus("Paste draft text or load a .md/.txt file first.", "warn");
        return;
      }
      setStatus("Auditing draft against Zotero library…", "warn");
      state.demoBundle = null;
      const res = await state.api.runAuditForMarkdown(state.draftText, {
        label: state.draftLabel || "Pasted Draft",
        key: `draft:${state.draftLabel || "pasted"}`,
      });
      state.selectedFileFilter = null;
      state.tab = "findings";
      setStatus(`Draft audit complete: score ${res.audit.summary.score}/100.`);
    });
    const loadBtn = el(doc, "button", "zcp-btn", "Load .md / .docx / .odt File…");
    loadBtn.type = "button";
    loadBtn.addEventListener("click", loadDraftFileWithPicker);
    const sampleBtn = el(doc, "button", "zcp-btn", "Load Sample Synthetic Draft");
    sampleBtn.type = "button";
    sampleBtn.addEventListener("click", () => {
      state.draftText = SAMPLE_DRAFT;
      state.draftLabel = "Sample Synthetic Draft";
      render();
    });
    btns.appendChild(runBtn);
    btns.appendChild(loadBtn);
    btns.appendChild(sampleBtn);
    intake.appendChild(btns);
    scroll.appendChild(intake);

    const files = bundle?.audit?.files || [];
    if (files.length) {
      const wrap = el(doc, "div", "zcp-table-wrap");
      const table = el(doc, "table", "zcp-table");
      const thead = el(doc, "thead");
      const hr = el(doc, "tr");
      for (const h of ["Note / File", "Score", "Exact", "Variance", "Wrong Page", "Unverified"]) hr.appendChild(el(doc, "th", "", h));
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = el(doc, "tbody");
      for (const f of files) {
        const tr = el(doc, "tr");
        tr.addEventListener("click", () => {
          state.selectedFileFilter = f.path;
          state.tab = "findings";
          render();
        });
        tr.appendChild(el(doc, "td", "", f.path));
        const sc = f.summary?.score ?? 100;
        const scTd = el(doc, "td");
        scTd.appendChild(el(doc, "span", sc >= 90 ? "zcp-cell-pill is-ok" : sc >= 60 ? "zcp-cell-pill is-outdated" : "zcp-cell-pill is-retracted", `${sc}/100`));
        tr.appendChild(scTd);
        tr.appendChild(el(doc, "td", "zcp-mono", String(f.summary?.exact || 0)));
        tr.appendChild(el(doc, "td", "zcp-mono", String(f.summary?.variance || 0)));
        tr.appendChild(el(doc, "td", "zcp-mono", String(f.summary?.wrongPage || 0)));
        tr.appendChild(el(doc, "td", "zcp-mono", String(f.summary?.unverified || 0)));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      scroll.appendChild(wrap);
    }

    host.appendChild(scroll);
  }

  function renderCertificatesTab(doc, host, bundle) {
    const scroll = el(doc, "div", "zcp-body-scroll");
    scroll.appendChild(makeTabBanner(doc, "certificates"));

    if (!bundle || !bundle.audit) {
      const card = el(doc, "div", "zcp-card");
      card.appendChild(el(doc, "div", "zcp-empty", "Run an audit first to generate Zotero Note, standalone OLED HTML, formula-safe CSV, or Markdown certificates."));
      host.appendChild(card);
      return;
    }

    const slug = state.api.sanitizeFileName(bundle.label || "Provenance_Audit");
    const date = new Date().toISOString().slice(0, 10);
    const grid = el(doc, "div", "zcp-card-grid");

    const addActionCard = (title, desc, btnLabel, cls, onClick) => {
      const c = el(doc, "div", "zcp-card");
      c.appendChild(el(doc, "strong", "", title));
      c.appendChild(el(doc, "div", "zcp-muted", desc));
      const b = el(doc, "button", `zcp-btn ${cls || ""}`, btnLabel);
      b.type = "button";
      b.addEventListener("click", onClick);
      c.appendChild(b);
      grid.appendChild(c);
    };

    addActionCard(
      "Zotero Certificate Note",
      "Saves a #citation-provenance HTML note with true-color dots and clickable zotero://open-pdf/ links into your Provenance Reports collection.",
      "Save Zotero Note",
      "zcp-btn-ok",
      async () => {
        try {
          await state.api.saveCertificateAsZoteroNote(bundle);
          setStatus("Saved #citation-provenance certificate note to Zotero.");
        } catch (e) {
          setStatus(`Failed to save Zotero note: ${e.message || e}`, "error");
        }
      }
    );

    addActionCard(
      "Standalone OLED HTML Report",
      "Single-file #05070a dark-default certificate with Light/Dark/Print support and zero external CDNs.",
      "Export .html",
      "zcp-btn-cta",
      () => saveTextWithPicker(`Provenance Certificate - ${slug} ${date}.html`, state.api.buildStandaloneCertificateHtml(bundle, { title: bundle.label, date }), "HTML (*.html)", "*.html")
    );

    addActionCard(
      "Formula-Safe CSV Export",
      "Spreadsheet-hardened findings matrix matching the Obsidian plugin column schema.",
      "Export .csv",
      "",
      () => saveTextWithPicker(`Provenance Certificate - ${slug} ${date}.csv`, state.api.buildCertificateCsv(bundle), "CSV (*.csv)", "*.csv")
    );

    addActionCard(
      "Markdown Certificate",
      "Portable Markdown report compatible with Obsidian vaults and dissertation appendices.",
      "Export .md",
      "",
      () => saveTextWithPicker(`Provenance Certificate - ${slug} ${date}.md`, state.api.buildCertificateMarkdown(bundle, { note: bundle.label, date }), "Markdown (*.md)", "*.md")
    );

    addActionCard(
      "Tag Write-Back",
      "Applies #citation-provenance and exactly one #provenance-* status tag (replacing prior status tags).",
      "Write #provenance-* Tags",
      "",
      runWriteTags
    );

    const stageBundleInShareKit = async () => {
      try {
        const z = (window.opener && window.opener.Zotero) || (typeof Zotero !== "undefined" ? Zotero : null);
        const pgz =
          (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
          (typeof window !== "undefined" && window.AporiaPipelineGuideZotero) ||
          (z && z.AporiaPipelineGuideZotero);
        const stageFn = z && z.TaxonomyTriage && z.TaxonomyTriage.api && z.TaxonomyTriage.api.stageAssetsInShareKit;
        if ((!pgz || typeof pgz.stageZoteroShareKitAssets !== "function") && typeof stageFn !== "function") {
          setStatus("Share Kit Cart runtime unavailable.", "warn");
          return;
        }
        let rawMd = state.api.buildCertificateMarkdown(bundle, { note: bundle.label, date });
        let rawCsv = state.api.buildCertificateCsv(bundle);
        if (typeof state.api.scrubCertificateTextForIrbFailClosed === "function") {
          rawMd = await state.api.scrubCertificateTextForIrbFailClosed(rawMd);
          rawCsv = await state.api.scrubCertificateTextForIrbFailClosed(rawCsv);
        }
        const payload = [
          {
            id: `ext_prov_md_${slug}_${date}`,
            title: `Provenance Certificate (.md) — ${bundle.label || slug}`,
            fileName: `Provenance_Certificate_${slug}_${date}.md`,
            ext: ".md",
            stageId: "l4",
            sourceLabel: "Citation Provenance",
            content: rawMd,
            tags: ["#citation-provenance", "#provenance-certificate"],
          },
          {
            id: `ext_prov_csv_${slug}_${date}`,
            title: `Provenance Matrix (.csv) — ${bundle.label || slug}`,
            fileName: `Provenance_Certificate_${slug}_${date}.csv`,
            ext: ".csv",
            stageId: "l4",
            sourceLabel: "Citation Provenance",
            content: rawCsv,
            tags: ["#citation-provenance", "#provenance-certificate"],
          },
        ];
        if (pgz && typeof pgz.stageZoteroShareKitAssets === "function") {
          await pgz.stageZoteroShareKitAssets(window, payload, {
            stageId: "l4",
            sourceLabel: "Citation Provenance",
            openShareTab: false,
          });
        } else {
          await stageFn(payload, { parentWin: window, openShareTab: false });
        }
        setStatus("🎁 Staged .md and .csv Provenance Certificates in 🛒 Colleague Share Kit.");
      } catch (e) {
        setStatus(`Share Kit staging failed: ${e.message || e}`, "error");
      }
    };

    {
      const shareCard = el(doc, "div", "zcp-card");
      shareCard.appendChild(el(doc, "strong", "", "Colleague Share Kit Cart"));
      shareCard.appendChild(
        el(
          doc,
          "div",
          "zcp-muted",
          "Stages privacy-scrubbed Markdown (.md) and formula-safe CSV (.csv) Provenance Certificates directly into Command Center → Share & Diff."
        )
      );
      const shareRow = el(doc, "div", "zcp-row-actions");
      const shareBtn = el(doc, "button", "zcp-btn zcp-btn-cta", "🎁 + Share Kit");
      shareBtn.type = "button";
      const pgzShare =
        (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
        (typeof window !== "undefined" && window.AporiaPipelineGuideZotero) ||
        null;
      const skSpec = getActiveBundleShareKitSpec();
      if (pgzShare && typeof pgzShare.bindZoteroShareKitToggle === "function") {
        pgzShare.bindZoteroShareKitToggle(doc, shareBtn, {
          labelIdle: "🎁 + Share Kit",
          labelLoaded: "✓ Share Kit",
          matchItem: skSpec.matchItem,
          buildAssets: skSpec.buildAssets,
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance",
          stageId: "l4",
          onToggled: (loaded) => {
            setStatus(
              loaded
                ? "🎁 Staged .md and .csv Provenance Certificates in 🛒 Colleague Share Kit."
                : "Removed Provenance Certificates from Colleague Share Kit."
            );
          },
        });
      } else {
        shareBtn.addEventListener("click", stageBundleInShareKit);
      }
      shareRow.appendChild(shareBtn);
      shareCard.appendChild(shareRow);
      grid.appendChild(shareCard);
    }

    scroll.appendChild(grid);

    const prevCard = el(doc, "div", "zcp-card");
    const prevHead = el(doc, "div", "zcp-row-actions");
    prevHead.style.justifyContent = "space-between";
    prevHead.appendChild(el(doc, "div", "zcp-field-lbl", "Markdown Certificate Preview"));
    const md = state.api.buildCertificateMarkdown(bundle, { note: bundle.label, date });
    const copyMd = el(doc, "button", "zcp-mini-btn", "Copy Markdown");
    copyMd.type = "button";
    copyMd.addEventListener("click", () => copyToClipboard(md));
    prevHead.appendChild(copyMd);
    prevCard.appendChild(prevHead);
    prevCard.appendChild(el(doc, "pre", "zcp-pre", md));
    scroll.appendChild(prevCard);
    host.appendChild(scroll);
  }

  function renderModal(doc, root) {
    if (!state.modal) return;
    const m = state.modal;
    const closeAndResolve = (val) => {
      const done = m.resolve;
      state.modal = null;
      render();
      done(val);
    };
    const overlay = el(doc, "div", "zcp-modal-overlay");
    const card = el(doc, "div", "zcp-modal-card");
    const mHead = el(doc, "div", "aa-pipe-head aa-uhead is-modal zcp-modal-uhead");
    mHead.setAttribute("data-aa-tone", "provenance");
    mHead.setAttribute("data-aa-theme", state.theme);

    const logoCol = el(doc, "div", "aa-logo-stage-col aa-uhead-logo-col");
    const logoHost = el(doc, "div", "aa-pipe-logo aa-uhead-bento");
    const isLightModal = state.theme === "light";
    const modalBentoMarkup =
      state.api?.renderProvenanceLogoBentoSvg?.(state.theme) ||
      [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 46" width="76" height="46" role="img" aria-label="Citation Provenance logo">`,
        `<rect x="0.5" y="0.5" width="75" height="45" rx="10" fill="${isLightModal ? "#f8fafc" : "#0b101b"}" stroke="${isLightModal ? "#cbd5e1" : "#24324a"}" stroke-width="1"/>`,
        `<rect x="5" y="5" width="28" height="36" rx="7" fill="${isLightModal ? "#f59e0b" : "#d97706"}"/>`,
        `<path d="M19 11 L26 14.5 V22.5 C26 27.5 22.8 31.4 19 33.2 C15.2 31.4 12 27.5 12 22.5 V14.5 Z" fill="#ffffff" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.5"/>`,
        `<path d="M15.8 22.2 L18.1 24.6 L22.5 19.6" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<rect x="40" y="5" width="31" height="18" rx="4.5" fill="${isLightModal ? "#ffffff" : "#111827"}" stroke="${isLightModal ? "#b45309" : "#fbbf24"}" stroke-opacity="0.55"/>`,
        `<rect x="44" y="10" width="16" height="2.8" rx="1.4" fill="${isLightModal ? "#b45309" : "#fbbf24"}"/>`,
        `<rect x="44" y="15.5" width="21" height="2.8" rx="1.4" fill="${isLightModal ? "#059669" : "#34d399"}"/>`,
        `<rect x="40" y="27" width="31" height="14" rx="4.5" fill="${isLightModal ? "#ffffff" : "#111827"}" stroke="${isLightModal ? "#059669" : "#34d399"}" stroke-opacity="0.5"/>`,
        `<circle cx="65" cy="34" r="2.6" fill="${isLightModal ? "#059669" : "#34d399"}"/>`,
        `</svg>`,
      ].join("");
    appendSafeSvg(logoHost, modalBentoMarkup);
    logoCol.appendChild(logoHost);

    const pgz =
      (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
      (typeof window !== "undefined" && window.AporiaPipelineGuideZotero) ||
      null;
    if (pgz && typeof pgz.appendStagePill === "function") {
      pgz.appendStagePill(doc, logoCol, "l4", { micro: true });
    }
    mHead.appendChild(logoCol);

    const headCopy = el(doc, "div", "aa-pipe-head-copy aa-uhead-stack");
    const titleRow = el(doc, "div", "aa-uhead-title-row");
    titleRow.appendChild(el(doc, "h2", "aa-pipe-title aa-uhead-title zcp-modal-title", m.title || "Confirm Bare-DOI Retraction Check"));
    headCopy.appendChild(titleRow);
    headCopy.appendChild(el(doc, "div", "aa-pipe-sub aa-uhead-sub", "Opt-in Crossref & OpenAlex DOI verification (zero manuscript prose transmitted)"));
    mHead.appendChild(headCopy);

    const mRight = el(doc, "div", "aa-uhead-right zcp-modal-head-right");
    if (pgz && typeof pgz.createBetaBadge === "function") {
      mRight.appendChild(
        pgz.createBetaBadge(doc, {
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: m.title || "Citation Provenance",
        })
      );
    }
    if (pgz && typeof pgz.createCaptureCartButton === "function") {
      mRight.appendChild(
        pgz.createCaptureCartButton(doc, {
          compact: true,
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: m.title || "Citation Provenance",
        })
      );
    }
    if (pgz && typeof pgz.createDoctorIconButton === "function") {
      mRight.appendChild(
        pgz.createDoctorIconButton(doc, {
          compact: true,
          skipCart: true,
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: m.title || "Citation Provenance",
        })
      );
    }
    if (pgz && typeof pgz.createGuideIconButton === "function" && typeof pgz.openStudioGuideDialog === "function") {
      mRight.appendChild(
        pgz.createGuideIconButton(doc, {
          compact: true,
          title: "Open Citation Provenance Retraction Shield Guide",
          onClick: () => {
            pgz.openStudioGuideDialog(doc, "citation-provenance", { initialTab: "retraction-loop" });
          },
        })
      );
    }
    const orbBtn = el(doc, "button", "aa-sguide-orb-btn zcp-modal-orb-btn");
    orbBtn.type = "button";
    orbBtn.setAttribute("title", "Aporia Atelier — Click for Suite Cockpit & Plugins");
    orbBtn.setAttribute("aria-label", "Aporia Atelier");
    appendSafeSvg(
      orbBtn,
      [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="16" height="16" aria-hidden="true">`,
        `<path d="M 19.8 4.2 A 11.4 11.4 0 1 0 23.8 8.2" fill="none" stroke="${isLightModal ? "#4F46E5" : "#6366F1"}" stroke-width="1.75" stroke-linecap="round"/>`,
        `<circle cx="22.3" cy="5.7" r="1.5" fill="${isLightModal ? "#7C3AED" : "#A78BFA"}"/>`,
        `<path d="M 8.6 20.4 L 14 7.0 L 19.4 20.4" fill="none" stroke="${isLightModal ? "#6D28D9" : "#8B5CF6"}" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<line x1="10.6" y1="15.8" x2="17.4" y2="15.8" stroke="${isLightModal ? "#5B21B6" : "#7C3AED"}" stroke-width="1.45" stroke-linecap="round"/>`,
        `<circle cx="14" cy="15.8" r="1.75" fill="${isLightModal ? "#5B21B6" : "#7C3AED"}" stroke="${isLightModal ? "#DDD6FE" : "#C4B5FD"}" stroke-width="0.9"/>`,
        `</svg>`,
      ].join("")
    );
    orbBtn.addEventListener("click", (ev) => {
      if (pgz && typeof pgz.handleZoteroAporiaOrbActivation === "function") {
        pgz.handleZoteroAporiaOrbActivation(window, doc, orbBtn, ev);
      }
    });
    mRight.appendChild(orbBtn);

    const closeX = el(doc, "button", "aa-zpipe-close", "×");
    closeX.type = "button";
    closeX.setAttribute("title", "Close dialog (Esc)");
    closeX.setAttribute("aria-label", "Close dialog (Esc)");
    closeX.addEventListener("click", () => closeAndResolve(false));
    mRight.appendChild(closeX);

    mHead.appendChild(mRight);
    card.appendChild(mHead);
    card.appendChild(
      el(
        doc,
        "p",
        "",
        `Send ${m.doiCount} bare DOI(s) to ${m.hosts.join(" and ")}${m.mailto ? ` (mailto: ${m.mailto})` : ""}?`
      )
    );
    card.appendChild(
      el(
        doc,
        "div",
        "zcp-muted",
        "Only bare DOIs are transmitted. Zero note text, titles, quotes, or local file paths leave your computer."
      )
    );
    const acts = el(doc, "div", "zcp-modal-actions");
    const cancel = el(doc, "button", "zcp-btn", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => closeAndResolve(false));
    const ok = el(doc, "button", "zcp-btn zcp-btn-cta", `Check ${m.doiCount} DOI(s)`);
    ok.type = "button";
    ok.addEventListener("click", () => closeAndResolve(true));
    acts.appendChild(cancel);
    acts.appendChild(ok);
    card.appendChild(acts);
    overlay.appendChild(card);
    root.appendChild(overlay);
  }

  function render() {
    const root = document.getElementById("zcp-root");
    if (!root) return;
    const doc = root.ownerDocument || document;
    root.setAttribute("data-theme", state.theme);
    doc.documentElement.setAttribute("data-theme", state.theme);
    doc.documentElement.style.background = state.theme === "light" ? "#f8fafc" : "#05070a";
    doc.documentElement.style.colorScheme = state.theme;
    clearNode(root);

    const bundle = getActiveBundle();

    // Header bar
    const header = el(doc, "header", "zcp-header");
    const brand = el(doc, "div", "zcp-brand");
    const logoHost = el(doc, "div", "zcp-logo-host");
    const fallbackBentoSvg = (theme) => {
      const isLight = theme === "light";
      const bg = isLight ? "#f8fafc" : "#0b101b";
      const cell = isLight ? "#ffffff" : "#111827";
      const stroke = isLight ? "#cbd5e1" : "#24324a";
      const amber = isLight ? "#b45309" : "#fbbf24";
      const ok = isLight ? "#059669" : "#34d399";
      const hubTop = isLight ? "#f59e0b" : "#fbbf24";
      const hubBot = isLight ? "#92400e" : "#b45309";
      return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 46" width="76" height="46" role="img" aria-label="Citation Provenance logo">`,
        `<defs><linearGradient id="zcp-fb-hub" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hubTop}"/><stop offset="1" stop-color="${hubBot}"/></linearGradient></defs>`,
        `<rect x="0.5" y="0.5" width="75" height="45" rx="10" fill="${bg}" stroke="${stroke}" stroke-width="1"/>`,
        `<rect x="5" y="5" width="28" height="36" rx="7" fill="url(#zcp-fb-hub)"/>`,
        `<path d="M19 11 L26 14.5 V22.5 C26 27.5 22.8 31.4 19 33.2 C15.2 31.4 12 27.5 12 22.5 V14.5 Z" fill="#ffffff" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.5"/>`,
        `<path d="M15.8 22.2 L18.1 24.6 L22.5 19.6" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<rect x="40" y="5" width="31" height="18" rx="4.5" fill="${cell}" stroke="${amber}" stroke-opacity="0.55"/>`,
        `<rect x="44" y="10" width="16" height="2.8" rx="1.4" fill="${amber}"/>`,
        `<rect x="44" y="15.5" width="21" height="2.8" rx="1.4" fill="${ok}"/>`,
        `<rect x="40" y="27" width="31" height="14" rx="4.5" fill="${cell}" stroke="${ok}" stroke-opacity="0.5"/>`,
        `<circle cx="65" cy="34" r="2.6" fill="${ok}"/>`,
        `</svg>`,
      ].join("");
    };
    appendSafeSvg(logoHost, state.api?.renderProvenanceLogoBentoSvg?.(state.theme) || fallbackBentoSvg(state.theme));
    logoHost.classList.add("aa-uhead-bento");
    brand.classList.add("aa-uhead", "is-workspace");
    brand.setAttribute("data-aa-tone", "provenance");
    brand.appendChild(logoHost);
    const titleEl = el(doc, "h1", "zcp-title aa-zws-title aa-uhead-title", "Citation Provenance");
    brand.appendChild(titleEl);
    if (window.AporiaPipelineGuideZotero) {
      if (typeof window.AporiaPipelineGuideZotero.recordZoteroWorkspaceNav === "function") {
        const curTab = state.tab;
        window.AporiaPipelineGuideZotero.recordZoteroWorkspaceNav(doc, `tab:${curTab}`, () => {
          state.tab = curTab;
          render();
        });
      }
      if (typeof window.AporiaPipelineGuideZotero.bindF4DoctorShortcut === "function") {
        window.AporiaPipelineGuideZotero.bindF4DoctorShortcut(doc, {
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance (Zotero)",
        });
      }
      window.AporiaPipelineGuideZotero.stackWorkspaceTitleAndStagePill(doc, titleEl, "l4", {
        tone: "provenance",
        selfTarget: "citation-provenance",
        showWorkspaceRow: true,
      });
    }
    header.appendChild(brand);

    const actions = el(doc, "div", "zcp-actions");
    const btnAudit = el(doc, "button", "zcp-btn zcp-btn-cta", "Audit Selected Note");
    btnAudit.type = "button";
    btnAudit.addEventListener("click", runAuditSelected);
    const btnDraft = el(doc, "button", "zcp-btn", "📄 Draft / .docx / .odt…");
    btnDraft.type = "button";
    btnDraft.setAttribute("title", "Audit pasted Markdown or load a local Word (.docx) or LibreOffice (.odt) manuscript");
    btnDraft.addEventListener("click", () => {
      state.tab = "notes";
      render();
    });
    const btnShareKit = el(doc, "button", "zcp-btn zcp-btn-with-ico", "🎁 + Share Kit");
    btnShareKit.type = "button";
    {
      const pgzHdrShare =
        (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
        (typeof window !== "undefined" && window.AporiaPipelineGuideZotero) ||
        null;
      const skSpec = getActiveBundleShareKitSpec();
      if (pgzHdrShare && typeof pgzHdrShare.bindZoteroShareKitToggle === "function") {
        pgzHdrShare.bindZoteroShareKitToggle(doc, btnShareKit, {
          labelIdle: "🎁 + Share Kit",
          labelLoaded: "✓ Share Kit",
          tipIdle: "Export .md and .csv Provenance Certificates and stage directly into the Colleague Share Kit Cart",
          tipLoaded: "Provenance Certificates staged in Colleague Share Kit — click again to unload",
          matchItem: skSpec.matchItem,
          buildAssets: skSpec.buildAssets,
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance",
          stageId: "l4",
          onToggled: (loaded) => {
            if (loaded) setStatus("🎁 Staged .md and .csv Provenance Certificates in 🛒 Colleague Share Kit.");
            else setStatus("Removed Provenance Certificates from Colleague Share Kit.");
          },
        });
      } else {
        btnShareKit.setAttribute("aria-pressed", "false");
        btnShareKit.addEventListener("click", async () => {
          const assets = await skSpec.buildAssets();
          if (assets.length) setStatus("🎁 Prepared .md and .csv Provenance Certificates for Share Kit.");
        });
      }
    }
    const btnDemo = el(doc, "button", "zcp-btn", state.demoBundle ? "Exit Demo" : "🧪 Demo Audit");
    btnDemo.type = "button";
    btnDemo.setAttribute("title", state.demoBundle ? "Exit the in-memory sample audit" : "Run a 100% offline in-memory 5-citation sample audit");
    btnDemo.addEventListener("click", () => {
      if (state.demoBundle) exitDemoAudit();
      else runDemoAudit();
    });
    const btnShield = el(doc, "button", "zcp-btn", "Check Retractions");
    btnShield.type = "button";
    btnShield.addEventListener("click", () => {
      state.tab = "shield";
      render();
    });
    const btnPrefs = el(doc, "button", "zcp-btn", "Settings");
    btnPrefs.type = "button";
    btnPrefs.addEventListener("click", () => state.api?.openPreferencesPane?.());
    const openProvenanceStudioGuide = () => {
      if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openStudioGuideDialog === "function") {
        const tabMap = {
          findings: "verbatim-cascade",
          quotes: "verbatim-cascade",
          notes: "docx-formats",
          shield: "retraction-loop",
          certificate: "certificates-print",
        };
        AporiaPipelineGuideZotero.openStudioGuideDialog(doc, "citation-provenance", {
          initialTab: tabMap[state.tab] || state.tab || "verbatim-cascade",
          actions: [
            {
              label: "🧪 Try Demo Audit",
              accent: true,
              closeOnClick: true,
              onClick: () => runDemoAudit(),
            },
            {
              label: "Paste Draft / .docx / .odt",
              closeOnClick: true,
              onClick: () => {
                state.tab = "notes";
                render();
              },
            },
          ],
        });
        return;
      }
      state.showGuide = !state.showGuide;
      render();
    };
    const btnGuide = (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero.createGuideIconButton)
      ? AporiaPipelineGuideZotero.createGuideIconButton(doc, {
          active: Boolean(state.showGuide),
          title: "Open Citation Provenance — 5-Tab Pre-Submission Visual Guide",
          onClick: openProvenanceStudioGuide,
        })
      : el(doc, "button", `aa-guide-icon-btn${state.showGuide ? " is-active" : ""}`, "?");
    if (typeof AporiaPipelineGuideZotero === "undefined" || !AporiaPipelineGuideZotero.createGuideIconButton) {
      btnGuide.type = "button";
      btnGuide.setAttribute("title", "Open Citation Provenance — 5-Tab Visual Guide");
      btnGuide.addEventListener("click", openProvenanceStudioGuide);
    }

    actions.appendChild(btnAudit);
    actions.appendChild(btnDraft);
    actions.appendChild(btnDemo);
    actions.appendChild(btnShield);
    actions.appendChild(btnShareKit);
    actions.appendChild(btnPrefs);

    const openAuditCc = () => {
      try {
        const z = (window.opener && window.opener.Zotero) || (typeof Zotero !== "undefined" ? Zotero : null);
        const cc = z && z.TaxonomyTriage && z.TaxonomyTriage.api && z.TaxonomyTriage.api.openCommandCenterWindow;
        if (typeof cc === "function") {
          cc({ parentWin: window, tab: "objectives" });
          return;
        }
      } catch (_) {}
      state.showGuide = !state.showGuide;
      render();
    };
    const brandPair = el(doc, "span", "zcp-brand-right");
    brandPair.style.display = "inline-flex";
    brandPair.style.flexWrap = "nowrap";
    brandPair.style.alignItems = "center";
    brandPair.style.gap = "6px";
    brandPair.style.marginLeft = "auto";
    brandPair.style.flexShrink = "0";
    if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.createBetaBadge === "function") {
      brandPair.appendChild(AporiaPipelineGuideZotero.createBetaBadge(doc, {
        stageId: "l4",
        sourcePluginId: "zotero-citation-provenance@asstrole",
        sourcePluginName: "Citation Provenance (Zotero)",
      }));
    }
    if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.createCaptureCartButton === "function") {
      brandPair.appendChild(AporiaPipelineGuideZotero.createCaptureCartButton(doc));
    }
    if (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero.createDoctorIconButton) {
      brandPair.appendChild(AporiaPipelineGuideZotero.createDoctorIconButton(doc, {
        stageId: "l4",
        sourcePluginId: "zotero-citation-provenance@asstrole",
        sourcePluginName: "Citation Provenance (Zotero)",
      }));
    }
    brandPair.appendChild(btnGuide);
    const aaSeal = el(doc, "button", "zcp-aa-corner-seal");
    aaSeal.setAttribute("type", "button");
    aaSeal.setAttribute("title", "Aporia Atelier — Open Command Center");
    const aaSealImg = el(doc, "img");
    aaSealImg.setAttribute("src", "chrome://citation-provenance/content/icons/aporia-atelier.svg");
    aaSealImg.setAttribute("width", "22");
    aaSealImg.setAttribute("height", "22");
    aaSealImg.setAttribute("alt", "");
    aaSeal.appendChild(aaSealImg);
    aaSeal.addEventListener("click", openAuditCc);
    brandPair.appendChild(aaSeal);

    const headerTop = el(doc, "div", "zcp-header-top");
    if (brand.parentNode === header) header.removeChild(brand);
    headerTop.appendChild(brand);
    headerTop.appendChild(brandPair);
    header.appendChild(headerTop);
    header.appendChild(actions);
    root.appendChild(header);

    if (state.showGuide) {
      const gCard = el(doc, "div", "zcp-card");
      gCard.appendChild(el(doc, "div", "zcp-field-lbl", "Citation Provenance — 60-Second Pre-Submission Guide"));
      gCard.appendChild(
        el(
          doc,
          "div",
          "zcp-muted",
          "1) Select any Zotero note or item and click Audit Selected Note — or click Paste Draft / File… to load a Markdown (.md), Word (.docx), or LibreOffice (.odt) thesis chapter with embedded Zotero CSL_CITATION fields. 2) Filter findings across Unverified, Page Mismatch, No Page # (APA locator check), Retractions, and Missing/Orphan References. 3) Run Check Retractions (bare DOIs only) and export a signed Markdown, HTML, CSV, or Zotero Note Provenance Certificate."
        )
      );
      root.appendChild(gCard);
    }

    if (state.demoBundle) {
      const demoBanner = el(doc, "div", "zcp-demo-banner");
      demoBanner.appendChild(
        el(
          doc,
          "span",
          "",
          "🧪 Demo Mode Active · 5 synthetic citations (in-memory · exact match, inline diff variance, wrong page, unverified quote, missing/orphan refs & retracted DOI — zero library changes)"
        )
      );
      const exitBtn = el(doc, "button", "zcp-mini-btn zcp-demo-exit-btn", "Exit Demo");
      exitBtn.type = "button";
      exitBtn.addEventListener("click", exitDemoAudit);
      demoBanner.appendChild(exitBtn);
      root.appendChild(demoBanner);
    }

    if (state.statusMsg) {
      const banner = el(doc, "div", "zcp-status-banner" + (state.statusKind === "warn" ? " is-warn" : state.statusKind === "error" ? " is-error" : ""));
      banner.appendChild(el(doc, "span", "", state.statusMsg));
      const dismiss = el(doc, "button", "zcp-mini-btn", "×");
      dismiss.type = "button";
      dismiss.addEventListener("click", () => {
        state.statusMsg = "";
        render();
      });
      banner.appendChild(dismiss);
      root.appendChild(banner);
    }

    // Recessed tab tray
    const navRow = el(doc, "div", "zcp-nav-row");
    const tabs = el(doc, "div", "zcp-tabs");
    for (const [id, meta] of Object.entries(TAB_META)) {
      const tb = el(doc, "button", "zcp-tab-btn" + (state.tab === id ? " is-active" : ""), meta.label);
      tb.type = "button";
      tb.addEventListener("click", () => {
        state.tab = id;
        render();
      });
      tabs.appendChild(tb);
    }
    navRow.appendChild(tabs);
    const cacheStats = state.api?.getCacheStats?.();
    if (cacheStats) {
      navRow.appendChild(el(doc, "span", "zcp-muted zcp-mono", `LRU ${cacheStats.sourceEntries}/24 · Cached DOIs ${cacheStats.shieldDois}`));
    }
    root.appendChild(navRow);

    if (state.tab === "shield") renderShieldTab(doc, root, bundle);
    else if (state.tab === "notes") renderNotesTab(doc, root, bundle);
    else if (state.tab === "certificates") renderCertificatesTab(doc, root, bundle);
    else renderFindingsTab(doc, root, bundle);

    renderModal(doc, root);
  }

  async function launchIncomingDraftAudit(draftText, draftLabel) {
    const clean = typeof draftText === "string" ? draftText : "";
    if (!clean.trim()) return;
    state.draftText = clean;
    state.draftLabel = String(draftLabel || "Evidence Loom Draft");
    state.demoBundle = null;
    state.selectedFileFilter = null;
    state.selectedRowId = null;
    state.tab = "findings";
    if (!state.api || typeof state.api.runAuditForMarkdown !== "function") {
      render();
      return;
    }
    setStatus(`Auditing "${state.draftLabel}" against Zotero library…`, "warn");
    try {
      const res = await state.api.runAuditForMarkdown(state.draftText, {
        label: state.draftLabel,
        key: `draft:${state.draftLabel}`,
      });
      state.selectedFileFilter = null;
      state.tab = "findings";
      if (res && res.audit && res.audit.summary) {
        setStatus(`Draft audit complete (${state.draftLabel}): score ${res.audit.summary.score}/100.`);
      }
      render();
    } catch (e) {
      setStatus(`Draft audit failed: ${e.message || e}`, "error");
      render();
    }
  }

  window.CitationProvenanceUI = {
    init() {
      const io = window.arguments && window.arguments[0] ? window.arguments[0] : {};
      const zFallback = io.Zotero || (window.opener && window.opener.Zotero) || (typeof Zotero !== "undefined" ? Zotero : null);
      if (!io.Zotero && zFallback) io.Zotero = zFallback;
      state.io = io;
      state.api = io.api || (zFallback && zFallback.CitationProvenance && zFallback.CitationProvenance.api) || null;
      state.core = io.core || (typeof CitationProvenanceCore !== "undefined" ? CitationProvenanceCore : null);
      const savedWinTheme = String(state.api?.getPref?.("window.theme", "auto") || "auto");
      if (savedWinTheme.startsWith("user:")) {
        try {
          state.api?.setPref?.("window.theme", "auto");
        } catch (_) {}
      }
      if (document && document.documentElement) {
        document.documentElement.removeAttribute("data-user-theme");
      }
      state.theme = detectInitialProvenanceTheme();
      const applyTheme = (nextTheme) => {
        if (document && document.documentElement) {
          document.documentElement.removeAttribute("data-user-theme");
        }
        const resolved = nextTheme === "light" || nextTheme === "dark" ? nextTheme : detectInitialProvenanceTheme();
        if (state.theme !== resolved) {
          state.theme = resolved;
          render();
        }
      };
      if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.bindZoteroThemeWatcher === "function") {
        state.unsubTheme = AporiaPipelineGuideZotero.bindZoteroThemeWatcher(document, applyTheme, null, { persistent: true });
      } else {
        try {
          if (window.matchMedia) {
            const mq = window.matchMedia("(prefers-color-scheme: light)");
            const onMq = () => applyTheme(detectInitialProvenanceTheme());
            if (typeof mq.addEventListener === "function") mq.addEventListener("change", onMq);
          }
        } catch (_) {}
      }
      if (io.initialTab && TAB_META[io.initialTab]) state.tab = io.initialTab;
      const launchGuideOnInit = Boolean(io.initialShowGuide);
      if (launchGuideOnInit && (typeof AporiaPipelineGuideZotero === "undefined" || typeof AporiaPipelineGuideZotero.openStudioGuideDialog !== "function")) {
        state.showGuide = true;
      }
      if (state.api?.onStateChange) {
        state.unsubState = state.api.onStateChange(() => render());
      }
      if (!window._zcpHotkeysBound) {
        window._zcpHotkeysBound = true;
        const tabKeys = Object.keys(TAB_META);
        window.addEventListener("keydown", (ev) => {
          if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey) {
            const idx = parseInt(String(ev.key || ""), 10);
            if (idx >= 1 && idx <= tabKeys.length) {
              ev.preventDefault();
              state.tab = tabKeys[idx - 1];
              render();
            }
          }
        });
      }
      render();
      if (launchGuideOnInit && typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openStudioGuideDialog === "function") {
        AporiaPipelineGuideZotero.openStudioGuideDialog(document, "citation-provenance", {
          actions: [
            {
              label: "🧪 Try Demo Audit",
              accent: true,
              closeOnClick: true,
              onClick: () => runDemoAudit(),
            },
          ],
        });
      }
      if (io.initialOpenDoctor && typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openSuiteDoctorDialog === "function") {
        AporiaPipelineGuideZotero.openSuiteDoctorDialog(document, {
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance (Zotero)",
          activeTab: state.tab,
        });
      }
      if (typeof io.initialDraftText === "string" && io.initialDraftText.trim()) {
        void launchIncomingDraftAudit(io.initialDraftText, io.initialDraftLabel);
      }
    },
    applyLaunchOptions(opts = {}) {
      if (opts.tab && TAB_META[opts.tab]) state.tab = opts.tab;
      if (opts.showGuide && (typeof AporiaPipelineGuideZotero === "undefined" || typeof AporiaPipelineGuideZotero.openStudioGuideDialog !== "function")) {
        state.showGuide = true;
      }
      render();
      if (typeof opts.draftText === "string" && opts.draftText.trim()) {
        void launchIncomingDraftAudit(opts.draftText, opts.draftLabel);
      }
      if (opts.showGuide && typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openStudioGuideDialog === "function") {
        AporiaPipelineGuideZotero.openStudioGuideDialog(document, "citation-provenance", {
          actions: [
            {
              label: "🧪 Try Demo Audit",
              accent: true,
              closeOnClick: true,
              onClick: () => runDemoAudit(),
            },
          ],
        });
      }
      if (opts.openDoctor && typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openSuiteDoctorDialog === "function") {
        AporiaPipelineGuideZotero.openSuiteDoctorDialog(document, {
          stageId: "l4",
          sourcePluginId: "zotero-citation-provenance@asstrole",
          sourcePluginName: "Citation Provenance (Zotero)",
          activeTab: state.tab,
        });
      }
    },
    setTab(tabId) {
      if (TAB_META[tabId]) state.tab = tabId;
    },
    confirmNetworkRequest,
    render,
    cleanup() {
      if (typeof state.unsubState === "function") {
        try {
          state.unsubState();
        } catch (_) {}
        state.unsubState = null;
      }
    },
  };
})();
