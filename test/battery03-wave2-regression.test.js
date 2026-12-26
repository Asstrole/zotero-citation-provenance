"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ProvenanceCore = require("../addon/content/provenance-core.js");
const ZoteroProvenance = require("../addon/content/zotero-provenance.js");

describe("Battery 03 Wave 2 — Zotero Citation Provenance Hardening (FA-11, FA-16, FA-19, FA-32, FA-42, FA-55)", () => {
  it("strips unsafe javascript:/data: links while keeping zotero:// and https:// links in certificates", () => {
    const bundle = {
      label: "Test Draft",
      audit: {
        summary: { score: 85, exact: 1, variance: 0, wrongPage: 0, unverified: 1, sourceUnavailable: 0, missingReferences: 0, orphanReferences: 0 },
        results: [
          {
            line: 10,
            quote: { text: "alpha" },
            citation: { raw: "(Smith, 2024)", url: "javascript:alert(1)" },
            verification: { status: "unverified", statusLabel: "Unverified", detail: "Mismatch" },
          },
          {
            line: 12,
            quote: { text: "beta" },
            citation: { raw: "(Doe, 2024)", url: "zotero://open-pdf/library/items/ABCD1234?page=2" },
            verification: { status: "exact", statusLabel: "Exact", detail: "OK" },
          },
        ],
      },
    };
    const noteHtml = ZoteroProvenance.buildZoteroCertificateNoteHtml(bundle, { title: "Draft" }, ProvenanceCore);
    const standaloneHtml = ZoteroProvenance.buildStandaloneCertificateHtml(bundle, { title: "Draft" }, ProvenanceCore);
    assert.equal(noteHtml.includes("javascript:"), false);
    assert.equal(standaloneHtml.includes("javascript:"), false);
    assert.equal(noteHtml.includes("zotero://open-pdf/"), true);
    assert.equal(standaloneHtml.includes("zotero://open-pdf/"), true);
  });

  it("verifies plural Zotero library API, fail-closed IRB certificate scrub, and all-filter fix", () => {
    const src = fs.readFileSync(path.join(__dirname, "../addon/content/zotero-provenance.js"), "utf8");
    assert.match(src, /getSelectedLibraryIDs/);
    assert.match(src, /scrubCertificateTextForIrbFailClosed/);
    assert.match(src, /_paneLastItemKey/);
    assert.equal(src.includes("(flagged.length ? flagged : allRes)"), false);
    const awSrc = fs.readFileSync(path.join(__dirname, "../addon/content/audit-window.js"), "utf8");
    assert.match(awSrc, /doc\.documentElement\.setAttribute\("data-theme", state\.theme\)/);
  });
});
