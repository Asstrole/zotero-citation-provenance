<div align="center">

<img src="docs/aporia-atelier-pill.svg" width="308" alt="Aporia Atelier">
<br>
<img src="docs/aporia-atelier-orb.svg" width="140" alt="Aporia Atelier Emblem (Beta)">
<br>
<img src="docs/release-date-badge.svg" height="26" alt="Public Beta · Zotero 7–11 &amp; Obsidian">

<h1>Citation Provenance</h1>

<img src="docs/layer-badge.svg" height="26" alt="L4 · AUDIT">

<p><strong>Layer 4 · Verbatim Audit Suite Plugin for Aporia Atelier</strong><br>
<sub>Zotero 7–11 · <code>v1.1.12</code> · Local-First · Verbatim-Grounded · Companion: <a href="https://github.com/Asstrole/obsidian-citation-provenance">Obsidian Edition</a></sub></p>

<p><sub><a href="https://github.com/Asstrole/obsidian-taxonomy-zotero-sync">L0 · Zotero Desk</a> · <a href="https://github.com/Asstrole/zotero-library-sentinel">L0 · Sentinel</a> · <a href="https://github.com/Asstrole/zotero-taxonomy-notetaker">L1 · Note-Taker</a> · <a href="https://github.com/Asstrole/zotero-qualitative-studio">L1.5 · Qualitative</a> · <a href="https://github.com/Asstrole/zotero-taxonomy-triage">L2 · Triage</a> · <a href="https://github.com/Asstrole/zotero-taxonomy-constellation">L3 · Constellation</a> · <a href="https://github.com/Asstrole/zotero-evidence-loom">L3.5 · Loom</a> · <strong>L4 · Provenance</strong> · <a href="https://github.com/Asstrole/zotero-atelier-organon">L5 · Organon</a> · <a href="https://github.com/Asstrole/obsidian-vault-fleet-sync">Fleet Sync</a> · <a href="https://github.com/Asstrole/aporia-atelier-mcp">MCP</a></sub></p>

<p><sub><strong>Jump to:</strong> <a href="#whats-new-in-v1112">What's New</a> · <a href="#60-second-quick-start">60s Demo &amp; Quick Start</a> · <a href="#key-capabilities">Features</a> · <a href="#privacy--network-disclosure">Privacy &amp; Security</a> · <a href="TESTING.md">Testing &amp; Status</a> · <a href="#citing-in-academic-work-apa-7th--bibtex">Cite (APA 7)</a> · <a href="CHANGELOG.md">Changelog</a></sub></p>

</div>

<!-- AA_BETA_CALLOUTS_START -->
<table>
  <tr>
    <td width="86" align="center" valign="middle"><img src="docs/bento-beta-alert.svg" width="72" alt="Beta Alert"></td>
    <td valign="middle"><strong>ALERT:</strong> This software is in <strong>Public Beta</strong>. Core workflows are feature-complete and heavily tested, though rough edges may remain: back up your vault and Zotero library first, and press <code>F4</code> (<strong>Organon Suite Doctor</strong>) or use the built-in reporting tools to file PII-scrubbed feedback effortlessly.</td>
  </tr>
  <tr>
    <td width="86" align="center" valign="middle"><img src="docs/bento-suite-install.svg" width="72" alt="Suite Quick Install"></td>
    <td valign="middle"><strong>NOTE:</strong> Bootstrap <strong>Vault Fleet Sync</strong> or <strong>Taxonomy Triage</strong> via <strong>BRAT</strong> (or a GitHub Release <code>.xpi</code> / <code>.zip</code>), then copy companion BRAT slugs in 1 click (or download Zotero <code>.xpi</code> releases) from <strong>Vault Fleet Sync</strong> or <strong>Taxonomy Triage&#39;s Command Center (Cockpit Tab)</strong>. Suggestions and feedback are encouraged for future updates.</td>
  </tr>
</table>
<!-- AA_BETA_CALLOUTS_END -->

**Layer 4 of the Aporia Atelier Suite**: audit Zotero synthesis notes (`#notebooklm-synthesis`, `#ai-summary`, `#constellation-report`), collection note sets, local **`.docx` / `.odt` (with live Zotero `CSL_CITATION` fields)**, `.md`/`.txt` drafts, and pasted Word/Google Docs prose for **verbatim quote accuracy**, **printed page-locator integrity**, **reference-list completeness**, **offline `Zotero.Retractions` watch status**, and **opt-in Crossref / OpenAlex retraction & preprint-upgrade alerts**.

Reuses the exact byte-identical `provenance-core.js` engine shared with [`obsidian-citation-provenance`](https://github.com/Asstrole/obsidian-citation-provenance) (`cmp -s` verified).

![Citation Provenance Auditor Zotero Workspace Preview](docs/zotero-provenance-preview.svg)

---

### What's New in v1.1.12

- **Harmonized `Citation Provenance` Display Name, Cross-OS Linked-File Hardening & Dual-Open `[Open PDF (p. X) | ⧉]` Pop-Outs:** Unified the user-facing display name to **Citation Provenance**, guarded `PathUtils.filename` against Windows-migrated linked attachments on Linux/macOS, and paired audited claim and bibliography rows with Dual-Open **`[Open PDF (p. X) | ⧉]`** standalone Reader window clusters.
- **`100%` Zero-`<select>`/`<menulist>` Zotero Avionics Selectors, Atomic `.tmp`/`.bak` Atelier Cart & Upgraded `[?]` Studio Guides:** Replaced all native `<select>`/`<menulist>` menus with Dark/Light Zotero Avionics selectors + Dark-GTK surface luminance Light-Mode guards, added atomic `.tmp`/`.bak` cross-session `[🛒]` Atelier Cart persistence & the `41`-module in-suite Organon Component Picker, and refreshed `[?]` Visual Studio Guides.

### What's New in v1.1.0

- **`.docx` / `.odt` Zotero `CSL_CITATION` Manuscript Auditing & Inline Item-Pane Diff Cards:** Synced pure-JS PKZIP DEFLATE `.docx`/`.odt` audit engine (`provenance-core.js`, including **APA 7 §8.6** secondary-citation exclusion for `as cited in` and continuous printed journal page offset inference) and added collapsible quote-variance, wrong-page, and missing-page-locator diff cards directly inside Zotero's `Provenance Shield` Item Pane.
- **`📜 L4 Study Chronicle` Recording, Archival `@media print` Certificates, `L4` Share Cart & `F4` Suite Doctor:** Records `L4 · AUDIT` integrity scores and Retraction Watch outcomes into the Zotero Study Chronicle runtime, stages Provenance Certificates for 6-folder Colleague Share Kits (`/06_Study_Chronicle/`), enforces high-contrast light semantic tokens & Light Bento logos when printing standalone HTML certificates from dark mode, guards file imports against non-manuscript formats, and binds **`F4` Organon Suite Doctor**.
- **Unified `48×30` Inline-`<svg>` Item-Pane Header, `3×2` 6-Lamp `Provenance Shield` & Purple `?` Guide:** Standardized compact `48×30` inline Dark/Light `<svg>` Bento + micro `L4 AUDIT` stage pill + `3×2` 6-Lamp `Provenance Shield` Avionics Annunciator in the Item Pane, and added clickable `Aporia Atelier` top-right corner seals across the Audit Workspace and Settings pane.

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
2. In Zotero 7–11, open **Tools → Plugins → ⚙️ → Install Plugin From File…** and select `zotero-citation-provenance.xpi`.
3. Use any entry point:
   - **Right-click a Note or Item:** `🛡️ Audit Note for Citation Provenance` or `🛡️ Check Item Retractions & Preprint Status`.
   - **Right-click a Collection:** `🛡️ Audit Collection Notes for Citation Provenance`.
   - **Tools Menu:** `🛡️ Citation Provenance Auditor — Audit Pasted Draft or File…` (supports `.md`, `.txt`, Word `.docx`, LibreOffice `.odt`, and pasted Word/Google Docs text).
   - **Item Info Pane:** Compact **`48×30` inline Dark/Light `<svg>` Bento + micro `L4 AUDIT` stage pill + `3×2` 6-Lamp `Provenance Shield` Annunciator** showing last score, offline retraction status, preprint-upgrade alert, and 1-click actions.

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

## Aporia Atelier Suite

| Layer | Zotero 7–11 Plugin | Obsidian / MCP Companion |
| :---: | :--- | :--- |
| **L0** — Library & Hygiene | [zotero-library-sentinel](https://github.com/Asstrole/zotero-library-sentinel) (`v1.3.14`) | [obsidian-taxonomy-zotero-sync](https://github.com/Asstrole/obsidian-taxonomy-zotero-sync) (`v1.18.14`) |
| **L1** — Coding & Note Highlights | [zotero-taxonomy-notetaker](https://github.com/Asstrole/zotero-taxonomy-notetaker) (`v1.16.11`) | [obsidian-taxonomy-notetaker](https://github.com/Asstrole/obsidian-taxonomy-notetaker) (`v1.16.11`) |
| **L1.5** — Plain-Markdown & Zotero CAQDAS | [zotero-qualitative-studio](https://github.com/Asstrole/zotero-qualitative-studio) (`v1.0.7`) | [obsidian-qualitative-studio](https://github.com/Asstrole/obsidian-qualitative-studio) (`v1.3.11`) |
| **L2** — Verbatim Taxonomy Triage & Command Center | [zotero-taxonomy-triage](https://github.com/Asstrole/zotero-taxonomy-triage) (`v1.32.12`) | [obsidian-taxonomy-triage](https://github.com/Asstrole/obsidian-taxonomy-triage) (`v1.33.11`) |
| **L3** — Cross-Corpus Epistemic Synthesis | [zotero-taxonomy-constellation](https://github.com/Asstrole/zotero-taxonomy-constellation) (`v1.6.12`) | [obsidian-taxonomy-constellation](https://github.com/Asstrole/obsidian-taxonomy-constellation) (`v1.12.12`) |
| **L3.5** — Manuscript Loom & R&R Studio | [zotero-evidence-loom](https://github.com/Asstrole/zotero-evidence-loom) (`v1.0.7`) | [obsidian-evidence-loom](https://github.com/Asstrole/obsidian-evidence-loom) (`v1.4.11`) |
| **L4** — Citation Provenance & Retraction Shield | **zotero-citation-provenance** (`v1.1.12`, *this repo*) | [obsidian-citation-provenance](https://github.com/Asstrole/obsidian-citation-provenance) (`v1.7.11`) |
| **L5** — AI Workbench, Fleet & MCP | [zotero-atelier-organon](https://github.com/Asstrole/zotero-atelier-organon) (`v1.1.11`) | [obsidian-atelier-organon](https://github.com/Asstrole/obsidian-atelier-organon) (`v1.0.11`) · [Vault Fleet Sync](https://github.com/Asstrole/obsidian-vault-fleet-sync) (`v2.0.11`) · [MCP](https://github.com/Asstrole/aporia-atelier-mcp) (`v1.2.0` · 33 tools · 6 resources) |

---

## Citing in Academic Work (APA 7th & BibTeX)

Machine-readable citation metadata is available in [`CITATION.cff`](CITATION.cff) (used by GitHub's *Cite this repository* sidebar), and offline test scope plus Public Beta limitations are documented in [`TESTING.md`](TESTING.md).

**APA 7th Edition (§10.10 Computer Software):**
> Aporia Atelier. (2026). *Citation Provenance for Zotero 7–11* (Version 1.1.12) [Computer software]. https://github.com/Asstrole/zotero-citation-provenance

**BibTeX:**
```bibtex
@software{aporia_atelier_zotero_citation_provenance_2026,
  author  = {{Aporia Atelier}},
  title   = {Citation Provenance for Zotero 7--11},
  version = {1.1.12},
  year    = {2026},
  url     = {https://github.com/Asstrole/zotero-citation-provenance},
  license = {MIT}
}
```

**Sample Methods-Section Transparency Note (adapt as needed):**
> Literature organization and quote-to-source verification were conducted locally using *Citation Provenance Auditor for Zotero 7–11* (Aporia Atelier, 2026). Direct quotations and page locators were verified deterministically against local source documents prior to manuscript compilation. *(If optional LLM features were used, specify the model/provider and note that model outputs were checked against deterministic text-layer matching and researcher review; if offline mode was used, note that zero external LLM or cloud requests were executed.)*

## Development & Verification

```bash
make test                                              # node --test test/*.test.js
PII_PATTERNS_FILE=/path/to/.pii-patterns python3 build.py
node scripts/pii-gate.mjs
```

Licensed under the [MIT License](LICENSE).
