# Contributing to Citation Provenance Auditor for Zotero 7–11

Thank you for contributing to **Citation Provenance Auditor for Zotero 7–11** (Layer 4 · Verbatim Quote & Provenance Verification of the **Aporia Atelier** Scholarly Research Suite).

## Reporting Bugs & Feature Suggestions

- **Recommended (1-Click Scrubbed Diagnostics):** Press **`F4`** (or click the emerald Stethoscope **Suite Doctor** / **`BETA`** header button) inside Obsidian or Zotero to run `$0.00` offline diagnostics, optionally attach `160+`/`110+`-selector privacy-blurred screenshots via **Capture Cart 2.0** (pasted/attached images display an explicit **`⚠️ Unredacted`** badge until scrubbed in 1 click via batch **`✨ Smart Black-out (N)`**), and click **`↗ Open Pre-Filled on GitHub`**. Suite Doctor automatically strips API keys, filesystem paths, emails, library IDs, and note prose.
- **Manual GitHub Issue:** Include your OS, Obsidian or Zotero version, plugin version, and minimal anonymized steps to reproduce (never paste API keys, real participant names, or private manuscript prose).

## Local Development & Verification

```bash
git clone https://github.com/Asstrole/zotero-citation-provenance.git
cd zotero-citation-provenance
make test
python3 build.py
node scripts/pii-gate.mjs
```

## Architecture & Quality Guidelines

- Keep `src/core/provenance-core.js` byte-identical (`cmp -s`) with `obsidian-citation-provenance`.
- Check Zotero's built-in offline `Zotero.Retractions` database before any opt-in network lookup, and transmit bare DOIs only after explicit user confirmation.
- Ensure standalone HTML certificates work offline with zero external CDNs and clean `@media print` light-paper tokens.
- **Shared Module Byte-Parity (`cmp -s`):** Shared pure-JS cores and cross-app `pipeline-guide-*` modules across the 16-repository Aporia Atelier suite must remain byte-identical across every consuming repository and pass all unit tests + Zero-PII checks before opening a pull request.

## Pull Requests

1. Fork the repository and create a focused branch from `main`.
2. Add or update unit tests using synthetic, zero-PII fixtures for any behavioral change.
3. Verify all build, test, and privacy checks above pass with zero errors before submitting your pull request.
