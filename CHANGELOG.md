# Changelog

## 1.0.2 (2026-12-20)

- **Fix Audit Window dropping behind Zotero on KDE Plasma 6 / Wayland (`addon/content/zotero-provenance.js`):** Switched `openDialog()` features from `chrome,dialog=no,...` to **`chrome,dialog,dependent,...`** (matching `zotero-taxonomy-triage` `v1.4.3`), so the non-modal Audit Workspace stays stacked above Zotero.
- **Silent headless PDF extraction (`addon/content/zotero-provenance.js`, `addon/prefs.js`, `addon/content/preferences.xhtml`):** Added Tier 1B headless `Zotero.PDFWorker.getFullText(att.id, null, true)` (`\f`-delimited page text extracted off the UI thread with zero reader tabs opened and zero focus theft), checked already-open reader tabs first (Tier 1A), and changed `openPdfForExtraction` default to `false` (opt-in Tier 1C fallback only, keeping `auditWin.focus()` restored).
- Added regression test in `test/zotero-adapter.test.js` covering headless `Zotero.PDFWorker` (`0` `Reader.open` calls) and `chrome,dialog,dependent` window stacking.

## 1.0.1 (2026-12-20)

- **Fix missing right-click context menu on Zotero 8/10 (`addon/content/zotero-provenance.js`):** Removed disallowed top-level `{ menuType: "separator" }` entries from `GROUPED_TARGETS` (`main/library/item` and `main/library/collection`), which Zotero 10.0.8's `MenuManager` silently rejects (Zotero inserts its own group separator automatically).
- **Hardened registration & fallback:** Updated `onShowing` to use `ctx.setVisible(...)` when available, resolved Zotero 10 `collectionTreeRows` in `zcp-collection-menu`, verified all 3 menus register (unregistering partial entries and falling back to XUL if any fails), injected Fluent `.ftl` before registering menus/item pane, and returned an explicit boolean from `ItemPaneManager` `onItemChange`.
- Added regression test in `test/zotero-adapter.test.js` enforcing Zotero 10's `GROUPED_TARGETS` rule.

## 1.0.0 (2026-12-20)

- Initial public release of **Citation Provenance Auditor** (`zotero-citation-provenance@asstrole`, Layer 4 of the Asstrole Researcher Suite) for Zotero `6.999`–`10.*`.
- Byte-identical `addon/content/provenance-core.js` shared with `obsidian-citation-provenance` `1.2.0` (`cmp -s` verified).
- In-memory item index resolving `@citekey` (native `citationKey`, Better BibTeX `KeyManager`, `Extra`), `zotero://` URIs (personal & `groups/<groupID>`), and `surname + year` with optional cross-library fallback.
- 3-tier source resolution cascade: PDF.js text layer (`getTextContent()` + `getPageLabels()`, 24-entry LRU keyed by `(libraryID, attachmentKey, mtime)`), `Zotero.Fulltext` fallback (`\f` or unpaged), and child annotations fallback (`partial: true`).
- Offline `Zotero.Retractions` watch check before any network call, plus opt-in user-triggered Crossref + OpenAlex bare-DOI shield with mandatory XHTML confirmation modal and session `shieldCache`.
- Standalone OLED `#05070a` Audit Window with Amber Shield Bento SVG identity, 4 recessed tabs, `144×56` accented banners, segmented filter pill counts (`.is-zero` muted), collapsible Source Evidence drawer with vertical rail, draggable vertical/horizontal split resizers, `border-bottom` variance diffs, `Open PDF p. X`, `Select Item`, Light/Dark toggle, and `@media print` paper styles.
- `Zotero.MenuManager.registerMenu` hooks with XUL fallback, `Zotero.ItemPaneManager.registerSection` (`citation-provenance-shield`), Fluent `citation-provenance.ftl`, opt-in `#citation-provenance` / `#provenance-*` tag replacement, and certificate exports (Zotero Note, standalone OLED `.html`, formula-safe `.csv`, `.md`).
- Self-bootstrapping `Zotero.ResearcherSuiteRegistry` Layer 4 contract (`getHealth`, `auditNoteItem`, `auditActiveDraft`, `getLastAuditForFile`, `getItemIntegrityStatus`, `getActions`).
