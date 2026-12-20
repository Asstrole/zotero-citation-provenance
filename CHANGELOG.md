# Changelog

## 1.0.0 (2026-12-20)

- Initial public release of **Citation Provenance Auditor** (`zotero-citation-provenance@asstrole`, Layer 4 of the Asstrole Researcher Suite) for Zotero `6.999`–`10.*`.
- Byte-identical `addon/content/provenance-core.js` shared with `obsidian-citation-provenance` `1.2.0` (`cmp -s` verified).
- In-memory item index resolving `@citekey` (native `citationKey`, Better BibTeX `KeyManager`, `Extra`), `zotero://` URIs (personal & `groups/<groupID>`), and `surname + year` with optional cross-library fallback.
- 3-tier source resolution cascade: PDF.js text layer (`getTextContent()` + `getPageLabels()`, 24-entry LRU keyed by `(libraryID, attachmentKey, mtime)`), `Zotero.Fulltext` fallback (`\f` or unpaged), and child annotations fallback (`partial: true`).
- Offline `Zotero.Retractions` watch check before any network call, plus opt-in user-triggered Crossref + OpenAlex bare-DOI shield with mandatory XHTML confirmation modal and session `shieldCache`.
- Standalone OLED `#05070a` Audit Window with Amber Shield Bento SVG identity, 4 recessed tabs, `144×56` accented banners, segmented filter pill counts (`.is-zero` muted), collapsible Source Evidence drawer with vertical rail, draggable vertical/horizontal split resizers, `border-bottom` variance diffs, `Open PDF p. X`, `Select Item`, Light/Dark toggle, and `@media print` paper styles.
- `Zotero.MenuManager.registerMenu` hooks with XUL fallback, `Zotero.ItemPaneManager.registerSection` (`citation-provenance-shield`), Fluent `citation-provenance.ftl`, opt-in `#citation-provenance` / `#provenance-*` tag replacement, and certificate exports (Zotero Note, standalone OLED `.html`, formula-safe `.csv`, `.md`).
- Self-bootstrapping `Zotero.ResearcherSuiteRegistry` Layer 4 contract (`getHealth`, `auditNoteItem`, `auditActiveDraft`, `getLastAuditForFile`, `getItemIntegrityStatus`, `getActions`).
