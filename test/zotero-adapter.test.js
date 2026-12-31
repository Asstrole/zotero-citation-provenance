"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../addon/content/provenance-core.js");
const adapter = require("../addon/content/zotero-provenance.js");

const ROOT = path.resolve(__dirname, "..");

function makeMockItem(spec) {
  const tags = (spec.tags || []).map((t) => (typeof t === "string" ? { tag: t } : t));
  return {
    id: spec.id,
    key: spec.key,
    libraryID: spec.libraryID || 1,
    itemType: spec.itemType || "journalArticle",
    parentItemID: spec.parentItemID || null,
    deleted: Boolean(spec.deleted),
    attachmentContentType: spec.attachmentContentType || "",
    attachmentFilename: spec.attachmentFilename || "",
    dateModified: spec.dateModified || "2026-01-01 00:00:00",
    mtime: spec.mtime,
    _fields: spec.fields || {},
    _creators: spec.creators || [],
    _tags: tags,
    _attachments: spec.attachments || [],
    _notes: spec.notes || [],
    _annotations: spec.annotations || [],
    _noteHtml: spec.noteHtml || "",
    _collections: [],
    _savedCount: 0,
    getField(name) {
      if (name === "citationKey" && spec.throwOnCitationKey) {
        throw new Error("Invalid field citationKey");
      }
      return this._fields[name] != null ? this._fields[name] : "";
    },
    getCreators() { return this._creators; },
    getTags() { return this._tags.slice(); },
    addTag(t) {
      if (!this._tags.some((x) => x.tag === t)) this._tags.push({ tag: t });
    },
    removeTag(t) {
      const idx = this._tags.findIndex((x) => x.tag === t);
      if (idx >= 0) this._tags.splice(idx, 1);
    },
    addToCollection(id) { this._collections.push(id); },
    getAttachments() { return this._attachments; },
    getNotes() { return this._notes; },
    getAnnotations() { return this._annotations; },
    getNote() { return this._noteHtml; },
    setNote(h) { this._noteHtml = h; },
    isPDFAttachment() { return /pdf/i.test(this.attachmentContentType); },
    isRegularItem() { return this.itemType !== "note" && this.itemType !== "attachment" && this.itemType !== "annotation"; },
    isNote() { return this.itemType === "note"; },
    async saveTx() { this._savedCount++; },
  };
}

function makeMockZotero(opts = {}) {
  const prefs = Object.assign({}, opts.prefs || {});
  const itemsById = new Map();
  const libs = new Map([
    [1, { libraryID: 1, libraryType: "user", editable: true }],
    [7, { libraryID: 7, libraryType: "group", groupID: 54321, editable: true }],
    [8, { libraryID: 8, libraryType: "group", groupID: 99999, editable: true }],
  ]);
  const collections = [];
  const createdNotes = [];
  const readerCalls = [];
  const menuCalls = [];
  const paneCalls = [];
  const httpCalls = [];
  const retractedIds = new Set(opts.retractedIds || []);

  const registerItem = (it) => {
    itemsById.set(it.id, it);
    return it;
  };
  for (const it of opts.items || []) registerItem(it);

  const zotero = {
    debug() {},
    logError() {},
    Prefs: {
      get(k) { return prefs[k]; },
      set(k, v) { prefs[k] = v; },
    },
    Libraries: {
      userLibraryID: 1,
      get(id) { return libs.get(Number(id)) || null; },
      getAll() { return [...libs.values()]; },
    },
    Groups: {
      getGroupIDFromLibraryID(lid) {
        const l = libs.get(Number(lid));
        return l && l.groupID ? Number(l.groupID) : null;
      },
      getLibraryIDFromGroupID(gid) {
        for (const l of libs.values()) {
          if (l.groupID && Number(l.groupID) === Number(gid)) return l.libraryID;
        }
        return null;
      },
    },
    Items: {
      async getAsync(idOrIds) {
        if (Array.isArray(idOrIds)) return idOrIds.map((id) => itemsById.get(id)).filter(Boolean);
        return itemsById.get(idOrIds) || null;
      },
      get(id) { return itemsById.get(id) || null; },
      async getAll(lid) {
        return [...itemsById.values()].filter((it) => Number(it.libraryID) === Number(lid));
      },
      async selectItem(id) { zotero._lastSelected = id; },
    },
    Item: function (type) {
      const n = makeMockItem({ id: 9000 + createdNotes.length, key: `CERT${String(createdNotes.length).padStart(4, "0")}`, itemType: type });
      createdNotes.push(n);
      return n;
    },
    Collections: {
      getByLibrary(lid) { return collections.filter((c) => c.libraryID === lid); },
    },
    Collection: function () {
      const col = { id: 500 + collections.length, libraryID: 1, name: "", async saveTx() { collections.push(col); } };
      return col;
    },
    BetterBibTeX: {
      KeyManager: {
        get(id) { return opts.bbtKeys && opts.bbtKeys[id] ? { citationKey: opts.bbtKeys[id] } : null; },
      },
    },
    Fulltext: opts.fulltext || null,
    Retractions: {
      async isRetracted(it) { return retractedIds.has(it.id); },
      async getData(it) {
        return retractedIds.has(it.id)
          ? { noticeDOI: "10.9999/notice.local", date: "2024-06-15", reason: "Data fabrication" }
          : null;
      },
      async getRetractedItems(lid) {
        return [...itemsById.values()].filter((it) => it.libraryID === lid && retractedIds.has(it.id)).map((it) => it.id);
      },
    },
    HTTP: {
      async request(method, url, reqOpts) {
        httpCalls.push({ method, url, reqOpts });
        if (opts.httpHandler) return opts.httpHandler(method, url, reqOpts);
        return { status: 404, responseText: "" };
      },
    },
    Reader: {
      _readers: [],
      async open(attID, loc, openOpts) {
        readerCalls.push({ attID, loc, openOpts });
        return null;
      },
    },
    MenuManager: opts.disableMenuManager
      ? undefined
      : {
          registerMenu(def) {
            if (
              (def.target === "main/library/item" || def.target === "main/library/collection") &&
              Array.isArray(def.menus) &&
              def.menus.some((m) => m && m.menuType === "separator")
            ) {
              return false;
            }
            const id = def.menuID;
            menuCalls.push({ op: "register", id, def });
            return id;
          },
          unregisterMenu(id) {
            menuCalls.push({ op: "unregister", id });
          },
        },
    ItemPaneManager: {
      registerSection(def) {
        paneCalls.push({ op: "register", def });
        return def.paneID;
      },
      unregisterSection(id) {
        paneCalls.push({ op: "unregister", id });
      },
    },
    PreferencePanes: {
      async register() { return "zcp-pref"; },
      unregister() {},
    },
    getMainWindows() { return opts.windows || []; },
    getMainWindow() { return (opts.windows && opts.windows[0]) || null; },
  };

  return { zotero, createdNotes, collections, readerCalls, menuCalls, paneCalls, httpCalls };
}

test("parseZoteroUri handles personal and group libraries with page and annotation params", () => {
  const p = adapter.parseZoteroUri("zotero://open-pdf/library/items/abcd1234?page=14&annotation=anno5678");
  assert.deepEqual(p, {
    action: "open-pdf",
    groupId: null,
    itemKey: "ABCD1234",
    page: "14",
    annotationKey: "ANNO5678",
    raw: "zotero://open-pdf/library/items/abcd1234?page=14&annotation=anno5678",
  });
  const g = adapter.parseZoteroUri("zotero://select/groups/54321/items/WRKGRP01");
  assert.equal(g.groupId, "54321");
  assert.equal(g.itemKey, "WRKGRP01");
  assert.equal(g.action, "select");
});

test("citation resolution honors citekey sources, group library isolation, and crossLibraryFallback", async () => {
  const pdfPersonal = makeMockItem({ id: 102, key: "PDFPER01", libraryID: 1, itemType: "attachment", parentItemID: 101, attachmentContentType: "application/pdf" });
  const workPersonal = makeMockItem({
    id: 101,
    key: "WRKPER01",
    libraryID: 1,
    throwOnCitationKey: true,
    fields: { title: "Personal Paper", date: "2019", extra: "Citation Key: smith2019personal" },
    creators: [{ lastName: "Smith" }],
    attachments: [102],
  });
  const pdfGroupA = makeMockItem({ id: 202, key: "PDFGRPA1", libraryID: 7, itemType: "attachment", parentItemID: 201, attachmentContentType: "application/pdf" });
  const workGroupA = makeMockItem({
    id: 201,
    key: "WRKGRPA1",
    libraryID: 7,
    fields: { title: "Group A Paper", date: "2021", citationKey: "rivera2021group" },
    creators: [{ lastName: "Rivera" }],
    attachments: [202],
  });
  const workGroupB = makeMockItem({
    id: 301,
    key: "WRKGRPB1",
    libraryID: 8,
    fields: { title: "Group B Paper", date: "2022" },
    creators: [{ lastName: "Chen" }],
  });

  const { zotero } = makeMockZotero({
    items: [workPersonal, pdfPersonal, workGroupA, pdfGroupA, workGroupB],
    bbtKeys: { 301: "chen2022bbt" },
  });
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });

  // Extra citekey even when getField("citationKey") throws
  const r1 = await host.api.resolveCitationToZoteroItem({ citekey: "smith2019personal" }, 1);
  assert.equal(r1.parentItem.key, "WRKPER01");
  assert.equal(r1.libPath, "library");

  // Explicit group URI routes directly to group 54321 (libraryID 7)
  const r2 = await host.api.resolveCitationToZoteroItem({ itemKey: "WRKGRPA1", groupId: "54321" }, 1);
  assert.equal(r2.libraryID, 7);
  assert.equal(r2.groupID, "54321");
  assert.equal(r2.libPath, "groups/54321");

  // Explicit group mismatch does NOT leak cross-library
  const mismatch = await host.api.resolveCitationToZoteroItem({ itemKey: "WRKPER01", groupId: "54321" }, 1);
  assert.equal(mismatch, null);

  // BetterBibTeX KeyManager citekey with crossLibraryFallback true vs false
  const crossOn = await host.api.resolveCitationToZoteroItem({ citekey: "chen2022bbt" }, 1, { crossLibraryFallback: true });
  assert.equal(crossOn.parentItem.key, "WRKGRPB1");
  const crossOff = await host.api.resolveCitationToZoteroItem({ citekey: "chen2022bbt" }, 1, { crossLibraryFallback: false });
  assert.equal(crossOff, null);

  // Surname + year resolution
  const sy = await host.api.resolveCitationToZoteroItem({ surname: "Rivera", year: "2021" }, 7);
  assert.equal(sy.parentItem.key, "WRKGRPA1");
});

test("3-tier source cascade (PDF.js -> Fulltext -> Annotations) and 24-entry LRU cache with mtime invalidation", async () => {
  const items = [];
  const pdfReads = [];
  for (let i = 1; i <= 26; i++) {
    const att = makeMockItem({
      id: 1000 + i,
      key: `PDFLRU${String(i).padStart(2, "0")}`,
      libraryID: 1,
      itemType: "attachment",
      parentItemID: 2000 + i,
      attachmentContentType: "application/pdf",
      mtime: 100,
    });
    const work = makeMockItem({
      id: 2000 + i,
      key: `WRKLRU${String(i).padStart(2, "0")}`,
      libraryID: 1,
      fields: { title: `Paper ${i}`, date: "2020", citationKey: `paper${i}` },
      creators: [{ lastName: `Author${i}` }],
      attachments: [att.id],
    });
    items.push(att, work);
  }

  // Item 30: unpaged Fulltext fallback (no PDF text layer)
  const attFt = makeMockItem({ id: 3001, key: "PDFFT001", libraryID: 1, itemType: "attachment", parentItemID: 3002, attachmentContentType: "application/pdf" });
  const workFt = makeMockItem({ id: 3002, key: "WRKFT001", libraryID: 1, fields: { title: "Fulltext Paper", date: "2021", citationKey: "ft2021" }, attachments: [3001] });
  items.push(attFt, workFt);

  // Item 31: annotation-only fallback
  const attAnn = makeMockItem({
    id: 3101,
    key: "PDFANN01",
    libraryID: 1,
    itemType: "attachment",
    parentItemID: 3102,
    attachmentContentType: "application/pdf",
    annotations: [{ annotationText: "Highlighted provenance sentence for testing.", annotationPageLabel: "11" }],
  });
  const workAnn = makeMockItem({ id: 3102, key: "WRKANN01", libraryID: 1, fields: { title: "Ann Paper", date: "2022", citationKey: "ann2022" }, attachments: [3101] });
  items.push(attAnn, workAnn);

  const { zotero } = makeMockZotero({
    items,
    fulltext: {
      async getIndexedText(att) {
        if (att.key === "PDFFT001") return "Fulltext unpaged quote survives without false wrong-page alert.";
        return "";
      },
    },
  });

  const host = adapter.createProvenanceAdapter({
    Zotero: zotero,
    core,
    readPdfTextLayer: async (att) => {
      pdfReads.push(`${att.key}:${att.mtime}`);
      if (att.key.startsWith("PDFLRU")) {
        return {
          itemsPerPage: [[{ str: `Unique text for ${att.key} version ${att.mtime}.`, hasEOL: true }]],
          pageLabels: ["13"],
        };
      }
      return null;
    },
  });

  // Hit cache on repeated call
  const first = await host.api.resolveSourcePages({ citekey: "paper1" }, 1);
  assert.equal(first.kind, "zotero-pdf");
  assert.equal(first.pages[0].label, "13");
  await host.api.resolveSourcePages({ citekey: "paper1" }, 1);
  assert.equal(pdfReads.length, 1, "cache hit avoids second PDF read");

  // Invalidated when mtime changes
  const att1 = zotero.Items.get(1001);
  att1.mtime = 200;
  const refreshed = await host.api.resolveSourcePages({ citekey: "paper1" }, 1);
  assert.match(refreshed.pages[0].text, /version 200/);
  assert.equal(pdfReads.length, 2);

  // Fill past 24 entries -> LRU evicts oldest entries cleanly
  for (let i = 2; i <= 26; i++) {
    await host.api.resolveSourcePages({ citekey: `paper${i}` }, 1);
  }
  assert.equal(host.api.getCacheStats().sourceEntries, 24, "LRU cache capped at 24 entries");

  // Tier 2 Fulltext (unpaged)
  const ftRes = await host.api.resolveSourcePages({ citekey: "ft2021" }, 1);
  assert.equal(ftRes.kind, "zotero-fulltext");
  assert.equal(ftRes.pages[0].label, null);

  // Tier 3 Annotations (partial: true)
  const annRes = await host.api.resolveSourcePages({ citekey: "ann2022" }, 1);
  assert.equal(annRes.kind, "zotero-annotations");
  assert.equal(annRes.partial, true);
  assert.equal(annRes.pages[0].label, "11");
});

test("extractNoteMarkdown converts Zotero HTML notes preserving zotero:// links, quotes, and References", () => {
  const html = [
    '<div data-schema-version="9">',
    "<h1>NotebookLM Synthesis</h1>",
    '<p>Direct claim: "Models of provenance must remain auditable" (<a href="zotero://open-pdf/library/items/ABCD1234?page=13">Smith, 2019, p. 13</a>).</p>',
    "<blockquote><p>Verbatim archival trust requires inspectable evidence.</p></blockquote>",
    "<h2>References</h2>",
    "<ul><li>Smith, B. (2019). Provenance. https://doi.org/10.9999/test.1</li></ul>",
    "</div>",
  ].join("");
  const md = adapter.extractNoteMarkdown(html);
  assert.match(md, /# NotebookLM Synthesis/);
  assert.match(md, /\[Smith, 2019, p\. 13\]\(zotero:\/\/open-pdf\/library\/items\/ABCD1234\?page=13\)/);
  assert.match(md, /> Verbatim archival trust/);
  assert.match(md, /## References/);
});

test("offline Zotero.Retractions detects retractions with ZERO network calls; confirm modal gates HTTP", async () => {
  const retWork = makeMockItem({
    id: 401,
    key: "RETWRK01",
    libraryID: 1,
    fields: { title: "Retracted Study", DOI: "10.9999/retracted.local", date: "2020" },
    creators: [{ lastName: "Fake" }],
  });
  const confirmArgs = [];
  let allowConfirm = false;

  const { zotero, httpCalls } = makeMockZotero({
    items: [retWork],
    retractedIds: [401],
    httpHandler: async (_method, url) => {
      if (url.includes("api.crossref.org")) {
        return {
          status: 200,
          responseText: JSON.stringify({ message: { title: ["Sample Study"], "updated-by": [{ DOI: "10.9999/eoc.1", type: "expression_of_concern" }] } }),
        };
      }
      return { status: 404, responseText: "" };
    },
  });

  const host = adapter.createProvenanceAdapter({
    Zotero: zotero,
    core,
    openConfirmDialog: async (payload) => {
      confirmArgs.push(payload);
      return allowConfirm;
    },
  });

  // Offline check: zero HTTP traffic
  const local = await host.api.checkLocalRetractionsForItems([retWork]);
  assert.equal(local.summary.retracted, 1);
  assert.equal(local.results[0].sources.zoteroRetractions, "retracted");
  assert.equal(httpCalls.length, 0);
  assert.equal(host.api.getItemIntegrityStatus("10.9999/retracted.local"), "retracted");

  // Declining confirm modal aborts with ZERO HTTP calls
  const declined = await host.api.runNetworkShield([{ doi: "10.9999/check.1", lines: [3] }], { userTriggered: true });
  assert.equal(declined.cancelled, true);
  assert.equal(confirmArgs.length, 1);
  assert.equal(confirmArgs[0].doiCount, 1);
  assert.deepEqual(confirmArgs[0].hosts, ["api.crossref.org", "api.openalex.org"]);
  assert.equal(httpCalls.length, 0, "declining modal must send zero network requests");

  // Approving sends bare DOIs only (no note prose) and caches repeat queries
  allowConfirm = true;
  const approved = await host.api.runNetworkShield([{ doi: "10.9999/check.1", lines: [3] }], { userTriggered: true });
  assert.equal(approved.cancelled, false);
  assert.equal(approved.shield.summary.concern, 1);
  assert.equal(httpCalls.length, 2);
  assert.ok(httpCalls.every((c) => /^https:\/\/api\.(crossref|openalex)\.org\//.test(c.url)));
  assert.ok(httpCalls.every((c) => !c.url.includes("secret")));

  // Repeat call hits shieldCache -> zero additional HTTP calls
  await host.api.runNetworkShield([{ doi: "10.9999/check.1", lines: [3] }], { userTriggered: true });
  assert.equal(httpCalls.length, 2, "session shieldCache prevents duplicate requests");
});

test("tag replacement keeps #citation-provenance + single highest-severity #provenance-* tag", async () => {
  const note = makeMockItem({
    id: 501,
    key: "TAGNT001",
    itemType: "note",
    tags: ["#provenance-pass", "#provenance-warn", "#provenance-certificate", "user-keep"],
  });
  const { zotero } = makeMockZotero({ items: [note] });
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });

  // preprint-upgraded overrides warn
  await host.api.applyProvenanceTagsToItem(note, { summary: { score: 85, unverified: 1 } }, { summary: { preprintSuperseded: 1 } });
  let tags = note.getTags().map((t) => t.tag).sort();
  assert.deepEqual(tags, ["#citation-provenance", "#provenance-certificate", "#provenance-preprint-upgraded", "user-keep"]);

  // retracted overrides concern & preprint-upgraded
  await host.api.applyProvenanceTagsToItem(note, { summary: { score: 90 } }, { summary: { retracted: 1, concern: 1, preprintSuperseded: 1 } });
  tags = note.getTags().map((t) => t.tag).sort();
  assert.deepEqual(tags, ["#citation-provenance", "#provenance-certificate", "#provenance-retracted", "user-keep"]);
});

test("ResearcherSuiteRegistry self-bootstraps, patches legacy stripping registries, and unregisters cleanly", async () => {
  const pdf = makeMockItem({ id: 602, key: "PDFREG01", libraryID: 1, itemType: "attachment", parentItemID: 601, attachmentContentType: "application/pdf" });
  const work = makeMockItem({ id: 601, key: "WRKREG01", libraryID: 1, fields: { title: "Smith Study", date: "2019", citationKey: "smith2019" }, creators: [{ lastName: "Smith" }], attachments: [602] });
  const note = makeMockItem({
    id: 603,
    key: "NOTREG01",
    itemType: "note",
    noteHtml: '<p>"Models of provenance must remain auditable at every stage" (Smith, 2019, p. 13).</p><h2>References</h2><p>Smith, B. (2019). Study.</p>',
  });

  // 1. Self-bootstrap when absent
  const { zotero, menuCalls, paneCalls } = makeMockZotero({ items: [work, pdf, note] });
  const host = adapter.createProvenanceAdapter({
    Zotero: zotero,
    core,
    readPdfTextLayer: async () => ({
      itemsPerPage: [[{ str: "Models of provenance must remain auditable at every stage.", hasEOL: true }]],
      pageLabels: ["13"],
    }),
  });
  await host.hooks.onStartup();
  const reg = zotero.ResearcherSuiteRegistry;
  assert.ok(reg, "self-bootstrapped Zotero.ResearcherSuiteRegistry");
  const entry = reg.getPlugin("zotero-citation-provenance");
  assert.equal(entry.layer, 4);
  assert.equal(entry.version, "1.1.10");
  assert.equal(typeof entry.getHealth, "function");
  assert.equal(typeof entry.auditNoteItem, "function");
  assert.equal(typeof entry.auditActiveDraft, "function");
  assert.equal(typeof entry.getLastAuditForFile, "function");
  assert.equal(typeof entry.getItemIntegrityStatus, "function");
  assert.equal(typeof entry.getActions, "function");
  assert.equal(menuCalls.filter((c) => c.op === "register").length, 3);
  assert.equal(paneCalls.filter((c) => c.op === "register").length, 1);

  const bundle = await entry.auditNoteItem(603);
  assert.equal(bundle.audit.summary.score, 100);
  assert.equal(bundle.rows[0].attachmentID, 602);
  assert.equal(bundle.rows[0].pageIndex, 0);
  assert.equal(entry.getHealth().lastScore, 100);
  assert.equal(entry.getLastAuditForFile("NOTREG01").summary.score, 100);

  await host.hooks.onShutdown();
  assert.equal(reg.getPlugin("zotero-citation-provenance"), null);
  assert.equal(menuCalls.filter((c) => c.op === "unregister").length, 3);
  assert.equal(paneCalls.filter((c) => c.op === "unregister").length, 1);

  // 2. Patching compatibility with older registry that clones fixed fields
  const { zotero: z2 } = makeMockZotero();
  const legacyMap = new Map();
  z2.ResearcherSuiteRegistry = {
    registerPlugin(d) {
      const stripped = { id: d.id, name: d.name, layer: d.layer, version: d.version };
      legacyMap.set(d.id, stripped);
      return stripped;
    },
    unregisterPlugin(id) { legacyMap.delete(id); },
    getPlugin(id) { return legacyMap.get(id) || null; },
  };
  const h2 = adapter.createProvenanceAdapter({ Zotero: z2, core });
  await h2.hooks.onStartup();
  const patched = z2.ResearcherSuiteRegistry.getPlugin("zotero-citation-provenance");
  assert.equal(typeof patched.auditNoteItem, "function");
  assert.equal(typeof patched.getItemIntegrityStatus, "function");
});

test("MenuManager absent falls back to XUL menus cleanly", async () => {
  const appended = new Map();
  const mkPopup = (id) => {
    const kids = [];
    const listeners = {};
    return {
      id,
      appendChild(n) { kids.push(n); appended.set(n.id, n); },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      removeEventListener(ev) { delete listeners[ev]; },
      _kids: kids,
    };
  };
  const tools = mkPopup("menu_ToolsPopup");
  const itemM = mkPopup("zotero-itemmenu");
  const colM = mkPopup("zotero-collectionmenu");
  const popups = { menu_ToolsPopup: tools, "zotero-itemmenu": itemM, "zotero-collectionmenu": colM };
  const fakeWin = {
    document: {
      getElementById(id) { return popups[id] || appended.get(id) || null; },
      createXULElement(tag) {
        return {
          tag,
          id: "",
          className: "",
          setAttribute() {},
          addEventListener() {},
          remove() { appended.delete(this.id); },
        };
      },
      querySelectorAll() { return [...appended.values()]; },
    },
  };
  const { zotero } = makeMockZotero({ disableMenuManager: true, windows: [fakeWin] });
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  await host.hooks.onStartup();
  assert.equal(tools._kids.length, 3);
  await host.hooks.onShutdown();
  assert.equal(appended.size, 0);
});

test("v1.0.1: Zotero 10 GROUPED_TARGETS reject top-level separators, partial failure falls back to XUL, and onItemChange returns boolean", async () => {
  const { zotero, menuCalls, paneCalls } = makeMockZotero();
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  await host.hooks.onStartup();
  const regs = menuCalls.filter((c) => c.op === "register");
  assert.equal(regs.length, 3, "All 3 menus must register cleanly without grouped-target separators");
  for (const r of regs) {
    if (r.def.target === "main/library/item" || r.def.target === "main/library/collection") {
      assert.ok(!r.def.menus.some((m) => m.menuType === "separator"), `${r.id} must not include top-level separator`);
    }
  }
  const pane = paneCalls.find((c) => c.op === "register");
  assert.equal(pane.def.onItemChange({ item: { deleted: false, isNote: () => true, key: "N1" } }), true);
  assert.equal(pane.def.onItemChange({ item: null }), false);
  await host.hooks.onShutdown();

  // Partial MenuManager failure unregisters partial IDs and attaches XUL fallback
  const appended = new Map();
  const mkPopup = (id) => {
    const kids = [];
    return {
      id,
      appendChild(n) { kids.push(n); appended.set(n.id, n); },
      addEventListener() {},
      removeEventListener() {},
      _kids: kids,
    };
  };
  const tools = mkPopup("menu_ToolsPopup");
  const popups = { menu_ToolsPopup: tools, "zotero-itemmenu": mkPopup("zotero-itemmenu"), "zotero-collectionmenu": mkPopup("zotero-collectionmenu") };
  const fakeWin = {
    document: {
      getElementById(id) { return popups[id] || appended.get(id) || null; },
      createXULElement(tag) { return { tag, id: "", className: "", setAttribute() {}, addEventListener() {}, remove() { appended.delete(this.id); } }; },
      querySelectorAll() { return [...appended.values()]; },
    },
  };
  const { zotero: zPartial, menuCalls: partialCalls } = makeMockZotero({ windows: [fakeWin] });
  zPartial.MenuManager.registerMenu = (def) => {
    if (def.target === "main/library/item") return false;
    partialCalls.push({ op: "register", id: def.menuID, def });
    return def.menuID;
  };
  const hPartial = adapter.createProvenanceAdapter({ Zotero: zPartial, core });
  await hPartial.hooks.onStartup();
  assert.equal(partialCalls.filter((c) => c.op === "unregister").length, 2);
  assert.equal(tools._kids.length, 3, "XUL fallback Tools menu must attach after partial MenuManager failure");
  await hPartial.hooks.onShutdown();
});

test("v1.0.2: silent headless PDFWorker extraction (zero Reader.open calls) and chrome,dialog,dependent stacking", async () => {
  const openDialogCalls = [];
  const workerCalls = [];
  const fakeWin = {
    openDialog(url, name, features, io) {
      openDialogCalls.push({ url, name, features, io });
      return { closed: false, focus() {}, close() {} };
    },
  };
  const pdfAtt = makeMockItem({ id: 402, key: "PDFWRK01", libraryID: 1, itemType: "attachment", parentItemID: 401, attachmentContentType: "application/pdf" });
  const workItem = makeMockItem({
    id: 401,
    key: "WRKWRK01",
    libraryID: 1,
    fields: { title: "Headless Worker Paper", date: "2021", citationKey: "rivera2021" },
    creators: [{ lastName: "Rivera" }],
    attachments: [402],
  });
  const { zotero, readerCalls } = makeMockZotero({ windows: [fakeWin], items: [workItem, pdfAtt] });
  zotero.PDFWorker = {
    async getFullText(attId, maxPages, isPriority) {
      workerCalls.push({ attId, maxPages, isPriority });
      return { text: "Page one preamble.\fExact headless quote verified here.\fPage three.", extractedPages: 3, totalPages: 3 };
    },
  };
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  const pagesRes = await host.api.resolveSourcePages(
    { raw: "(Rivera, 2021, p. 2)", surname: "Rivera", year: "2021", locator: "2" },
    1
  );
  assert.ok(pagesRes, "Headless PDFWorker must resolve source pages");
  assert.equal(pagesRes.kind, "zotero-pdf-worker");
  assert.equal(workerCalls.length, 1);
  assert.equal(workerCalls[0].isPriority, true);
  assert.equal(readerCalls.length, 0, "Zero Reader.open tabs should open by default");
  assert.ok(pagesRes.pages.some((p) => p.text.includes("Exact headless quote verified here.")));

  host.api.openAuditWindow({ parentWin: fakeWin, tab: "findings" });
  assert.equal(openDialogCalls.length, 1);
  assert.match(openDialogCalls[0].features, /\bchrome,dialog,dependent,/);
  assert.doesNotMatch(openDialogCalls[0].features, /dialog=no/);
});

test("Zotero note certificate, standalone OLED HTML, and CSV exports satisfy design & privacy invariants", async () => {
  const { zotero, createdNotes, collections } = makeMockZotero();
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  const bundle = await host.api.runAuditForMarkdown(
    'Quote: "a slow first order drift" (Rivera, 2021, p. 7).\n\n## References\nRivera, A. (2021). Example. https://doi.org/10.9999/ex.1\n',
    { label: "Draft_A" }
  );

  const note = await host.api.saveCertificateAsZoteroNote(bundle, { date: "2026-12-20" });
  assert.equal(createdNotes.length, 1);
  assert.equal(collections.length, 1);
  assert.ok(note.getTags().some((t) => t.tag === "#citation-provenance"));
  assert.ok(note.getTags().some((t) => t.tag === "#provenance-certificate"));
  assert.match(note.getNote(), /&#9679;/);

  const html = host.api.buildStandaloneCertificateHtml(bundle, { title: "Draft_A", date: "2026-12-20" });
  assert.match(html, /#05070a/i);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /@media print/);
  assert.match(html, /\[data-theme="dark"\]\s+\.brand\s+\.logo-light\s*\{\s*display:\s*inline-flex;\s*\}/);
  assert.match(html, /print-color-adjust:\s*exact/);
  assert.match(html, /stroke="var\(--(?:ok|warn|bad)\)"/);
  assert.match(html, /\.diff-del\s*\{/);
  assert.match(html, /theme-toggle/);
  assert.doesNotMatch(html, /https?:\/\/(?:cdn|fonts)\./i, "zero external CDNs");
  assert.doesNotMatch(html, /\binnerHTML\b|\bouterHTML\b|!important|text-decoration|\u{1F338}/iu);

  const csv = host.api.buildCertificateCsv(bundle);
  assert.match(csv, /^category,status,line,citation,claimed_page,found_page,text,detail,file,source/);
});

test("addon/ and docs/ contain zero U+1F338, innerHTML, outerHTML, !important, bare fetch(, or text-decoration", () => {
  const dirs = [path.join(ROOT, "addon"), path.join(ROOT, "docs")];
  const bad = [
    ["flower glyph", /\u{1F338}/u],
    ["innerHTML", /\binnerHTML\b/],
    ["outerHTML", /\bouterHTML\b/],
    ["!important", /!important/],
    ["bare fetch(", /(?:^|[^.\w$])fetch\s*\(/m],
    ["text-decoration", /text-decoration/i],
  ];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|css|xhtml|svg|ftl|md)$/i.test(e.name)) {
        const text = fs.readFileSync(p, "utf8");
        for (const [label, re] of bad) {
          assert.equal(re.test(text), false, `${path.relative(ROOT, p)} matched forbidden ${label}`);
        }
      }
    }
  };
  for (const d of dirs) walk(d);
});

test("v1.0.3: strips Triage Visual Book links, prefers article PDFs, and manages note editor _popup lifecycle", async () => {
  // 1. Visual Book link stripping in HTML <a>, literal Markdown inside HTML <p>, and plain Markdown
  const html = [
    '<p><a href="zotero://open-pdf/library/items/5ADPQV82">📄 Open PDF Visual Book</a></p>',
    '<p>[Open PDF Visual Book](zotero://open-pdf/library/items/78RZGG8B)</p>',
    '<p><a href="zotero://select/library/items/SVG12345">Select SVG Visual Board</a></p>',
    '<p><a href="zotero://open-pdf/library/items/EXC12345">Open Excalidraw Visual Book</a></p>',
    '<p>Keep real citation: <a href="zotero://open-pdf/library/items/REAL0001?page=5">Smith, 2020, p. 5</a>.</p>',
  ].join("");
  const mdFromHtml = adapter.extractNoteMarkdown(html);
  assert.doesNotMatch(mdFromHtml, /5ADPQV82/);
  assert.doesNotMatch(mdFromHtml, /78RZGG8B/);
  assert.doesNotMatch(mdFromHtml, /SVG12345/);
  assert.doesNotMatch(mdFromHtml, /EXC12345/);
  assert.match(mdFromHtml, /Open PDF Visual Book/);
  assert.match(mdFromHtml, /\[Smith, 2020, p\. 5\]\(zotero:\/\/open-pdf\/library\/items\/REAL0001\?page=5\)/);

  const plainMd = "See [Open PDF Visual Book](zotero://open-pdf/library/items/5ADPQV82) and [Jones, 2021](zotero://open-pdf/library/items/REAL0002?page=2).";
  const mdFromPlain = adapter.extractNoteMarkdown(plainMd);
  assert.doesNotMatch(mdFromPlain, /5ADPQV82/);
  assert.match(mdFromPlain, /REAL0002/);

  // 2. Prefer regular article PDF over Visual Book PDF (fallback when sole PDF)
  const visPdf = makeMockItem({ id: 701, key: "VISPDF01", itemType: "attachment", parentItemID: 700, attachmentContentType: "application/pdf", attachmentFilename: "Rivera_Visual Book.pdf" });
  const artPdf = makeMockItem({ id: 702, key: "ARTPDF01", itemType: "attachment", parentItemID: 700, attachmentContentType: "application/pdf", attachmentFilename: "Rivera_2021.pdf" });
  const workBoth = makeMockItem({ id: 700, key: "WRKBOTH1", fields: { title: "Both PDFs", date: "2021", citationKey: "rivera2021both" }, creators: [{ lastName: "Rivera" }], attachments: [701, 702] });
  const visOnlyPdf = makeMockItem({ id: 711, key: "VISONLY1", itemType: "attachment", parentItemID: 710, attachmentContentType: "application/pdf", attachmentFilename: "Board.pdf", tags: [{ tag: "#visual-book" }] });
  const workVisOnly = makeMockItem({ id: 710, key: "WRKVIS01", fields: { title: "Visual Only", date: "2022", citationKey: "vis2022" }, creators: [{ lastName: "Lee" }], attachments: [711] });
  const noteItem = makeMockItem({ id: 720, key: "NOTPOP01", itemType: "note", noteHtml: "<p>Test note</p>" });

  const makeMockPopup = () => {
    const kids = [];
    const listeners = new Map();
    const popup = {
      ownerDocument: {
        createXULElement(tag) {
          const attrs = new Map();
          const evs = new Map();
          const el = {
            tag,
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.get(k) || null; },
            addEventListener(t, fn) { evs.set(t, fn); },
            trigger(t) { return evs.get(t)?.(); },
            remove() {
              const i = kids.indexOf(el);
              if (i >= 0) kids.splice(i, 1);
            },
          };
          return el;
        },
      },
      appendChild(n) { kids.push(n); },
      querySelectorAll(sel) {
        if (sel === '[data-zcp-note-menu="1"]') {
          return kids.filter((k) => k.getAttribute("data-zcp-note-menu") === "1");
        }
        return [];
      },
      addEventListener(t, fn) { listeners.set(t, fn); },
      removeEventListener(t, fn) { if (listeners.get(t) === fn) listeners.delete(t); },
      _kids: kids,
      _listeners: listeners,
    };
    return popup;
  };

  const existingPopup = makeMockPopup();
  const newPopup = makeMockPopup();
  const origRegister = function () { return "orig"; };
  const { zotero } = makeMockZotero({ items: [workBoth, visPdf, artPdf, workVisOnly, visOnlyPdf, noteItem] });
  zotero.Notes = {
    _editorInstances: [{ instanceID: "ed1", _item: noteItem, _popup: existingPopup }],
    registerEditorInstance: origRegister,
  };

  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  assert.equal(adapter.isVisualBookAttachment(visPdf), true);
  assert.equal(adapter.isVisualBookAttachment(visOnlyPdf), true);
  assert.equal(adapter.isVisualBookAttachment(artPdf), false);

  const resolvedBoth = await host.api.resolveCitationToZoteroItem({ citekey: "rivera2021both" }, 1);
  assert.equal(resolvedBoth.attachment.key, "ARTPDF01");
  const resolvedVisOnly = await host.api.resolveCitationToZoteroItem({ citekey: "vis2022" }, 1);
  assert.equal(resolvedVisOnly.attachment.key, "VISONLY1");

  // 3. Note editor _popup lifecycle: attach, no duplicates, command runs audit, detach & restore on shutdown
  await host.hooks.onStartup();
  await new Promise((r) => setTimeout(r, 20));
  assert.notEqual(zotero.Notes.registerEditorInstance, origRegister);
  assert.equal(existingPopup._listeners.has("popupshowing"), true);

  existingPopup._listeners.get("popupshowing")({ target: existingPopup });
  assert.equal(existingPopup._kids.length, 2);
  existingPopup._listeners.get("popupshowing")({ target: existingPopup });
  assert.equal(existingPopup._kids.length, 2, "repeat popupshowing must not duplicate items");
  assert.match(existingPopup._kids[1].getAttribute("label"), /Audit Note for Citation Provenance/);

  // Command invokes auditNoteItem on editor._item
  await existingPopup._kids[1].trigger("command");
  assert.ok(host.api.getLastAuditForFile("NOTPOP01"), "command must audit editor._item");

  // Dynamically registered editor instance hooks its popup too
  zotero.Notes.registerEditorInstance({ instanceID: "ed2", _item: noteItem, _popup: newPopup });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(newPopup._listeners.has("popupshowing"), true);

  await host.hooks.onShutdown();
  assert.equal(zotero.Notes.registerEditorInstance, origRegister);
  assert.equal(existingPopup._listeners.size, 0);
  assert.equal(existingPopup._kids.length, 0);
  assert.equal(newPopup._listeners.size, 0);
});

test("v1.0.4: uses dedicated 20x20 shield-sidenav.svg for ItemPaneManager header and sidenav icons", () => {
  const svgPath = path.join(__dirname, "..", "addon", "content", "icons", "shield-sidenav.svg");
  assert.ok(fs.existsSync(svgPath), "shield-sidenav.svg must exist");
  const svg = fs.readFileSync(svgPath, "utf8");
  assert.match(svg, /viewBox="0 0 20 20"/);
  assert.match(svg, /width="20"/);
  assert.match(svg, /height="20"/);

  const src = fs.readFileSync(path.join(__dirname, "..", "addon", "content", "zotero-provenance.js"), "utf8");
  const start = src.indexOf("function registerItemPaneSection()");
  assert.ok(start !== -1, "registerItemPaneSection must exist");
  const end = src.indexOf("function unregisterItemPaneSection()", start);
  const block = src.slice(start, end !== -1 ? end : src.length);
  assert.match(block, /header:\s*\{[\s\S]*?content\/icons\/shield-sidenav\.svg/);
  assert.match(block, /sidenav:\s*\{[\s\S]*?content\/icons\/shield-sidenav\.svg/);
  assert.ok(!block.includes("content/icons/icon.svg"), "registerItemPaneSection must not reference 48x48 icon.svg");
});

test("v1.0.6 item pane renders inline SVG Bento logo header and Research Radar-matched styling", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "addon", "content", "zotero-provenance.js"), "utf8");
  const start = src.indexOf("function ensureItemPaneStyle(doc)");
  const end = src.indexOf("function registerItemPaneSection()", start);
  const block = src.slice(start, end);
  assert.ok(block.includes('mkSvgEl("svg"') && block.includes('class: "zcp-pane-logo"'), "Item pane must mount inline SVG Bento logo (B2-W1-QL-16 / XP-14)");
  assert.equal(block.includes("content/icons/logo-bento.svg"), false, "Item pane must not use broken chrome:// <img> for Bento logo");
  assert.ok(block.includes("zcp-pane-head"), "Item pane must render .zcp-pane-head");
  assert.ok(block.includes("zcp-pane-logo"), "Item pane must render .zcp-pane-logo");
  assert.ok(block.includes("Citation Provenance"), "Item pane must render Citation Provenance title");
  assert.ok(block.includes("formatItemByline(item)"), "Item pane must render author/year byline");
  assert.ok(block.includes(".zcp-pane-btn:hover:not(:disabled) { border-color:#fbbf24; }"), "Item pane buttons must match Radar hover accent");
});
