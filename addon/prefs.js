// Default preferences for Citation Provenance Auditor (extensions.zotero.citation-provenance.*)

// ── Quote Detection & Library Scope ─────────────────────────────────────────
pref("extensions.zotero.citation-provenance.minQuoteWords", 4);
pref("extensions.zotero.citation-provenance.ignoreSecondaryCitationsInQuotes", true);
pref("extensions.zotero.citation-provenance.crossLibraryFallback", true);
pref("extensions.zotero.citation-provenance.includeSubcollections", true);

// ── Source Text Resolution Cascade ──────────────────────────────────────────
pref("extensions.zotero.citation-provenance.usePdfTextLayer", true);
pref("extensions.zotero.citation-provenance.openPdfForExtraction", false);
pref("extensions.zotero.citation-provenance.closeReaderAfter", true);
pref("extensions.zotero.citation-provenance.useFulltextFallback", true);
pref("extensions.zotero.citation-provenance.useAnnotationsFallback", true);

// ── Integrity Shield (Offline Retraction Watch + Opt-In Crossref/OpenAlex) ──
pref("extensions.zotero.citation-provenance.useLocalRetractions", true);
pref("extensions.zotero.citation-provenance.confirmBeforeNetwork", true);
pref("extensions.zotero.citation-provenance.useCrossref", true);
pref("extensions.zotero.citation-provenance.useOpenAlex", true);
pref("extensions.zotero.citation-provenance.mailto", "");

// ── Opt-In Tag Write-Back, Certificates & Appearance ────────────────────────
pref("extensions.zotero.citation-provenance.writeAuditTags", false);
pref("extensions.zotero.citation-provenance.reportCollection", "🛡️ Provenance Reports");
pref("extensions.zotero.citation-provenance.window.theme", "auto");
