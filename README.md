# Citation Provenance Auditor for Zotero 7+ (`v1.0.0`)

**Layer 4 of the Asstrole Researcher Suite**: audit Zotero synthesis notes (`#notebooklm-synthesis`, `#ai-summary`, `#constellation-report`), collection note sets, local `.md`/`.txt` drafts, and pasted Word/Google Docs prose for **verbatim quote accuracy**, **printed page-locator integrity**, **reference-list completeness**, **offline `Zotero.Retractions` watch status**, and **opt-in Crossref / OpenAlex retraction & preprint-upgrade alerts**.

Reuses the exact byte-identical `provenance-core.js` engine shared with [`obsidian-citation-provenance`](https://github.com/Asstrole/obsidian-citation-provenance) (`cmp -s` verified).

![Citation Provenance Auditor Zotero Workspace Preview](docs/zotero-provenance-preview.svg)

---

## Key Capabilities

- **3-Tier In-Memory Source Resolution Cascade (Zero HTTP Loopback):**
  1. **PDF.js Text Layer** (`getTextContent()` + `getPageLabels()`) cached in a **24-entry LRU** keyed by `(libraryID, attachmentKey, mtime)`.
  2. **`Zotero.Fulltext` Fallback** (splits on `\f` form feeds when present; otherwise marks source unpaged so no false `wrong-page` warnings fire).
  3. **Child Annotation Fallback** (`item.getAnnotations()`, marked `partial: true`).
- **Personal & Group Library URI Routing:** Resolves `@citekey` (native `citationKey`, Better BibTeX `KeyManager`, or `Extra: Citation Key:`), `zotero://` item keys (honoring `libraryID` and `groups/<groupID>`), and `surname + year` within the note's library with optional cross-library fallback.
- **Offline-First Integrity Shield:** Checks Zotero's built-in offline `Zotero.Retractions` database before any network call. Opt-in **Crossref** and **OpenAlex** checks require an explicit user action plus a confirmation modal listing exact DOI count and target hosts, transmitting **bare DOIs only**.
- **Standalone OLED `#05070a` Audit Workspace:** 4 recessed tabs (`Findings`, `Retractions & Shield`, `Per-File / Notes`, `Certificates`), Amber Shield Bento SVG identity, `Light / Dark / Print` modes, draggable vertical/horizontal split resizers (double-click to reset), collapsible Source Evidence drawer with vertical rail, `border-bottom` variance diffs, and clickable `Open PDF p. X` (`Zotero.Reader.open`) + `Select Item`.
- **Opt-In Tag Write-Back & Certificates:**
  - `#citation-provenance` + exactly one status tag (`#provenance-pass`, `#provenance-warn`, `#provenance-preprint-upgraded`, `#provenance-concern`, or `#provenance-retracted`, replacing prior status tags).
  - `#citation-provenance` Zotero Note, standalone OLED `.html` (zero external CDNs), formula-safe `.csv`, and portable `.md`.
- **Closed-Loop Suite Contract (`Zotero.ResearcherSuiteRegistry` Layer 4):** Self-bootstraps the registry if absent and exposes `getHealth`, `auditNoteItem`, `auditActiveDraft`, `getLastAuditForFile`, `getItemIntegrityStatus`, and `getActions` for Layer 2 (`Taxonomy Triage`) and Layer 3 (`Taxonomy Constellation`).

![Source Resolution Cascade and Integrity Shield Pipeline](docs/zotero-source-pipeline.svg)

---

## 60-Second Quick Start

1. Download **`zotero-citation-provenance.xpi`** from the latest GitHub Release (or build locally with `python3 build.py`).
2. In Zotero 7+, open **Tools → Plugins → ⚙️ → Install Plugin From File…** and select `zotero-citation-provenance.xpi`.
3. Use any entry point:
   - **Right-click a Note or Item:** `🛡️ Audit Note for Citation Provenance` or `🛡️ Check Item Retractions & Preprint Status`.
   - **Right-click a Collection:** `🛡️ Audit Collection Notes for Citation Provenance`.
   - **Tools Menu:** `🛡️ Citation Provenance Auditor — Audit Pasted Draft or File…` (supports `.md`, `.txt`, and pasted Word/Google Docs text).
   - **Item Info Pane:** Compact **`🛡️ Provenance Shield`** section showing last score, offline retraction status, preprint-upgrade alert, and 1-click actions.

---

## Zotero-Only vs. Hybrid Zotero + Obsidian

| Workflow | Requirements | What You Get |
|---|---|---|
| **Zotero-Only** | `zotero-citation-provenance.xpi` | Full in-memory PDF.js / Fulltext / annotation verification, offline `Zotero.Retractions`, opt-in Crossref + OpenAlex shield, standalone OLED Audit Workspace, `#provenance-*` tags, Zotero Note / OLED `.html` / `.csv` / `.md` certificates. |
| **Hybrid Zotero + Obsidian** | + `obsidian-citation-provenance` | Byte-identical `provenance-core.js` engine (`cmp -s`), consistent `#provenance-*` ↔ `tct_audit` severity schema (`retracted > concern > preprint-upgraded > warn > pass`), and shared Markdown/CSV certificate format. |

---

## Privacy & Network Disclosure

| Component | Network Traffic | Data Transmitted |
|---|---|---|
| Citation extraction, quote verification, page-locator check, reference cross-check | **None** (100% local pure JS) | None |
| Source text resolution (PDF.js, `Zotero.Fulltext`, annotations) | **None** (100% in-memory Zotero APIs) | None |
| `Zotero.Retractions` local check | **None** (built-in offline Zotero database) | None |
| Opt-in Crossref (`api.crossref.org`) & OpenAlex (`api.openalex.org`) shield | **User-triggered only**, after confirm modal | **Bare DOIs only** (plus optional `mailto` if configured). Zero note prose, titles, or local paths. |
| Certificates (Zotero Note, `.html`, `.csv`, `.md`) | **None** (zero external CDNs, fonts, or scripts) | None |
| Zotero add-on updater (`manifest.json` `update_url`) | Standard Zotero update check | Standard add-on version check only |

---

## Asstrole Researcher Suite

| Layer | Zotero 7+ Plugin | Obsidian Plugin |
| :---: | :--- | :--- |
| **Layer 1** — Coding & Note Highlights | [zotero-taxonomy-notetaker](https://github.com/Asstrole/zotero-taxonomy-notetaker) | [obsidian-taxonomy-notetaker](https://github.com/Asstrole/obsidian-taxonomy-notetaker) |
| **Layer 2** — Verbatim PDF Triage, Visual Books & Command Center | [zotero-taxonomy-triage](https://github.com/Asstrole/zotero-taxonomy-triage) | [obsidian-taxonomy-triage](https://github.com/Asstrole/obsidian-taxonomy-triage) |
| **Layer 3** — Cross-Corpus Epistemic Synthesis | [zotero-taxonomy-constellation](https://github.com/Asstrole/zotero-taxonomy-constellation) | [obsidian-taxonomy-constellation](https://github.com/Asstrole/obsidian-taxonomy-constellation) |
| **Layer 4** — Citation Provenance & Retraction Shield | **zotero-citation-provenance** | [obsidian-citation-provenance](https://github.com/Asstrole/obsidian-citation-provenance) |

---

## Development & Verification

```bash
make test                                              # node --test test/*.test.js
PII_PATTERNS_FILE=/path/to/.pii-patterns python3 build.py
node scripts/pii-gate.mjs
```

Licensed under the [MIT License](LICENSE).
