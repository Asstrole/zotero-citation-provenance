"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const core = require("../addon/content/provenance-core.js");
const adapter = require("../addon/content/zotero-provenance.js");

function loadBootstrapHarness({ loadSubScriptImpl, reason = 1 }) {
  const src = fs.readFileSync(path.join(__dirname, "../addon/bootstrap.js"), "utf8");
  let destructCount = 0;
  const ctx = {
    ADDON_UPGRADE: 6,
    ADDON_INSTALL: 5,
    ADDON_DOWNGRADE: 7,
    APP_SHUTDOWN: 2,
    Zotero: {
      initializationPromise: Promise.resolve(),
      logError() {},
    },
    Services: {
      obs: { notifyObservers() {} },
      io: { newURI: (u) => ({ spec: u }) },
      scriptloader: { loadSubScript: loadSubScriptImpl },
    },
    Components: {
      classes: {
        "@mozilla.org/addons/addon-manager-startup;1": {
          getService() {
            return {
              registerChrome() {
                return {
                  destruct() {
                    destructCount++;
                  },
                };
              },
            };
          },
        },
      },
      interfaces: { amIAddonManagerStartup: {} },
    },
  };
  vm.runInNewContext(src, ctx);
  return {
    run: () => ctx.startup({ id: "zotero-citation-provenance@asstrole", version: "1.1.0", rootURI: "jar:file:///cp.xpi!/" }, reason),
    getDestructCount: () => destructCount,
  };
}

test("W2-FA-69: bootstrap.js loadFresh retries ONLY on URI errors and calls chromeHandle.destruct() on error", async () => {
  let calls = 0;
  const h = loadBootstrapHarness({
    loadSubScriptImpl() {
      calls++;
      throw new RangeError("bad eval");
    },
  });
  await assert.rejects(() => h.run(), RangeError);
  assert.equal(calls, 1);
  assert.equal(h.getDestructCount(), 1);
});

test("W2-ZP-05: ensureResearcherSuiteRegistry upgrades pre-existing stubs with subscribe/onChange and preserves all capabilities", () => {
  const m = new Map();
  const host = {
    ResearcherSuiteRegistry: {
      registerPlugin(d) {
        const s = { id: d.id, name: d.name };
        m.set(d.id, s);
        return s;
      },
      unregisterPlugin(id) { return m.delete(id); },
      getPlugin(id) { return m.get(id) || null; },
      listPlugins() { return [...m.values()]; },
    },
  };
  const reg = adapter.ensureResearcherSuiteRegistry(host, "ResearcherSuiteRegistry");
  assert.equal(typeof reg.subscribe, "function");
  assert.equal(typeof reg.onChange, "function");
  assert.equal(typeof reg.registerAssetFolder, "function");
  assert.equal(typeof reg.listAssetFolders, "function");
  assert.equal(typeof reg.getEgoNeighbors, "function");
  assert.equal(typeof reg.focusPaper, "function");
  const events = [];
  reg.onChange((ev, d) => events.push([ev, d && d.id]));
  const fn = () => 99;
  reg.registerPlugin({ id: "zcp-test", name: "ZCP", auditNoteItem: fn });
  assert.equal(reg.getPlugin("zcp-test").auditNoteItem, fn);
  assert.deepEqual(events, [["register", "zcp-test"]]);
});

test("W2-FA-72: checkLocalRetractionsForItems chunks SQLite IN (?,...) into slices of 500", async () => {
  const chunkSizes = [];
  const zotero = {
    DB: {
      async queryAsync(_sql, params) {
        chunkSizes.push(params.length);
        return params.includes(1249) ? [{ itemID: 1249, flag: 1 }] : [];
      },
    },
    Libraries: { userLibraryID: 1 },
  };
  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  const items = Array.from({ length: 1250 }, (_, i) => ({
    id: i + 1,
    key: "K" + String(i).padStart(7, "0"),
    libraryID: 1,
    getField: () => "",
  }));
  const res = await host.api.checkLocalRetractionsForItems(items);
  assert.deepEqual(chunkSizes, [500, 500, 250], "SQLite IN clauses must chunk into <=500 params");
  assert.equal(res.summary.retracted, 1);
});

test("W2-FA-43, W2-FA-44, W2-FA-73: read-only fallback, async Collections, onAsyncRender race guard, style removal, and shared Notes dispatcher", async () => {
  const savedNotes = [];
  let styleRemoved = false;
  let registeredPaneSpec = null;
  let delayCalls = 0;

  function MockItem(type) {
    this.type = type;
    this.tags = [];
    this.cols = [];
  }
  MockItem.prototype.setNote = function (h) { this.html = h; };
  MockItem.prototype.addTag = function (t) { this.tags.push(t); };
  MockItem.prototype.addToCollection = function (c) { this.cols.push(c); };
  MockItem.prototype.saveTx = async function () { savedNotes.push(this); };

  function MockCollection() {}
  MockCollection.prototype.saveTx = async function () { this.id = 88; };

  const fakeWin = {
    document: {
      getElementById(id) {
        if (id === "zcp-item-pane-style") return { remove() { styleRemoved = true; } };
        return null;
      },
      querySelectorAll: () => [],
    },
    MozXULElement: { insertFTLIfNeeded() {} },
  };

  let pendingResolveA = null;
  let dbCallNum = 0;
  const origRegister = function () { return "orig"; };
  const zotero = {
    Item: MockItem,
    Collection: MockCollection,
    Promise: {
      delay(ms) {
        delayCalls++;
        return new Promise((r) => setTimeout(r, Math.min(ms, 5)));
      },
    },
    Prefs: { get: () => undefined, set() {} },
    Libraries: {
      userLibraryID: 1,
      get(id) {
        if (id === 2) return { libraryID: 2, editable: false, libraryType: "group" };
        return { libraryID: 1, editable: true, libraryType: "user" };
      },
    },
    Collections: {
      getByLibrary: async (libID) => [{ id: 70 + libID, name: "🛡️ Provenance Reports", libraryID: libID }],
    },
    DB: {
      queryAsync(_sql, params) {
        dbCallNum++;
        if (dbCallNum === 1) {
          return new Promise((resolve) => {
            pendingResolveA = () => resolve([{ itemID: params[0], flag: 1 }]);
          });
        }
        return Promise.resolve([]);
      },
    },
    ItemPaneManager: {
      registerSection(spec) {
        registeredPaneSpec = spec;
        return "pane-sec-1";
      },
      unregisterSection() {},
    },
    Notes: {
      _editorInstances: [],
      registerEditorInstance: origRegister,
    },
    getMainWindows: () => [fakeWin],
    getMainWindow: () => fakeWin,
  };

  const host = adapter.createProvenanceAdapter({ Zotero: zotero, core });
  await host.hooks.onStartup();

  // 1. W2-FA-43: saveCertificateAsZoteroNote falls back from read-only group (2) to userLibraryID (1) and awaits async Collections.getByLibrary
  const auditBundle = {
    label: "Chapter 2",
    libraryID: 2,
    audit: {
      summary: { score: 100, exact: 1, variance: 0, wrongPage: 0, unverified: 0, totalQuotes: 1 },
      results: [],
      references: { missing: [], orphans: [], matched: [] },
    },
  };
  const saved = await host.api.saveCertificateAsZoteroNote(auditBundle);
  assert.ok(saved);
  assert.equal(saved.libraryID, 1, "Read-only group must fall back to editable userLibraryID");
  assert.deepEqual(saved.cols, [71], "Awaited async Collections.getByLibrary must resolve collection in fallback library");

  // 2. W2-FA-43: onAsyncRender sequence guard prevents stale Item A from overwriting Item B
  const renderedTexts = [];
  const mkEl = (tag) => {
    const node = {
      tag,
      className: "",
      children: [],
      style: {},
      _text: "",
      get firstChild() { return this.children[0] || null; },
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); },
      set textContent(v) { this._text = String(v); },
      setAttribute() {},
      addEventListener() {},
      appendChild(c) { this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
    };
    return node;
  };
  const bodyEl = mkEl("div");
  const mockDoc = {
    head: mkEl("head"),
    getElementById: () => ({ id: "zcp-item-pane-style" }),
    createElementNS: (_ns, tag) => mkEl(tag),
    createTextNode: (t) => { const n = mkEl("#text"); n.textContent = t; return n; },
  };
  const itemA = { id: 1, key: "AAA00001", libraryID: 1, isRegularItem: () => true, getField: () => "10.1000/retracted-a", getCreators: () => [{ lastName: "Alpha" }] };
  const itemB = { id: 2, key: "BBB00002", libraryID: 1, isRegularItem: () => true, getField: () => "10.1000/clean-b", getCreators: () => [{ lastName: "Beta" }] };

  const pA = registeredPaneSpec.onAsyncRender({ doc: mockDoc, body: bodyEl, item: itemA });
  const pB = registeredPaneSpec.onAsyncRender({ doc: mockDoc, body: bodyEl, item: itemB });
  await pB;
  const textAfterB = bodyEl.textContent;
  assert.match(textAfterB, /Beta/);
  // Now Item A resolves late — MUST be ignored!
  pendingResolveA();
  await pA;
  assert.equal(bodyEl.textContent, textAfterB, "Stale Item A async render must not overwrite Item B");

  // 3. W2-FA-43: attachNoteEditorPopup uses zotero.Promise.delay (zero bare setTimeout)
  zotero.Notes.registerEditorInstance({
    instanceID: "ed-delay",
    _initPromise: new Promise(() => {}), // never resolves -> hits zotero.Promise.delay
    _popup: null,
  });
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(delayCalls >= 1, "attachNoteEditorPopup must use zotero.Promise.delay");

  // 4. W2-FA-73: Shared _aporiaEditorSubscribers Set avoids chained monkey-patches
  assert.ok(zotero.Notes._aporiaEditorSubscribers instanceof Set);
  const peer = () => {};
  zotero.Notes._aporiaEditorSubscribers.add(peer);

  // Shutdown removes #zcp-item-pane-style (W2-FA-44) and removes ONLY our subscriber
  await host.hooks.onShutdown();
  assert.equal(styleRemoved, true, "onShutdown must remove #zcp-item-pane-style");
  assert.equal(zotero.Notes._aporiaEditorSubscribers.size, 1);
  assert.equal(zotero.Notes._aporiaEditorSubscribers.has(peer), true);
  assert.equal(renderedTexts.length, 0);
});
