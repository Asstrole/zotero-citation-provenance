/* Citation Provenance Auditor for Zotero 7+ — Layer 4 Host Adapter & Suite Integration (MIT)
 * Dual-mode: exports pure helpers + createProvenanceAdapter via module.exports for Node tests,
 * and initializes Zotero.CitationProvenance when loaded by addon/bootstrap.js.
 */
/* global Zotero, Services, Components, IOUtils, rootURI, addonID, addonVersion, CitationProvenanceCore */
(function (root) {
  "use strict";

  const PREF_PREFIX = "extensions.zotero.citation-provenance.";
  const PLUGIN_ID = "zotero-citation-provenance";
  const DEFAULT_ADDON_ID = "zotero-citation-provenance@asstrole";
  const DEFAULT_VERSION = "1.1.10";
  const MAX_SOURCE_CACHE = 24;
  const PROVENANCE_TAG = "#citation-provenance";
  const CERTIFICATE_TAG = "#provenance-certificate";
  const STATUS_TAGS = Object.freeze({
    pass: "#provenance-pass",
    warn: "#provenance-warn",
    "preprint-upgraded": "#provenance-preprint-upgraded",
    concern: "#provenance-concern",
    retracted: "#provenance-retracted",
  });
  const STATUS_TAG_SET = new Set(Object.values(STATUS_TAGS));
  const STATUS_RANK = Object.freeze({
    pass: 0,
    clean: 0,
    "not-found": 0,
    error: 0,
    skipped: 0,
    warn: 1,
    "preprint-upgraded": 2,
    "preprint-superseded": 2,
    erratum: 3,
    concern: 3,
    retracted: 4,
  });

  const MENU_CLASS = "zcp-injected-menu";
  const TOOLS_AUDIT_DRAFT_ID = "zcp-tools-audit-draft";
  const TOOLS_OPEN_WINDOW_ID = "zcp-tools-open-window";
  const TOOLS_SETTINGS_ID = "zcp-tools-settings";
  const ITEM_SEP_ID = "zcp-item-sep";
  const ITEM_AUDIT_ID = "zcp-item-audit-note";
  const ITEM_SHIELD_ID = "zcp-item-check-shield";
  const COL_SEP_ID = "zcp-col-sep";
  const COL_AUDIT_ID = "zcp-col-audit-notes";
  const PANE_SECTION_ID = "citation-provenance-shield";
  const PANE_STYLE_ID = "zcp-item-pane-style";
  const XHTML_NS = "http://www.w3.org/1999/xhtml";

  // ── Pure Utilities ────────────────────────────────────────────────────────

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }

  function decodeHtmlEntities(str) {
    return String(str || "")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&nbsp;/gi, " ")
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&amp;/gi, "&");
  }

  function sanitizeFileName(name) {
    return (
      String(name || "Provenance_Audit")
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 96) || "Provenance_Audit"
    );
  }

  function safeGetField(item, fieldName) {
    if (!item) return "";
    if (typeof item.getField === "function") {
      try {
        const v = item.getField(fieldName, false, true);
        if (v !== undefined && v !== null) return String(v);
      } catch (_) {
        try {
          const v2 = item.getField(fieldName);
          if (v2 !== undefined && v2 !== null) return String(v2);
        } catch (__) {
          return "";
        }
      }
    }
    if (item[fieldName] !== undefined && item[fieldName] !== null) {
      return String(item[fieldName]);
    }
    return "";
  }

  function getItemTypeName(item, zotero) {
    if (!item) return "";
    if (typeof item.itemType === "string" && item.itemType) return item.itemType;
    if (typeof item.isAnnotation === "function" && item.isAnnotation()) return "annotation";
    if (typeof item.isAttachment === "function" && item.isAttachment()) return "attachment";
    if (typeof item.isNote === "function" && item.isNote()) return "note";
    if (item.itemTypeID != null && zotero && zotero.ItemTypes && typeof zotero.ItemTypes.getName === "function") {
      try {
        return String(zotero.ItemTypes.getName(item.itemTypeID) || "");
      } catch (_) {}
    }
    return "document";
  }

  function getItemTags(item) {
    if (!item) return [];
    let raw = [];
    if (typeof item.getTags === "function" && (typeof item.isDataLoaded !== "function" || item.isDataLoaded("tags"))) {
      try {
        raw = item.getTags() || [];
      } catch (_) {
        raw = [];
      }
    } else if (Array.isArray(item.tags)) {
      raw = item.tags;
    }
    return raw
      .map((t) => {
        if (typeof t === "string") return t;
        if (t && typeof t.tag === "string") return t.tag;
        return null;
      })
      .filter(Boolean);
  }

  function safeAttachmentFilename(item) {
    if (!item) return "";
    try {
      const fn = item.attachmentFilename;
      if (typeof fn === "string" && fn) return fn;
    } catch (_) {}
    try {
      const rawPath = typeof item.attachmentPath === "string" ? item.attachmentPath : "";
      if (rawPath) {
        const leaf = rawPath.replace(/^(?:attachments|storage):/i, "").split(/[/\\]/).filter(Boolean).pop();
        if (leaf) return leaf;
      }
    } catch (_) {}
    if (typeof item.filename === "string" && item.filename) return item.filename;
    return "";
  }

  function isVisualBookAttachment(item) {
    if (!item) return false;
    const fields = [
      safeAttachmentFilename(item),
      item.filename,
      safeGetField(item, "title"),
    ];
    for (let i = 0; i < fields.length; i++) {
      const val = String(fields[i] || "");
      if (val && /visual\s*book|taxonomy\s*visual|visual\s*board/i.test(val)) {
        return true;
      }
    }
    const tags = getItemTags(item);
    for (let i = 0; i < tags.length; i++) {
      const norm = String(tags[i] || "").trim().toLowerCase().replace(/^#+/, "");
      if (norm === "visual-book") return true;
    }
    return false;
  }

  const VISUAL_BOOK_LINK_LABEL_RE = /open\s+pdf\s+visual\s+book|select\s+svg\s+visual\s+board|open\s+excalidraw\s+visual\s+book/i;

  function isVisualBookLinkLabel(label) {
    return VISUAL_BOOK_LINK_LABEL_RE.test(String(label || ""));
  }

  function stripVisualBookLinks(text) {
    return String(text || "").replace(
      /\[([^\]]*(?:open\s+pdf\s+visual\s+book|select\s+svg\s+visual\s+board|open\s+excalidraw\s+visual\s+book)[^\]]*)\]\(zotero:\/\/[^)\s]+\)/gi,
      "$1"
    );
  }

  function isPdfAttachmentItem(item) {
    if (!item) return false;
    if (typeof item.isPDFAttachment === "function") {
      try {
        return Boolean(item.isPDFAttachment());
      } catch (_) {}
    }
    const ct = String(item.attachmentContentType || item.contentType || "");
    const fn = String(safeAttachmentFilename(item) || item.filename || safeGetField(item, "title") || "");
    return /application\/pdf/i.test(ct) || /\.pdf$/i.test(fn);
  }

  function resolveLibraryDescriptor(libraryID, zotero) {
    const fallbackId =
      libraryID != null
        ? Number(libraryID)
        : (zotero && zotero.Libraries && zotero.Libraries.userLibraryID) || 1;
    try {
      if (zotero && zotero.Libraries && typeof zotero.Libraries.get === "function") {
        const lib = zotero.Libraries.get(fallbackId);
        if (lib) {
          const isGroup = lib.libraryType === "group" || lib.type === "group";
          const groupID = isGroup ? String(lib.groupID || lib.id || fallbackId) : null;
          return {
            libraryID: fallbackId,
            libraryType: isGroup ? "group" : "user",
            groupID,
            libPath: isGroup && groupID ? `groups/${groupID}` : "library",
          };
        }
      }
      if (zotero && zotero.Groups && typeof zotero.Groups.getGroupIDFromLibraryID === "function") {
        const gid = zotero.Groups.getGroupIDFromLibraryID(fallbackId);
        if (gid) {
          return {
            libraryID: fallbackId,
            libraryType: "group",
            groupID: String(gid),
            libPath: `groups/${gid}`,
          };
        }
      }
    } catch (_) {}
    return {
      libraryID: fallbackId,
      libraryType: "user",
      groupID: null,
      libPath: "library",
    };
  }

  function resolveGroupLibraryID(groupID, zotero) {
    if (groupID == null || String(groupID).trim() === "") return null;
    const targetGid = String(groupID).trim();
    try {
      if (zotero && zotero.Groups && typeof zotero.Groups.getLibraryIDFromGroupID === "function") {
        const lid = zotero.Groups.getLibraryIDFromGroupID(Number(targetGid));
        if (lid != null && Number(lid) > 0) return Number(lid);
      }
    } catch (_) {}
    try {
      if (zotero && zotero.Libraries && typeof zotero.Libraries.getAll === "function") {
        const libs = zotero.Libraries.getAll() || [];
        for (const lib of libs) {
          const isGroup = lib && (lib.libraryType === "group" || lib.type === "group");
          if (isGroup && String(lib.groupID || "") === targetGid) {
            return Number(lib.libraryID != null ? lib.libraryID : lib.id);
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function parseZoteroUri(uri) {
    const raw = String(uri || "").trim();
    const m = /^zotero:\/\/(open-pdf|select)\/(library|groups\/(\d+))\/items\/([A-Za-z0-9]{8})(?:\?([^#\s]+))?/i.exec(raw);
    if (!m) return null;
    const out = {
      action: m[1].toLowerCase(),
      groupId: m[3] ? String(m[3]) : null,
      itemKey: m[4].toUpperCase(),
      page: null,
      annotationKey: null,
      raw,
    };
    if (m[5]) {
      for (const pair of m[5].split("&")) {
        const eq = pair.indexOf("=");
        const k = (eq >= 0 ? pair.slice(0, eq) : pair).toLowerCase();
        const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1)) : "";
        if (k === "page" && v) out.page = v;
        else if (k === "annotation" && v) out.annotationKey = v.toUpperCase();
      }
    }
    return out;
  }

  function buildZoteroPdfUri(libDesc, attachmentKey, pdfPage) {
    if (!attachmentKey) return null;
    const libPath = (libDesc && libDesc.libPath) || "library";
    const pagePart = pdfPage && Number(pdfPage) >= 1 ? `?page=${Math.round(Number(pdfPage))}` : "";
    return `zotero://open-pdf/${libPath}/items/${String(attachmentKey).toUpperCase()}${pagePart}`;
  }

  function buildZoteroSelectUri(libDesc, itemKey) {
    if (!itemKey) return null;
    const libPath = (libDesc && libDesc.libPath) || "library";
    return `zotero://select/${libPath}/items/${String(itemKey).toUpperCase()}`;
  }

  function extractItemCitekey(item, zotero) {
    if (!item) return "";
    const direct = safeGetField(item, "citationKey").trim();
    if (direct) return direct;
    try {
      const km = zotero && zotero.BetterBibTeX && zotero.BetterBibTeX.KeyManager;
      if (km && typeof km.get === "function" && item.id != null) {
        const rec = km.get(item.id);
        if (rec && rec.citationKey) return String(rec.citationKey).trim();
      }
    } catch (_) {}
    const extra = safeGetField(item, "extra");
    if (extra) {
      const m = /(?:^|\n)\s*(?:citation\s+key|tex\.citationkey)\s*:\s*(\S+)/i.exec(extra);
      if (m) return m[1].trim();
    }
    return "";
  }

  function extractItemDoi(item, core) {
    if (!item) return "";
    const norm = (val) => (core && typeof core.normalizeDoi === "function" ? core.normalizeDoi(val) : String(val || "").trim().toLowerCase());
    const direct = safeGetField(item, "DOI").trim();
    if (direct) return norm(direct);
    const extra = safeGetField(item, "extra");
    if (extra) {
      const m = /(?:^|\n)\s*doi\s*:\s*(\S+)/i.exec(extra);
      if (m) return norm(m[1].trim());
    }
    return "";
  }

  function extractItemCreators(item) {
    if (!item) return [];
    if (typeof item.getCreators === "function") {
      try {
        const c = item.getCreators();
        if (Array.isArray(c)) return c;
      } catch (_) {}
    }
    if (Array.isArray(item.creators)) return item.creators;
    return [];
  }

  function extractItemYear4(item) {
    const dateStr = safeGetField(item, "date");
    const m = /\b((?:1[5-9]|20)\d{2})\b/.exec(dateStr);
    return m ? m[1] : "";
  }

  function extractItemTitle(item) {
    const t = safeGetField(item, "title").trim();
    if (t) return t;
    const attFn = safeAttachmentFilename(item);
    if (attFn) return String(attFn);
    if (item && item.key) return String(item.key);
    return "Untitled Item";
  }

  function extractNoteTitle(item, fallback = "Zotero Note") {
    if (!item) return fallback;
    if (typeof item.getNoteTitle === "function") {
      try {
        const t = String(item.getNoteTitle() || "").trim();
        if (t) return t;
      } catch (_) {}
    }
    const raw = typeof item.getNote === "function" ? String(item.getNote() || "") : String(item.noteHtml || item.note || "");
    const md = extractNoteMarkdown(raw);
    const firstLine = md
      .split("\n")
      .map((l) => l.replace(/^#+\s*/, "").trim())
      .find(Boolean);
    return firstLine ? firstLine.slice(0, 100) : fallback;
  }

  /** Convert Zotero ProseMirror HTML notes into Markdown preserving links, headings, blockquotes, and lists. */
  function extractNoteMarkdown(rawHtmlOrMd) {
    const input = String(rawHtmlOrMd || "");
    if (!input.trim()) return "";
    if (!/<\/?(?:div|p|br|h[1-6]|blockquote|li|ul|ol|a|span|strong|em|b|i|pre|code)\b/i.test(input)) {
      return stripVisualBookLinks(input.replace(/\r\n/g, "\n")).trim();
    }
    let s = input.replace(/\r\n/g, "\n");
    s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
    s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
    s = s.replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const cleanHref = decodeHtmlEntities(href).trim();
      const cleanLabel = decodeHtmlEntities(String(label || "").replace(/<[^>]+>/g, "")).trim();
      if (!cleanHref) return cleanLabel;
      if (/^zotero:\/\//i.test(cleanHref)) {
        if (isVisualBookLinkLabel(cleanLabel)) return cleanLabel;
        return `[${cleanLabel || cleanHref}](${cleanHref})`;
      }
      if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(cleanHref)) {
        return cleanLabel && cleanLabel.includes("10.") ? cleanLabel : cleanHref;
      }
      return cleanLabel ? `${cleanLabel} (${cleanHref})` : cleanHref;
    });
    s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const hashes = "#".repeat(Number(lvl) || 2);
      const text = String(inner || "").replace(/<[^>]+>/g, "").trim();
      return `\n\n${hashes} ${text}\n\n`;
    });
    s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
      const cleaned = String(inner || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>\s*<p\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `> ${line}`)
        .join("\n");
      return `\n\n${cleaned}\n\n`;
    });
    s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => {
      const text = String(inner || "")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return text ? `\n- ${text}` : "";
    });
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/(?:p|div|ul|ol|tr|table|thead|tbody)>/gi, "\n\n");
    s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**");
    s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*");
    s = s.replace(/<\/?[A-Za-z][^>]*>/g, "");
    s = decodeHtmlEntities(s);
    s = stripVisualBookLinks(s);
    s = s
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/g, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return s;
  }

  function hasInlineDiffTokens(text) {
    return /\[-[\s\S]*?-\]|\{\+[\s\S]*?\+\}/.test(String(text || ""));
  }

  /** Render inline [-del-]{+ins+} diff to safe HTML using semantic .diff-del / .diff-ins classes. */
  function renderDiffHtml(detail) {
    const text = String(detail || "");
    const re = /(\[-[\s\S]*?-\]|\{\+[\s\S]*?\+\})/g;
    let last = 0;
    let out = "";
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out += escapeHtml(text.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith("[-")) {
        out += `<span class="diff-del">${escapeHtml(tok.slice(2, -2))}</span>`;
      } else {
        out += `<span class="diff-ins">${escapeHtml(tok.slice(2, -2))}</span>`;
      }
      last = m.index + tok.length;
    }
    if (last < text.length) out += escapeHtml(text.slice(last));
    return out;
  }

  // ── Amber Shield Bento SVG Brand Assets (76x46 logo + 144x56 banners) ────

  function renderProvenanceLogoBentoSvg(theme = "dark") {
    const isLight = theme === "light";
    const bg = isLight ? "#f8fafc" : "#0b101b";
    const cell = isLight ? "#ffffff" : "#111827";
    const stroke = isLight ? "#cbd5e1" : "#24324a";
    const muted = isLight ? "#64748b" : "#94a3b8";
    const acc = isLight ? "#d97706" : "#fbbf24";
    const ok = isLight ? "#059669" : "#34d399";
    const warn = isLight ? "#d97706" : "#f59e0b";
    const sky = isLight ? "#0284c7" : "#38bdf8";
    const gradId = `zcp-logo-hub-${isLight ? "light" : "dark"}`;
    const hubTop = isLight ? "#f59e0b" : "#fbbf24";
    const hubBottom = isLight ? "#92400e" : "#b45309";

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 46" width="76" height="46" role="img" aria-label="Citation Provenance Auditor logo">`,
      `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">`,
      `<stop offset="0" stop-color="${hubTop}"/><stop offset="1" stop-color="${hubBottom}"/>`,
      `</linearGradient></defs>`,
      `<rect x="0.5" y="0.5" width="75" height="45" rx="10" fill="${bg}" stroke="${stroke}" stroke-width="1"/>`,
      `<rect x="5" y="5" width="28" height="36" rx="7" fill="url(#${gradId})"/>`,
      `<path d="M19 11.5 L27 14.8 V21.5 C27 26.8 23.6 30.8 19 32.8 C14.4 30.8 11 26.8 11 21.5 V14.8 Z" fill="#ffffff" fill-opacity="0.24" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>`,
      `<path d="M15.6 22.2 L18 24.7 L22.8 19.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="M33 15.5 C36.5 15.5 36.5 11.5 40 11.5 M33 23 L40 23 M33 30.5 C36.5 30.5 36.5 34.5 40 34.5" fill="none" stroke="${acc}" stroke-width="1.25" stroke-linecap="round" stroke-opacity="0.82"/>`,
      `<circle cx="36.2" cy="23" r="1.4" fill="${acc}"/>`,
      `<rect x="40" y="5" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${ok}" stroke-opacity="0.55"/>`,
      `<rect x="43.5" y="9" width="17" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.72"/>`,
      `<circle cx="65.8" cy="10.25" r="2.2" fill="${ok}"/>`,
      `<rect x="40" y="17.75" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${warn}" stroke-opacity="0.55"/>`,
      `<rect x="43.5" y="21.75" width="14" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.72"/>`,
      `<circle cx="65.8" cy="23" r="2.2" fill="${warn}"/>`,
      `<rect x="40" y="30.5" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${sky}" stroke-opacity="0.55"/>`,
      `<rect x="43.5" y="34.5" width="11" height="2.6" rx="1.3" fill="${sky}" fill-opacity="0.9"/>`,
      `<rect x="56" y="34.5" width="5.5" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.55"/>`,
      `<circle cx="65.8" cy="35.75" r="2.2" fill="${ok}"/>`,
      `</svg>`,
    ].join("");
  }

  function renderProvenanceTabBannerSvg(tabId = "findings", theme = "dark") {
    const isLight = theme === "light";
    const bg = isLight ? "#f8fafc" : "#0b101b";
    const cell = isLight ? "#ffffff" : "#111827";
    const stroke = isLight ? "#cbd5e1" : "#24324a";
    const muted = isLight ? "#64748b" : "#94a3b8";
    const amb = isLight ? "#d97706" : "#fbbf24";
    const ok = isLight ? "#059669" : "#34d399";
    const bad = isLight ? "#dc2626" : "#f87171";
    const vio = isLight ? "#7c3aed" : "#a78bfa";
    const sky = isLight ? "#0284c7" : "#38bdf8";
    const gradTop = isLight ? "#f59e0b" : "#fbbf24";
    const gradBot = isLight ? "#92400e" : "#b45309";
    const gid = `zcp-ban-${tabId}-${isLight ? "l" : "d"}`;

    let body = "";
    if (tabId === "shield") {
      body = [
        `<rect x="8" y="8" width="38" height="40" rx="8" fill="url(#${gid})"/>`,
        `<path d="M27 15 L36 18.8 V26 C36 31.8 32 36.2 27 38.4 C22 36.2 18 31.8 18 26 V18.8 Z" fill="#ffffff" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.6"/>`,
        `<circle cx="27" cy="24.5" r="2.2" fill="#ffffff"/>`,
        `<rect x="25.7" y="28.2" width="2.6" height="5.2" rx="1.3" fill="#ffffff"/>`,
        `<path d="M46 28 H56" stroke="${amb}" stroke-width="1.5" stroke-dasharray="2.5 2"/>`,
        `<rect x="56" y="10" width="78" height="10" rx="3.5" fill="${cell}" stroke="${ok}" stroke-opacity="0.6"/>`,
        `<circle cx="64" cy="15" r="2.6" fill="${ok}"/>`,
        `<rect x="71" y="13.7" width="44" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.7"/>`,
        `<rect x="56" y="23" width="78" height="10" rx="3.5" fill="${cell}" stroke="${amb}" stroke-opacity="0.6"/>`,
        `<circle cx="64" cy="28" r="2.6" fill="${amb}"/>`,
        `<rect x="71" y="26.7" width="34" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.7"/>`,
        `<rect x="56" y="36" width="78" height="10" rx="3.5" fill="${cell}" stroke="${bad}" stroke-opacity="0.7"/>`,
        `<circle cx="64" cy="41" r="2.6" fill="${bad}"/>`,
        `<rect x="71" y="39.7" width="26" height="2.6" rx="1.3" fill="${bad}" fill-opacity="0.7"/>`,
      ].join("");
    } else if (tabId === "notes") {
      body = [
        `<rect x="8" y="8" width="38" height="40" rx="8" fill="${cell}" stroke="${sky}" stroke-opacity="0.65"/>`,
        `<rect x="14" y="15" width="24" height="3" rx="1.5" fill="${sky}"/>`,
        `<rect x="14" y="22" width="26" height="2.4" rx="1.2" fill="${muted}" fill-opacity="0.7"/>`,
        `<rect x="14" y="28" width="20" height="2.4" rx="1.2" fill="${muted}" fill-opacity="0.55"/>`,
        `<rect x="14" y="34" width="22" height="2.4" rx="1.2" fill="${amb}" fill-opacity="0.8"/>`,
        `<path d="M46 28 H58" stroke="${sky}" stroke-width="1.5"/>`,
        `<circle cx="52" cy="28" r="2.2" fill="${sky}"/>`,
        `<rect x="58" y="9" width="76" height="11" rx="3.5" fill="${cell}" stroke="${stroke}"/>`,
        `<rect x="64" y="13.2" width="46" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.7"/>`,
        `<circle cx="125" cy="14.5" r="2.8" fill="${ok}"/>`,
        `<rect x="58" y="22.5" width="76" height="11" rx="3.5" fill="${cell}" stroke="${stroke}"/>`,
        `<rect x="64" y="26.7" width="38" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.7"/>`,
        `<circle cx="125" cy="28" r="2.8" fill="${amb}"/>`,
        `<rect x="58" y="36" width="76" height="11" rx="3.5" fill="${cell}" stroke="${stroke}"/>`,
        `<rect x="64" y="40.2" width="30" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.7"/>`,
        `<circle cx="125" cy="41.5" r="2.8" fill="${sky}"/>`,
      ].join("");
    } else if (tabId === "certificates") {
      body = [
        `<rect x="8" y="8" width="38" height="40" rx="8" fill="url(#${gid})"/>`,
        `<rect x="16" y="15" width="22" height="26" rx="3" fill="#ffffff" fill-opacity="0.22" stroke="#ffffff" stroke-width="1.4"/>`,
        `<path d="M21 28 L25.5 32.5 L33 23" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<rect x="54" y="9" width="25" height="38" rx="5" fill="${cell}" stroke="${ok}" stroke-opacity="0.55"/>`,
        `<circle cx="66.5" cy="20" r="4" fill="${ok}" fill-opacity="0.25" stroke="${ok}" stroke-width="1.2"/>`,
        `<rect x="59" y="31" width="15" height="2.5" rx="1.2" fill="${muted}" fill-opacity="0.75"/>`,
        `<rect x="61" y="37" width="11" height="2.2" rx="1.1" fill="${ok}" fill-opacity="0.75"/>`,
        `<rect x="83" y="9" width="25" height="38" rx="5" fill="${cell}" stroke="${amb}" stroke-opacity="0.55"/>`,
        `<circle cx="95.5" cy="20" r="4" fill="${amb}" fill-opacity="0.25" stroke="${amb}" stroke-width="1.2"/>`,
        `<rect x="88" y="31" width="15" height="2.5" rx="1.2" fill="${muted}" fill-opacity="0.75"/>`,
        `<rect x="90" y="37" width="11" height="2.2" rx="1.1" fill="${amb}" fill-opacity="0.75"/>`,
        `<rect x="112" y="9" width="24" height="38" rx="5" fill="${cell}" stroke="${vio}" stroke-opacity="0.55"/>`,
        `<circle cx="124" cy="20" r="4" fill="${vio}" fill-opacity="0.25" stroke="${vio}" stroke-width="1.2"/>`,
        `<rect x="117" y="31" width="14" height="2.5" rx="1.2" fill="${muted}" fill-opacity="0.75"/>`,
        `<rect x="119" y="37" width="10" height="2.2" rx="1.1" fill="${vio}" fill-opacity="0.75"/>`,
      ].join("");
    } else {
      body = [
        `<rect x="8" y="8" width="38" height="40" rx="8" fill="url(#${gid})"/>`,
        `<circle cx="27" cy="28" r="11" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="3.2"/>`,
        `<circle cx="27" cy="28" r="11" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-dasharray="54 70" stroke-linecap="round" transform="rotate(-90 27 28)"/>`,
        `<rect x="54" y="10" width="82" height="10.5" rx="3.5" fill="${cell}" stroke="${ok}" stroke-opacity="0.6"/>`,
        `<rect x="60" y="14" width="44" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.75"/>`,
        `<circle cx="127" cy="15.2" r="2.6" fill="${ok}"/>`,
        `<rect x="54" y="23" width="82" height="10.5" rx="3.5" fill="${cell}" stroke="${amb}" stroke-opacity="0.6"/>`,
        `<rect x="60" y="27" width="32" height="2.6" rx="1.3" fill="${amb}" fill-opacity="0.85"/>`,
        `<rect x="95" y="27" width="22" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.5"/>`,
        `<circle cx="127" cy="28.2" r="2.6" fill="${amb}"/>`,
        `<rect x="54" y="36" width="82" height="10.5" rx="3.5" fill="${cell}" stroke="${bad}" stroke-opacity="0.65"/>`,
        `<rect x="60" y="40" width="24" height="2.6" rx="1.3" fill="${bad}" fill-opacity="0.8"/>`,
        `<rect x="88" y="40" width="26" height="2.6" rx="1.3" fill="${muted}" fill-opacity="0.45"/>`,
        `<circle cx="127" cy="41.2" r="2.6" fill="${bad}"/>`,
      ].join("");
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 56" width="144" height="56" role="img" aria-label="Citation Provenance section banner">`,
      `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${gradTop}"/><stop offset="1" stop-color="${gradBot}"/></linearGradient></defs>`,
      `<rect x="0.5" y="0.5" width="143" height="55" rx="9" fill="${bg}" stroke="${stroke}" stroke-width="1"/>`,
      body,
      `</svg>`,
    ].join("");
  }

  // ── Tag Precedence & Shield Merging ───────────────────────────────────────

  function buildAuditStatusTags(audit, shield, core, dateStr) {
    const fm = core && typeof core.buildAuditFrontmatterSummary === "function"
      ? core.buildAuditFrontmatterSummary(audit, shield, dateStr)
      : (() => {
          const s = (audit && audit.summary) || {};
          const sh = (shield && shield.summary) || {};
          let tct_audit = "pass";
          if ((sh.retracted || 0) > 0) tct_audit = "retracted";
          else if ((sh.concern || 0) + (sh.erratum || 0) > 0) tct_audit = "concern";
          else if ((sh.preprintSuperseded || 0) > 0) tct_audit = "preprint-upgraded";
          else if ((s.unverified || 0) > 0 || (s.wrongPage || 0) > 0 || (s.missingReferences || 0) > 0) tct_audit = "warn";
          return {
            audit_status: tct_audit,
            audit_score: typeof s.score === "number" ? Math.max(0, Math.min(100, Math.round(s.score))) : 100,
            audit_date: dateStr || new Date().toISOString().slice(0, 10),
          };
        })();
    const rawSt = fm.audit_status || fm.tct_audit;
    const status = STATUS_TAGS[rawSt] ? rawSt : "pass";
    return {
      status,
      provenanceTag: PROVENANCE_TAG,
      statusTag: STATUS_TAGS[status],
      tags: [PROVENANCE_TAG, STATUS_TAGS[status]],
      score: fm.audit_score !== undefined ? fm.audit_score : fm.tct_audit_score,
      date: fm.audit_date !== undefined ? fm.audit_date : fm.tct_audit_date,
      frontmatterSummary: fm,
    };
  }

  function mergeShieldResults(localShield, networkShield) {
    const byKey = new Map();
    const ingest = (sh) => {
      if (!sh || !Array.isArray(sh.results)) return;
      for (const r of sh.results) {
        if (!r) continue;
        const key = String(r.doi || r.itemKey || r.key || "").trim().toLowerCase();
        if (!key) continue;
        if (!byKey.has(key)) {
          byKey.set(key, Object.assign({}, r, { flags: Array.isArray(r.flags) ? r.flags.slice() : [], sources: Object.assign({}, r.sources || {}) }));
        } else {
          const prev = byKey.get(key);
          const prevRank = STATUS_RANK[prev.status] || 0;
          const nextRank = STATUS_RANK[r.status] || 0;
          const mergedFlags = prev.flags.concat(Array.isArray(r.flags) ? r.flags : []);
          const mergedSources = Object.assign({}, prev.sources, r.sources || {});
          const mergedLines = Array.from(new Set((prev.lines || []).concat(r.lines || [])));
          const winner = nextRank > prevRank ? r : prev;
          byKey.set(key, Object.assign({}, prev, r, winner, {
            title: prev.title || r.title || null,
            doi: prev.doi || r.doi || null,
            itemKey: prev.itemKey || r.itemKey || null,
            flags: mergedFlags,
            sources: mergedSources,
            lines: mergedLines,
            preprintServer: winner.preprintServer || prev.preprintServer || r.preprintServer || null,
          }));
        }
      }
    };
    ingest(localShield);
    ingest(networkShield);
    if (!byKey.size) return null;
    const results = [...byKey.values()];
    const count = (st) => results.filter((r) => r.status === st).length;
    return {
      checkedAt: (networkShield && networkShield.checkedAt) || (localShield && localShield.checkedAt) || new Date().toISOString(),
      results,
      summary: {
        checked: results.length,
        retracted: count("retracted"),
        concern: count("concern"),
        erratum: count("erratum"),
        preprintSuperseded: count("preprint-superseded"),
        clean: count("clean"),
        notFound: count("not-found"),
        errors: count("error"),
        localChecked: localShield && localShield.summary ? localShield.summary.localChecked || localShield.summary.checked || 0 : 0,
      },
    };
  }

  // ── ResearcherSuiteRegistry Self-Bootstrap (Compatible with Layers 2 & 3) ─

  function isLibraryEditable(libraryID, zotero) {
    if (!zotero || !zotero.Libraries) return true;
    const lid = libraryID || zotero.Libraries.userLibraryID;
    if (!lid) return true;
    try {
      const lib = typeof zotero.Libraries.get === "function" ? zotero.Libraries.get(lid) : null;
      if (!lib) return true;
      if (lib.libraryType === "feed") return false;
      if (lib.editable === false) return false;
    } catch (_) {}
    return true;
  }

  function ensureResearcherSuiteRegistry(hostObj, propName = "ResearcherSuiteRegistry") {
    const host = hostObj && (typeof hostObj === "object" || typeof hostObj === "function") ? hostObj : {};
    if (host[propName] && typeof host[propName].registerPlugin === "function") {
      const existing = host[propName];
      const extraListeners = new Set();
      const notifyExtra = (event, detail) => {
        for (const fn of [...extraListeners]) {
          try { fn(event, detail); } catch (_) {}
        }
      };
      if (typeof existing.subscribe !== "function" && typeof existing.onChange !== "function") {
        const polyListeners = new Set();
        const notifyPoly = (event, detail) => {
          for (const fn of [...polyListeners]) {
            try { fn(event, detail); } catch (_) {}
          }
        };
        existing.subscribe = function (listener) {
          if (typeof listener !== "function") return () => {};
          polyListeners.add(listener);
          extraListeners.add(listener);
          return () => {
            polyListeners.delete(listener);
            extraListeners.delete(listener);
          };
        };
        existing.onChange = existing.subscribe;
        if (!existing._aporiaNotifyingWrapped && !existing._ccNotifyingWrapped) {
          existing._aporiaNotifyingWrapped = true;
          const rawReg = existing.registerPlugin;
          const origRegister = rawReg.bind(existing);
          existing.registerPlugin = function (descriptor) {
            const res = origRegister(descriptor);
            if (res && typeof res === "object" && descriptor && typeof descriptor === "object") {
              try {
                for (const k of Object.keys(descriptor)) {
                  if (!(k in res)) res[k] = descriptor[k];
                }
              } catch (_) {}
            }
            notifyPoly("register", res || descriptor);
            return res;
          };
          if (existing.register === rawReg) existing.register = existing.registerPlugin;
          if (typeof existing.unregisterPlugin === "function") {
            const rawUnreg = existing.unregisterPlugin;
            const origUnregister = rawUnreg.bind(existing);
            existing.unregisterPlugin = function (id) {
              const res = origUnregister(id);
              notifyPoly("unregister", { id: String(id || "").trim() });
              return res;
            };
            if (existing.unregister === rawUnreg) existing.unregister = existing.unregisterPlugin;
          }
        }
      } else {
        if (typeof existing.subscribe !== "function" && typeof existing.onChange === "function") {
          existing.subscribe = existing.onChange;
        }
        if (typeof existing.onChange !== "function" && typeof existing.subscribe === "function") {
          existing.onChange = existing.subscribe;
        }
        if (!existing._aporiaExtraSubWrapped && !existing._ccExtraSubWrapped && typeof existing.subscribe === "function") {
          existing._aporiaExtraSubWrapped = true;
          const origSub = existing.subscribe.bind(existing);
          const wrappedSub = function (listener) {
            if (typeof listener !== "function") return () => {};
            extraListeners.add(listener);
            const unsubOrig = origSub(listener);
            return () => {
              extraListeners.delete(listener);
              if (typeof unsubOrig === "function") unsubOrig();
            };
          };
          existing.subscribe = wrappedSub;
          existing.onChange = wrappedSub;
        }
        if (!existing._aporiaCapPreservedWrapped && !existing._ccCapPreservedWrapped) {
          existing._aporiaCapPreservedWrapped = true;
          const rawReg = existing.registerPlugin;
          const origRegister = rawReg.bind(existing);
          existing.registerPlugin = function (descriptor) {
            const res = origRegister(descriptor);
            if (res && typeof res === "object" && descriptor && typeof descriptor === "object") {
              try {
                for (const k of Object.keys(descriptor)) {
                  if (!(k in res)) res[k] = descriptor[k];
                }
              } catch (_) {}
            }
            return res;
          };
          if (existing.register === rawReg) existing.register = existing.registerPlugin;
        }
      }
      if (typeof existing.getPlugin !== "function") {
        existing.getPlugin = function (id) {
          const cleanId = String(id || "").trim();
          const list = typeof existing.listPlugins === "function" ? existing.listPlugins() : [];
          return list.find((p) => p && String(p.id || "").trim() === cleanId) || null;
        };
      }
      if (typeof existing.registerAssetFolder !== "function" || typeof existing.listAssetFolders !== "function") {
        const extraFolders = new Map();
        if (typeof existing.registerAssetFolder !== "function") {
          existing.registerAssetFolder = function (folderPath, meta = {}) {
            const clean = String(folderPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
            if (!clean) return false;
            extraFolders.set(clean.toLowerCase(), Object.assign({ path: clean }, meta || {}));
            notifyExtra("registerAssetFolder", { path: clean });
            return true;
          };
        }
        if (typeof existing.listAssetFolders !== "function") {
          existing.listAssetFolders = function () {
            const out = new Map();
            for (const [k, v] of extraFolders.entries()) out.set(k, v);
            for (const p of typeof existing.listPlugins === "function" ? existing.listPlugins() : []) {
              const folders = [];
              if (Array.isArray(p.assetFolders)) folders.push(...p.assetFolders);
              if (typeof p.getAssetFolders === "function") {
                try {
                  const dyn = p.getAssetFolders();
                  if (Array.isArray(dyn)) folders.push(...dyn);
                } catch (_) {}
              }
              for (const f of folders) {
                const rawPath = typeof f === "string" ? f : f && f.path;
                const clean = String(rawPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
                if (!clean) continue;
                const key = clean.toLowerCase();
                if (!out.has(key)) {
                  out.set(key, {
                    path: clean,
                    pluginId: p.id,
                    category: typeof f === "object" && f ? String(f.category || "") : "",
                  });
                }
              }
            }
            return [...out.values()];
          };
        }
      }
      if (typeof existing.getEgoNeighbors !== "function") {
        existing.getEgoNeighbors = function (keyOrPath, opts = {}) {
          const list = typeof existing.listPlugins === "function" ? existing.listPlugins() : [];
          for (const p of list) {
            if (p && typeof p.getEgoNeighbors === "function") {
              try {
                const res = p.getEgoNeighbors(keyOrPath, opts);
                if (Array.isArray(res) && res.length) return res;
              } catch (_) {}
            }
          }
          return [];
        };
      }
      if (typeof existing.focusPaper !== "function") {
        existing.focusPaper = function (keyOrPath, opts = {}) {
          const list = typeof existing.listPlugins === "function" ? existing.listPlugins() : [];
          for (const p of list) {
            if (p && typeof p.focusPaper === "function") {
              try {
                return p.focusPaper(keyOrPath, opts);
              } catch (_) {}
            }
          }
          return false;
        };
      }
      return existing;
    }

    const plugins = new Map();
    const extraAssetFolders = new Map();
    const listeners = new Set();
    const notify = (event, detail) => {
      for (const fn of [...listeners]) {
        try {
          fn(event, detail);
        } catch (_) {}
      }
    };
    const registerPlugin = function (descriptor) {
      if (!descriptor || typeof descriptor !== "object" || !descriptor.id) {
        throw new Error("Suite plugin descriptor requires a non-empty id");
      }
      const id = String(descriptor.id).trim();
      const entry = Object.assign({}, descriptor, {
        id,
        name: String(descriptor.name || id).trim(),
        layer: Number.isFinite(Number(descriptor.layer)) ? Number(descriptor.layer) : 99,
        version: String(descriptor.version || "").trim(),
        assetFolders: Array.isArray(descriptor.assetFolders) ? descriptor.assetFolders.slice() : [],
        registeredAt: new Date().toISOString(),
      });
      plugins.set(id, entry);
      notify("register", entry);
      return entry;
    };
    const unregisterPlugin = function (id) {
      const key = String(id || "").trim();
      if (!plugins.has(key)) return false;
      const prev = plugins.get(key);
      plugins.delete(key);
      notify("unregister", prev);
      return true;
    };
    const listPlugins = function () {
      return [...plugins.values()].sort((a, b) => a.layer - b.layer || a.name.localeCompare(b.name));
    };
    const subscribe = function (fn) {
      if (typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    };
    const registry = {
      version: "1.3",
      plugins,
      registerPlugin,
      unregisterPlugin,
      register: registerPlugin,
      unregister: unregisterPlugin,
      getPlugin(id) {
        return plugins.get(String(id || "").trim()) || null;
      },
      listPlugins,
      list: listPlugins,
      registerAssetFolder(folderPath, meta = {}) {
        const clean = String(folderPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
        if (!clean) return false;
        extraAssetFolders.set(clean.toLowerCase(), Object.assign({ path: clean }, meta || {}));
        notify("registerAssetFolder", { path: clean });
        return true;
      },
      listAssetFolders() {
        const out = new Map();
        for (const [k, v] of extraAssetFolders.entries()) out.set(k, v);
        for (const p of plugins.values()) {
          const folders = [];
          if (Array.isArray(p.assetFolders)) folders.push(...p.assetFolders);
          if (typeof p.getAssetFolders === "function") {
            try {
              const dyn = p.getAssetFolders();
              if (Array.isArray(dyn)) folders.push(...dyn);
            } catch (_) {}
          }
          for (const f of folders) {
            const rawPath = typeof f === "string" ? f : f && f.path;
            const clean = String(rawPath || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
            if (!clean) continue;
            const k = clean.toLowerCase();
            if (!out.has(k)) {
              out.set(k, {
                path: clean,
                pluginId: p.id,
                category: typeof f === "object" && f ? String(f.category || "") : "",
              });
            }
          }
        }
        return [...out.values()];
      },
      getEgoNeighbors(keyOrPath, opts = {}) {
        for (const p of listPlugins()) {
          if (p && typeof p.getEgoNeighbors === "function") {
            try {
              const res = p.getEgoNeighbors(keyOrPath, opts);
              if (Array.isArray(res) && res.length) return res;
            } catch (_) {}
          }
        }
        return [];
      },
      focusPaper(keyOrPath, opts = {}) {
        for (const p of listPlugins()) {
          if (p && typeof p.focusPaper === "function") {
            try {
              return p.focusPaper(keyOrPath, opts);
            } catch (_) {}
          }
        }
        return false;
      },
      subscribe,
      onChange: subscribe,
    };
    host[propName] = registry;
    return registry;
  }

  // ── Certificate Generators (Zotero HTML Note + Standalone OLED HTML) ──────

  function statusDotHex(categoryOrStatus) {
    switch (categoryOrStatus) {
      case "verified":
      case "exact":
      case "clean":
      case "pass":
        return "#34d399";
      case "variance":
      case "page":
      case "wrong-page":
      case "preprint-superseded":
      case "preprint-upgraded":
      case "warn":
        return "#fbbf24";
      case "retraction":
      case "retracted":
      case "unverified":
      case "concern":
      case "erratum":
        return "#f87171";
      case "missing":
      case "orphan":
      case "uncited":
      case "missing-reference":
      case "orphan-reference":
        return "#a78bfa";
      default:
        return "#94a3b8";
    }
  }

  function isSafeCertificateHref(rawUrl) {
    const u = String(rawUrl || "").trim();
    return /^(?:zotero|https?|obsidian):\/\//i.test(u);
  }

  function buildZoteroCertificateNoteHtml(bundle, meta = {}, core) {
    const audit = bundle && bundle.audit;
    const shield = (bundle && bundle.shield) || null;
    const summary = (audit && audit.summary) || {};
    const rows = core && audit ? core.collectFindings(audit, shield) : [];
    const tagInfo = buildAuditStatusTags(audit, shield, core, meta.date);
    const title = meta.title || (bundle && bundle.label) || "Audited Draft";
    const ver = meta.version || DEFAULT_VERSION;
    const scoreHex = summary.score >= 90 ? "#047857" : summary.score >= 60 ? "#b45309" : "#b91c1c";
    const dot = (hex) => `<span style="color:${hex};">&#9679;</span>`;

    const parts = [];
    parts.push(`<div data-zcp-certificate="1" data-zcp-status="${escapeAttr(tagInfo.status)}" data-zcp-score="${escapeAttr(tagInfo.score)}">`);
    parts.push(`<h1>Academic Integrity &amp; Provenance Audit Certificate</h1>`);
    parts.push(`<p><strong>Document:</strong> ${escapeHtml(title)}<br/>`);
    parts.push(`<strong>Audit Date:</strong> ${escapeHtml(tagInfo.date)}<br/>`);
    parts.push(`<strong>Status:</strong> ${dot(statusDotHex(tagInfo.status))} <strong>${escapeHtml(tagInfo.status.toUpperCase())}</strong> (${escapeHtml(tagInfo.statusTag)})<br/>`);
    parts.push(`<strong>Integrity Score:</strong> <span style="color:${scoreHex};font-weight:700;">${escapeHtml(summary.score)}/100</span><br/>`);
    parts.push(`<strong>Tool:</strong> Citation Provenance Auditor v${escapeHtml(ver)} (Layer 4)</p>`);

    parts.push(`<h2>Summary</h2>`);
    parts.push(`<ul>`);
    parts.push(`<li>${dot("#34d399")} Exact verbatim matches: <strong>${summary.exact || 0}</strong></li>`);
    parts.push(`<li>${dot("#fbbf24")} Punctuation/case variances: <strong>${summary.variance || 0}</strong></li>`);
    parts.push(`<li>${dot("#f59e0b")} Wrong page numbers: <strong>${summary.wrongPage || 0}</strong></li>`);
    parts.push(`<li>${dot("#f87171")} Unverified quotes: <strong>${summary.unverified || 0}</strong></li>`);
    parts.push(`<li>${dot("#94a3b8")} Source text unavailable: <strong>${summary.sourceUnavailable || 0}</strong></li>`);
    parts.push(`<li>${dot("#a78bfa")} Missing / orphan references: <strong>${summary.missingReferences || 0}</strong> / <strong>${summary.orphanReferences || 0}</strong></li>`);
    if (shield && shield.summary) {
      parts.push(`<li>${dot(shield.summary.retracted > 0 ? "#f87171" : "#34d399")} Integrity Shield (${shield.summary.checked} item(s)/DOI(s)): <strong>${shield.summary.retracted || 0}</strong> retracted, <strong>${(shield.summary.concern || 0) + (shield.summary.erratum || 0)}</strong> concern/erratum, <strong>${shield.summary.preprintSuperseded || 0}</strong> preprint upgrade(s)</li>`);
    } else {
      parts.push(`<li>${dot("#94a3b8")} Retraction check: not run</li>`);
    }
    parts.push(`</ul>`);

    parts.push(`<h2>Findings</h2>`);
    if (!rows.length) {
      parts.push(`<p>No findings recorded.</p>`);
    } else {
      parts.push(`<table><thead><tr><th>Line</th><th>Finding</th><th>Citation</th><th>Page</th><th>Detail</th></tr></thead><tbody>`);
      for (const r of rows) {
        const pageStr = r.foundPage || r.claimedPage || "";
        const detHtml = hasInlineDiffTokens(r.detail) ? renderDiffHtml(r.detail) : escapeHtml(r.detail || "");
        const rawLink = r.zoteroPdfUri || r.zoteroUrl || "";
        const link = isSafeCertificateHref(rawLink) ? rawLink : "";
        const citeHtml = link
          ? `<a href="${escapeAttr(link)}">${escapeHtml(r.citation || r.title)}</a>`
          : escapeHtml(r.citation || "");
        parts.push(
          `<tr><td>${r.line || ""}</td><td>${dot(statusDotHex(r.category))} ${escapeHtml(r.title)}</td><td>${citeHtml}</td><td>${escapeHtml(pageStr)}</td><td>${detHtml}</td></tr>`
        );
      }
      parts.push(`</tbody></table>`);
    }
    parts.push(`<p><em>Automated provenance aid using normalized ligature, hyphenation, dash, quote, and whitespace folding. Verify OCR artifacts and highlight-only partial sources manually.</em></p>`);
    parts.push(`</div>`);
    return parts.join("\n");
  }

  function buildStandaloneCertificateHtml(bundle, meta = {}, core) {
    const audit = bundle && bundle.audit;
    const shield = (bundle && bundle.shield) || null;
    const summary = (audit && audit.summary) || {};
    const rows = core && audit ? core.collectFindings(audit, shield) : [];
    const shieldRows = (shield && Array.isArray(shield.results) && shield.results) || [];
    const tagInfo = buildAuditStatusTags(audit, shield, core, meta.date);
    const title = meta.title || (bundle && bundle.label) || "Audited Draft";
    const ver = meta.version || DEFAULT_VERSION;
    const score = typeof summary.score === "number" ? summary.score : 100;
    const circ = 2 * Math.PI * 18;
    const ringColor = score >= 90 ? "var(--ok)" : score >= 60 ? "var(--warn)" : "var(--bad)";
    const certDotToken = (cat) => {
      switch (cat) {
        case "verified":
        case "exact":
        case "clean":
        case "pass":
          return "var(--ok)";
        case "variance":
        case "page":
        case "wrong-page":
        case "preprint-superseded":
        case "preprint-upgraded":
        case "warn":
          return "var(--warn)";
        case "retraction":
        case "retracted":
        case "unverified":
        case "concern":
        case "erratum":
          return "var(--bad)";
        case "missing":
        case "orphan":
        case "uncited":
        case "missing-reference":
        case "orphan-reference":
          return "var(--vio)";
        default:
          return "var(--muted)";
      }
    };

    const pillClass = (cat) => {
      if (cat === "verified" || cat === "exact" || cat === "clean") return "pill is-ok";
      if (cat === "variance" || cat === "page" || cat === "wrong-page" || cat === "preprint-superseded") return "pill is-outdated";
      if (cat === "retraction" || cat === "retracted" || cat === "unverified" || cat === "concern") return "pill is-retracted";
      if (cat === "missing" || cat === "orphan" || cat === "uncited") return "pill is-missing";
      return "pill is-muted";
    };

    const findingTrs = rows.length
      ? rows
          .map((r) => {
            const detHtml = hasInlineDiffTokens(r.detail) ? renderDiffHtml(r.detail) : escapeHtml(r.detail || "");
            const rawPdfHref = r.zoteroPdfUri || r.zoteroUrl || "";
            const pdfHref = isSafeCertificateHref(rawPdfHref) ? rawPdfHref : "";
            const citeCell = pdfHref
              ? `<a href="${escapeAttr(pdfHref)}">${escapeHtml(r.citation || "Open PDF")}</a>`
              : escapeHtml(r.citation || "");
            const quoteSnippet = r.text ? `<div class="quote">${escapeHtml(r.text.length > 180 ? r.text.slice(0, 177) + "..." : r.text)}</div>` : "";
            return `<tr>
              <td class="mono">${r.line || ""}</td>
              <td><span class="${pillClass(r.category)}"><span class="dot" style="background:${certDotToken(r.category)};"></span>${escapeHtml(r.title)}</span></td>
              <td>${citeCell}</td>
              <td class="mono">${escapeHtml(r.claimedPage || "-")} / ${escapeHtml(r.foundPage || "-")}</td>
              <td>${detHtml}${quoteSnippet}</td>
            </tr>`;
          })
          .join("\n")
      : `<tr><td colspan="5" class="muted">No findings recorded.</td></tr>`;

    const shieldTrs = shieldRows.length
      ? shieldRows
          .map((s) => {
            const top = s.flags && s.flags[0];
            const detail = top
              ? top.publishedDoi
                ? `Published as ${top.publishedDoi}`
                : top.noticeDoi
                ? `Notice ${top.noticeDoi}${top.date ? " (" + top.date + ")" : ""}`
                : top.detail || ""
              : s.label || "";
            const srcStr = Object.entries(s.sources || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ");
            return `<tr>
              <td class="mono">${escapeHtml(s.doi || s.itemKey || "-")}</td>
              <td><span class="${pillClass(s.status)}"><span class="dot" style="background:${certDotToken(s.status)};"></span>${escapeHtml(s.status)}</span></td>
              <td>${escapeHtml(s.title || "")}</td>
              <td>${escapeHtml(detail)}</td>
              <td class="muted">${escapeHtml(srcStr)}</td>
            </tr>`;
          })
          .join("\n")
      : `<tr><td colspan="5" class="muted">Retraction &amp; preprint shield not run yet.</td></tr>`;

    return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Citation Provenance Certificate — ${escapeHtml(title)}</title>
<style>
  :root, [data-theme="dark"] {
    color-scheme: dark;
    --bg: #05070a;
    --surface: #0b101b;
    --surface-2: #111827;
    --border: #24324a;
    --text: #e2e8f0;
    --muted: #94a3b8;
    --accent: #fbbf24;
    --ok: #34d399;
    --ok-bg: rgba(16, 185, 129, 0.14);
    --ok-bd: rgba(52, 211, 153, 0.42);
    --warn: #fbbf24;
    --warn-bg: rgba(245, 158, 11, 0.15);
    --warn-bd: rgba(251, 191, 36, 0.45);
    --bad: #f87171;
    --bad-bg: rgba(239, 68, 68, 0.16);
    --bad-bd: rgba(248, 113, 113, 0.5);
    --vio: #a78bfa;
  }
  [data-theme="light"] {
    color-scheme: light;
    --bg: #f8fafc;
    --surface: #ffffff;
    --surface-2: #f1f5f9;
    --border: #cbd5e1;
    --text: #0f172a;
    --muted: #475569;
    --accent: #b45309;
    --ok: #047857;
    --ok-bg: rgba(16, 185, 129, 0.12);
    --ok-bd: rgba(5, 150, 105, 0.4);
    --warn: #b45309;
    --warn-bg: rgba(245, 158, 11, 0.14);
    --warn-bd: rgba(180, 83, 9, 0.42);
    --bad: #b91c1c;
    --bad-bg: rgba(220, 38, 38, 0.12);
    --bad-bd: rgba(185, 28, 28, 0.4);
    --vio: #6d28d9;
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: var(--bg); color: var(--text); font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px; line-height: 1.48; }
  .wrap { max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); border-left: 3px solid var(--accent); }
  .brand { display: flex; align-items: center; gap: 12px; }
  h1 { margin: 0; font-size: 1.22rem; font-weight: 700; }
  h2 { margin: 0 0 8px 0; font-size: 0.98rem; font-weight: 700; }
  .sub { color: var(--muted); font-size: 12px; }
  .controls { display: flex; gap: 8px; }
  button { appearance: none; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); padding: 6px 12px; border-radius: 7px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
  .hero { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
  .ring { position: relative; width: 68px; height: 68px; flex: 0 0 68px; }
  .ring svg { width: 100%; height: 100%; display: block; }
  .ring-num { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 16px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; flex: 1 1 auto; }
  .kpi { background: var(--surface-2); border: 1px solid var(--border); border-radius: 9px; padding: 9px 11px; }
  .kpi-val { font-size: 1.15rem; font-weight: 700; }
  .kpi-lbl { font-size: 11px; color: var(--muted); }
  .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.2px; }
  th { text-align: left; padding: 9px 10px; background: var(--surface-2); color: var(--muted); border-bottom: 1px solid var(--border); font-weight: 600; white-space: nowrap; }
  td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  tr:last-child td { border-bottom: none; }
  a { color: var(--accent); border-bottom: 1px dotted var(--accent); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
  .muted { color: var(--muted); }
  .quote { margin-top: 4px; color: var(--muted); font-style: italic; font-size: 11.5px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid var(--border); white-space: nowrap; }
  .pill.is-ok { background: var(--ok-bg); color: var(--ok); border-color: var(--ok-bd); }
  .pill.is-outdated { background: var(--warn-bg); color: var(--warn); border-color: var(--warn-bd); }
  .pill.is-retracted { background: var(--bad-bg); color: var(--bad); border-color: var(--bad-bd); }
  .pill.is-missing { background: transparent; color: var(--vio); border-style: dashed; border-color: var(--vio); }
  .pill.is-muted { background: var(--surface-2); color: var(--muted); }
  .dot { width: 7px; height: 7px; border-radius: 999px; display: inline-block; flex: 0 0 7px; }
  .diff-del { background: var(--bad-bg); color: var(--bad); border-bottom: 1px dashed var(--bad); padding: 0 2px; border-radius: 3px; }
  .diff-ins { background: var(--ok-bg); color: var(--ok); border-bottom: 1px solid var(--ok); padding: 0 2px; border-radius: 3px; }
  .brand .logo-light { display: inline-flex; }
  .brand .logo-dark { display: none; }
  [data-theme="dark"] .brand .logo-light { display: none; }
  [data-theme="dark"] .brand .logo-dark { display: inline-flex; }
  @media print {
    :root, [data-theme="dark"] {
      color-scheme: light;
      --bg: #ffffff;
      --surface: #ffffff;
      --surface-2: #f8fafc;
      --border: #cbd5e1;
      --text: #0f172a;
      --muted: #475569;
      --accent: #92400e;
      --ok: #047857;
      --ok-bg: rgba(5, 150, 105, 0.10);
      --ok-bd: rgba(5, 150, 105, 0.34);
      --warn: #b45309;
      --warn-bg: rgba(217, 119, 6, 0.10);
      --warn-bd: rgba(217, 119, 6, 0.34);
      --bad: #b91c1c;
      --bad-bg: rgba(220, 38, 38, 0.10);
      --bad-bd: rgba(220, 38, 38, 0.34);
      --vio: #6d28d9;
    }
    body { padding: 0; background: #ffffff; color: #0f172a; }
    .controls { display: none; }
    .card, header { break-inside: avoid; }
    .pill, .dot, .brand svg, .ring svg { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    :root .brand .logo-light, [data-theme="dark"] .brand .logo-light { display: inline-flex; }
    :root .brand .logo-dark, [data-theme="dark"] .brand .logo-dark { display: none; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <span class="logo-dark">${renderProvenanceLogoBentoSvg("dark")}</span>
      <span class="logo-light">${renderProvenanceLogoBentoSvg("light")}</span>
      <div>
        <h1>Academic Integrity &amp; Provenance Certificate</h1>
        <div class="sub">${escapeHtml(title)} · ${escapeHtml(tagInfo.date)} · ${escapeHtml(tagInfo.statusTag)} · Citation Provenance Auditor v${escapeHtml(ver)}</div>
      </div>
    </div>
    <div class="controls">
      <button id="theme-toggle" type="button">Light Paper</button>
      <button id="print-btn" type="button">Print / PDF</button>
    </div>
  </header>

  <section class="card hero">
    <div class="ring">
      <svg viewBox="0 0 44 44" aria-label="Integrity score">
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--border)" stroke-width="4"/>
        <circle cx="22" cy="22" r="18" fill="none" stroke="${ringColor}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${((circ * score) / 100).toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 22 22)"/>
      </svg>
      <div class="ring-num">${escapeHtml(score)}</div>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="kpi-val" style="color:var(--ok);">${summary.exact || 0}</div><div class="kpi-lbl">Exact Matches</div></div>
      <div class="kpi"><div class="kpi-val" style="color:var(--warn);">${summary.variance || 0}</div><div class="kpi-lbl">Variances</div></div>
      <div class="kpi"><div class="kpi-val" style="color:var(--warn);">${summary.wrongPage || 0}</div><div class="kpi-lbl">Wrong Page</div></div>
      <div class="kpi"><div class="kpi-val" style="color:var(--bad);">${summary.unverified || 0}</div><div class="kpi-lbl">Unverified</div></div>
      <div class="kpi"><div class="kpi-val" style="color:var(--vio);">${summary.missingReferences || 0}</div><div class="kpi-lbl">Missing Refs</div></div>
      <div class="kpi"><div class="kpi-val" style="color:var(--muted);">${summary.sourceUnavailable || 0}</div><div class="kpi-lbl">Unavailable</div></div>
    </div>
  </section>

  <section class="card">
    <h2>Verification Findings (${rows.length})</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Line</th><th>Status</th><th>Citation</th><th>Cited / Found</th><th>Detail</th></tr></thead>
        <tbody>${findingTrs}</tbody>
      </table>
    </div>
  </section>

  <section class="card">
    <h2>Retractions &amp; Preprint Shield (${shieldRows.length})</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>DOI / Item</th><th>Status</th><th>Title</th><th>Notice / Upgrade</th><th>Sources</th></tr></thead>
        <tbody>${shieldTrs}</tbody>
      </table>
    </div>
  </section>

  <footer class="sub">Generated strictly offline from local Zotero provenance data (zero external CDNs, fonts, or scripts). Automated verification is an aid and does not replace scholarly review.</footer>
</div>
<script>
(function () {
  var html = document.documentElement;
  var toggle = document.getElementById("theme-toggle");
  var printBtn = document.getElementById("print-btn");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", next);
      toggle.textContent = next === "dark" ? "Light Paper" : "Dark OLED";
    });
  }
  if (printBtn) {
    printBtn.addEventListener("click", function () { window.print(); });
  }
})();
</script>
</body>
</html>
`;
  }

  // ── Adapter Factory (Testable in Node & Used by Zotero Runtime) ──────────

  function createProvenanceAdapter(deps = {}) {
    const zotero = deps.Zotero;
    const services = deps.Services;
    const components = deps.Components;
    const ioUtils = deps.IOUtils;
    const core = deps.core || CitationProvenanceCore;
    const runtimeRootURI = deps.rootURI || "";
    const runtimeAddonID = deps.addonID || DEFAULT_ADDON_ID;
    const runtimeVersion = deps.addonVersion || DEFAULT_VERSION;
    const nowFn = typeof deps.nowFn === "function" ? deps.nowFn : () => Date.now();
    const customReadPdfTextLayer = typeof deps.readPdfTextLayer === "function" ? deps.readPdfTextLayer : null;
    const customConfirmDialog = typeof deps.openConfirmDialog === "function" ? deps.openConfirmDialog : null;
    const customHttpRequest = typeof deps.httpRequestFn === "function" ? deps.httpRequestFn : null;

    let alive = false;
    let prefPaneID = null;
    let itemPaneSectionID = null;
    let auditWin = null;
    const registeredMenuIds = [];
    const menuListeners = [];
    const notePopupListeners = [];
    const hookedEditorIds = new Set();
    let editorRegisterSubscriber = null;
    const renderSeqByBody = new WeakMap();
    const libraryIndexes = new Map();
    const sourceCache = new Map(); // 24-entry LRU keyed by libraryID:attachmentKey:mtime
    const shieldCache = new Map(); // DOI -> core checkDoi result (session)
    const localRetractionCache = new Map(); // doi | itemKey | item:ID -> shield entry
    const auditHistory = new Map(); // key/path -> { audit, shield, summary, frontmatterSummary, timestamp, label, rows }
    let lastAuditState = {
      key: null,
      label: null,
      audit: null,
      shield: null,
      rows: [],
      doiEntries: [],
      isFolder: false,
      libraryID: null,
      contextItemIDs: [],
    };
    const stateListeners = new Set();

    function log(msg) {
      try {
        zotero?.debug?.(`[Citation Provenance] ${msg}`);
      } catch (_) {}
    }

    function logError(err) {
      try {
        zotero?.logError?.(err);
      } catch (_) {}
    }

    function isDeadWin(win) {
      try {
        return !win || win.closed || (components?.utils?.isDeadWrapper && components.utils.isDeadWrapper(win));
      } catch (_) {
        return true;
      }
    }

    function getPref(key, fallback) {
      try {
        if (zotero?.Prefs?.get) {
          const v = zotero.Prefs.get(PREF_PREFIX + key, true);
          return v === undefined ? fallback : v;
        }
      } catch (_) {}
      return fallback;
    }

    function setPref(key, val) {
      try {
        zotero?.Prefs?.set?.(PREF_PREFIX + key, val, true);
      } catch (_) {}
    }

    function notifyState(reason = "updated") {
      for (const fn of [...stateListeners]) {
        try {
          if (
            typeof Components !== "undefined" &&
            Components.utils &&
            typeof Components.utils.isDeadWrapper === "function" &&
            Components.utils.isDeadWrapper(fn)
          ) {
            stateListeners.delete(fn);
            continue;
          }
          fn(reason, lastAuditState);
        } catch (e) {
          if (/dead object/i.test(String((e && e.message) || e || ""))) {
            stateListeners.delete(fn);
          }
        }
      }
    }

    function onStateChange(fn) {
      if (typeof fn !== "function") return () => {};
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    }

    function getActiveLibraryID() {
      try {
        const win = zotero?.getMainWindow?.();
        const zp = win?.ZoteroPane;
        if (zp && typeof zp.getSelectedLibraryIDs === "function") {
          const libs = zp.getSelectedLibraryIDs();
          if (Array.isArray(libs) && libs.length && libs[0] != null) return Number(libs[0]);
        }
        const lib = zp?.getSelectedLibraryID?.();
        if (lib != null) return Number(lib);
      } catch (_) {}
      return Number(zotero?.Libraries?.userLibraryID || 1);
    }

    function showToast(headline, lines = [], closeMs = 4200) {
      try {
        if (zotero?.ProgressWindow) {
          const pw = new zotero.ProgressWindow({ closeOnClick: true });
          pw.changeHeadline(String(headline || "Citation Provenance Auditor"));
          if (lines.length) {
            const ip = new pw.ItemProgress("chrome://zotero/skin/tick.png", lines.join(" · "));
            ip.setProgress(100);
          }
          pw.show();
          pw.startCloseTimer(closeMs);
          return;
        }
      } catch (_) {}
      log(`${headline}: ${lines.join(" | ")}`);
    }

    // ── 24-Entry LRU Source Cache ────────────────────────────────────────────

    function sourceCacheKey(libraryID, attachmentKey, mtime) {
      return `${Number(libraryID || 0)}:${String(attachmentKey || "").toUpperCase()}:${String(mtime == null ? 0 : mtime)}`;
    }

    function cacheGet(key) {
      if (!key || !sourceCache.has(key)) return undefined;
      const val = sourceCache.get(key);
      sourceCache.delete(key);
      sourceCache.set(key, val);
      return val;
    }

    function cacheSet(key, val) {
      if (!key) return;
      if (sourceCache.has(key)) sourceCache.delete(key);
      sourceCache.set(key, val);
      while (sourceCache.size > MAX_SOURCE_CACHE) {
        const oldest = sourceCache.keys().next().value;
        sourceCache.delete(oldest);
      }
    }

    function clearCaches() {
      sourceCache.clear();
      shieldCache.clear();
      localRetractionCache.clear();
      libraryIndexes.clear();
      notifyState("cache-cleared");
    }

    async function getAttachmentMtime(att) {
      if (!att) return 0;
      if (att.mtime != null) return String(att.mtime);
      if (att.dateModified) return String(att.dateModified);
      const dm = safeGetField(att, "dateModified");
      if (dm) return dm;
      try {
        if (typeof att.getFilePathAsync === "function" && ioUtils && typeof ioUtils.stat === "function") {
          const path = await att.getFilePathAsync();
          if (path) {
            const st = await ioUtils.stat(path);
            if (st && st.lastModified != null) return String(st.lastModified);
          }
        }
      } catch (_) {}
      return "0";
    }

    // ── In-Memory Item Index & Citation Resolution ───────────────────────────

    async function getItemById(id) {
      if (id == null || !zotero?.Items) return null;
      if (typeof zotero.Items.getAsync === "function") {
        const res = await zotero.Items.getAsync(id);
        return Array.isArray(res) ? res[0] || null : res || null;
      }
      if (typeof zotero.Items.get === "function") {
        return zotero.Items.get(id) || null;
      }
      return null;
    }

    async function getItemsByIds(ids) {
      const list = (Array.isArray(ids) ? ids : []).filter((x) => x != null);
      if (!list.length || !zotero?.Items) return [];
      if (typeof zotero.Items.getAsync === "function") {
        const res = await zotero.Items.getAsync(list);
        return Array.isArray(res) ? res.filter(Boolean) : [];
      }
      if (typeof zotero.Items.get === "function") {
        return list.map((id) => zotero.Items.get(id)).filter(Boolean);
      }
      return [];
    }

    async function resolvePdfAttachment(item) {
      if (!item) return null;
      if (isPdfAttachmentItem(item)) return item;
      const attIds = typeof item.getAttachments === "function" ? item.getAttachments() || [] : [];
      if (!attIds.length) return null;
      const kids = attIds.every((x) => typeof x === "object" && x) ? attIds : await getItemsByIds(attIds);
      const pdfs = kids.filter((k) => k && !k.deleted && isPdfAttachmentItem(k));
      if (!pdfs.length) return null;
      return pdfs.find((k) => !isVisualBookAttachment(k)) || pdfs[0] || null;
    }

    async function buildLibraryIndex(libraryID) {
      const lid = Number(libraryID || zotero?.Libraries?.userLibraryID || 1);
      if (libraryIndexes.has(lid)) return libraryIndexes.get(lid);
      const byKey = new Map();
      const byCitekey = new Map();
      const byDoi = new Map();
      const byAuthorYear = new Map();
      const regularItems = [];

      let items = [];
      try {
        if (zotero?.Items && typeof zotero.Items.getAll === "function") {
          items = (await zotero.Items.getAll(lid, false, false)) || [];
        } else if (zotero?.Items && typeof zotero.Items.getTopLevel === "function") {
          items = (await zotero.Items.getTopLevel(lid)) || [];
        }
      } catch (e) {
        logError(e);
      }

      const indexSingle = (it) => {
        if (!it || it.deleted) return;
        const type = getItemTypeName(it, zotero);
        if (type === "annotation") return;
        if (it.key) byKey.set(String(it.key).toUpperCase(), it);
        if (type === "attachment" || type === "note") return;
        regularItems.push(it);
        const ck = extractItemCitekey(it, zotero);
        if (ck) byCitekey.set(ck.toLowerCase(), it);
        const doi = extractItemDoi(it, core);
        if (doi) byDoi.set(doi, it);
        const creators = extractItemCreators(it);
        const first = creators[0];
        const firstSurname = first ? first.lastName || first.name || "" : "";
        const sk = firstSurname ? core.authorMatchKey(firstSurname) : "";
        const y4 = extractItemYear4(it);
        if (sk && y4) {
          const ayKey = `${sk}|${y4}`;
          if (!byAuthorYear.has(ayKey)) byAuthorYear.set(ayKey, []);
          byAuthorYear.get(ayKey).push(it);
        }
      };

      const missingAttIds = [];
      const seenItemIds = new Set();
      for (const it of items) {
        if (it && it.id != null) seenItemIds.add(it.id);
        indexSingle(it);
      }
      for (const it of items) {
        if (it && typeof it.getAttachments === "function") {
          try {
            const attIds = it.getAttachments() || [];
            for (const aid of attIds) {
              if (typeof aid === "object" && aid) {
                if (!aid.deleted && aid.key) byKey.set(String(aid.key).toUpperCase(), aid);
              } else if (aid != null && !seenItemIds.has(aid)) {
                seenItemIds.add(aid);
                missingAttIds.push(aid);
              }
            }
          } catch (_) {}
        }
      }
      if (missingAttIds.length) {
        try {
          const atts = await getItemsByIds(missingAttIds);
          for (const att of atts) {
            if (att && !att.deleted && att.key) {
              byKey.set(String(att.key).toUpperCase(), att);
            }
          }
        } catch (_) {}
      }

      const idx = { libraryID: lid, byKey, byCitekey, byDoi, byAuthorYear, regularItems };
      libraryIndexes.set(lid, idx);
      return idx;
    }

    async function candidateLibraryIds(contextLibraryID, explicitGroupId, crossLibraryFallback) {
      const ids = [];
      const push = (id) => {
        const n = Number(id);
        if (Number.isFinite(n) && n > 0 && !ids.includes(n)) ids.push(n);
      };
      if (explicitGroupId != null && String(explicitGroupId).trim() !== "") {
        const gidLib = resolveGroupLibraryID(explicitGroupId, zotero);
        if (gidLib != null) {
          push(gidLib);
          return ids; // Explicit group URI strictly scopes to that group library.
        }
      }
      if (contextLibraryID != null) push(contextLibraryID);
      else push(zotero?.Libraries?.userLibraryID || 1);
      if (crossLibraryFallback) {
        try {
          if (zotero?.Libraries && typeof zotero.Libraries.getAll === "function") {
            for (const lib of zotero.Libraries.getAll() || []) {
              if (lib) push(lib.libraryID != null ? lib.libraryID : lib.id);
            }
          }
        } catch (_) {}
      }
      return ids;
    }

    async function wrapResolvedItem(rawItem) {
      if (!rawItem) return null;
      const type = getItemTypeName(rawItem, zotero);
      let parentItem = rawItem;
      let attachment = null;
      if (type === "attachment") {
        attachment = isPdfAttachmentItem(rawItem) ? rawItem : null;
        if (rawItem.parentItemID != null) {
          const p = await getItemById(rawItem.parentItemID);
          if (p) parentItem = p;
        }
      } else {
        attachment = await resolvePdfAttachment(rawItem);
      }
      const libID = Number(
        (attachment && attachment.libraryID) || (parentItem && parentItem.libraryID) || zotero?.Libraries?.userLibraryID || 1
      );
      const libDesc = resolveLibraryDescriptor(libID, zotero);
      const doi = extractItemDoi(parentItem, core) || null;
      const title = extractItemTitle(parentItem);
      return {
        parentItem,
        attachment,
        libraryID: libID,
        groupID: libDesc.groupID,
        libPath: libDesc.libPath,
        title,
        doi,
        zoteroPdfUri: attachment ? buildZoteroPdfUri(libDesc, attachment.key, null) : null,
        zoteroSelectUri: buildZoteroSelectUri(libDesc, parentItem.key),
      };
    }

    async function resolveCitationToZoteroItem(citation, contextLibraryID, opts = {}) {
      if (!citation) return null;
      const allowCross = opts.crossLibraryFallback != null
        ? Boolean(opts.crossLibraryFallback)
        : Boolean(getPref("crossLibraryFallback", true));
      const libIds = await candidateLibraryIds(contextLibraryID, citation.groupId, allowCross);

      for (const lid of libIds) {
        const idx = await buildLibraryIndex(lid);
        // 1. Direct zotero:// item key (honors group library scoping)
        if (citation.itemKey) {
          const hit = idx.byKey.get(String(citation.itemKey).toUpperCase());
          if (hit) return wrapResolvedItem(hit);
        }
        // 2. Citekey (native field, BBT KeyManager, or Extra)
        if (citation.citekey) {
          const hit = idx.byCitekey.get(String(citation.citekey).toLowerCase());
          if (hit) return wrapResolvedItem(hit);
        }
        // 3. Surname + Year
        if (citation.surname && citation.year) {
          const sk = core.authorMatchKey(citation.surname);
          const y4 = String(citation.year).slice(0, 4);
          if (sk && /^\d{4}$/.test(y4)) {
            const list = idx.byAuthorYear.get(`${sk}|${y4}`) || [];
            if (list.length === 1) return wrapResolvedItem(list[0]);
            if (list.length > 1) {
              const serialized = list.map((it) => ({
                item: it,
                data: {
                  key: it.key,
                  date: safeGetField(it, "date"),
                  creators: extractItemCreators(it),
                  citationKey: extractItemCitekey(it, zotero),
                  extra: safeGetField(it, "extra"),
                },
              }));
              const matched = core.matchZoteroItem(serialized.map((s) => s.data), citation);
              if (matched) {
                const picked = serialized.find((s) => s.data.key === matched.key);
                if (picked) return wrapResolvedItem(picked.item);
              }
              return wrapResolvedItem(list[0]);
            }
          }
        }
      }
      return null;
    }

    // ── 3-Tier Source Text Resolution Cascade ────────────────────────────────

    async function extractPdfViaSandbox(contentWin) {
      if (!components?.utils?.Sandbox || !components?.utils?.evalInSandbox) {
        throw new Error("Sandbox unavailable");
      }
      const sb = components.utils.Sandbox(contentWin, {
        sandboxPrototype: contentWin,
        wantXrays: false,
        sandboxName: "zcp-pdf-extract",
      });
      try {
        const src = `(async function () {
          const doc = PDFViewerApplication.pdfDocument;
          let labels = null;
          try { labels = await doc.getPageLabels(); } catch (e) {}
          const pages = [];
          for (let i = 0; i < doc.numPages; i++) {
            const page = await doc.getPage(i + 1);
            const tc = await page.getTextContent();
            pages.push((tc.items || []).map((it) => ({
              str: String(it.str || ""),
              hasEOL: Boolean(it.hasEOL)
            })));
          }
          return JSON.stringify({
            labels: labels ? Array.from(labels, (l) => (l == null ? "" : String(l))) : null,
            pages
          });
        })`;
        const fn = components.utils.evalInSandbox(src, sb);
        const parsed = JSON.parse(await fn());
        return { itemsPerPage: parsed.pages || [], pageLabels: parsed.labels || null };
      } finally {
        try {
          components.utils.nukeSandbox(sb);
        } catch (_) {}
      }
    }

    async function waitUntil(pred, timeoutMs = 15000, stepMs = 80) {
      const start = Date.now();
      while (alive && Date.now() - start < timeoutMs) {
        try {
          const v = pred();
          if (v) return v;
        } catch (_) {}
        if (zotero?.Promise && typeof zotero.Promise.delay === "function") {
          await zotero.Promise.delay(stepMs);
        } else {
          await new Promise((r) => {
            const w = zotero?.getMainWindow?.();
            if (w && typeof w.setTimeout === "function") w.setTimeout(r, stepMs);
            else if (typeof setTimeout === "function") setTimeout(r, stepMs);
            else r();
          });
        }
      }
      return null;
    }

    async function readPdfViaWorker(att) {
      if (!att || !zotero?.PDFWorker || typeof zotero.PDFWorker.getFullText !== "function") {
        return null;
      }
      try {
        const res = await zotero.PDFWorker.getFullText(att.id, null, true);
        const text = typeof res === "string" ? res : typeof res?.text === "string" ? res.text : "";
        if (!text.trim()) return null;
        const pages = core.pagesFromPlainText(text);
        if (!pages.length) return null;
        return { pages, kind: "zotero-pdf-worker", partial: false };
      } catch (e) {
        log(`Headless PDFWorker extraction failed for ${att.key || att.id}: ${e.message || e}`);
        return null;
      }
    }

    async function readPdfTextLayerFromReader(att, { allowOpen = false } = {}) {
      if (customReadPdfTextLayer) {
        return customReadPdfTextLayer(att);
      }
      if (!zotero?.Reader) return null;
      const mainWin = zotero.getMainWindow?.();
      const prevTabID = mainWin?.Zotero_Tabs?.selectedID || null;
      let reader = (zotero.Reader._readers || []).find((r) => r.itemID === att.id && !r._isTabClosed) || null;
      let openedByUs = false;
      if (!reader) {
        if (!allowOpen || !getPref("openPdfForExtraction", false) || typeof zotero.Reader.open !== "function") {
          return null;
        }
        openedByUs = true;
        const opened = await zotero.Reader.open(att.id, null, { openInBackground: true });
        reader =
          opened ||
          (await waitUntil(() => (zotero.Reader._readers || []).find((r) => r.itemID === att.id && !r._isTabClosed), 15000, 100));
      }
      if (!reader) return null;
      try {
        if (reader._iframe) {
          try {
            reader._iframe.docShellIsActive = true;
          } catch (_) {}
        }
        await waitUntil(() => reader._internalReader?._primaryView?.initializedPromise, 15000, 100);
        if (reader._internalReader?._primaryView?.initializedPromise) {
          await reader._internalReader._primaryView.initializedPromise;
        }
        const pdfDoc = await waitUntil(() => {
          const win = reader._internalReader?._primaryView?._iframeWindow;
          return win?.wrappedJSObject?.PDFViewerApplication?.pdfDocument || win?.PDFViewerApplication?.pdfDocument || null;
        }, 15000, 100);
        const contentWin = reader._internalReader?._primaryView?._iframeWindow;
        if (!pdfDoc) return null;

        if (contentWin) {
          try {
            return await extractPdfViaSandbox(contentWin);
          } catch (e) {
            log(`Sandbox PDF extraction failed, using Xray fallback: ${e.message || e}`);
          }
        }

        let pageLabels = null;
        try {
          if (typeof pdfDoc.getPageLabels === "function") {
            const rawLabels = await pdfDoc.getPageLabels();
            if (rawLabels && rawLabels.length) {
              pageLabels = Array.from(rawLabels, (l) => (l == null ? "" : String(l)));
            }
          }
        } catch (_) {
          pageLabels = null;
        }
        const numPages = Number(pdfDoc.numPages) || 0;
        const itemsPerPage = [];
        for (let i = 0; i < numPages; i++) {
          const page = await pdfDoc.getPage(i + 1);
          const tc = await page.getTextContent();
          itemsPerPage.push(
            Array.from(tc?.items || [], (it) => ({ str: String(it.str || ""), hasEOL: Boolean(it.hasEOL) }))
          );
        }
        return { itemsPerPage, pageLabels };
      } finally {
        if (openedByUs && getPref("closeReaderAfter", true) && reader?.tabID) {
          try {
            mainWin?.Zotero_Tabs?.close?.(reader.tabID);
            if (prevTabID) mainWin?.Zotero_Tabs?.select?.(prevTabID);
          } catch (_) {}
        }
        if (openedByUs && auditWin && !isDeadWin(auditWin)) {
          try {
            auditWin.focus?.();
          } catch (_) {}
        }
      }
    }

    async function readFulltextFallback(att) {
      if (!att || !zotero?.Fulltext) return null;
      let content = "";
      try {
        if (typeof zotero.Fulltext.getItemCacheFile === "function") {
          const cacheFile = zotero.Fulltext.getItemCacheFile(att);
          if (cacheFile) {
            if (zotero.File && typeof zotero.File.getContentsAsync === "function") {
              content = String((await zotero.File.getContentsAsync(cacheFile)) || "");
            } else if (ioUtils && typeof ioUtils.readUTF8 === "function") {
              const p = typeof cacheFile === "string" ? cacheFile : cacheFile.path;
              if (p) content = String((await ioUtils.readUTF8(p)) || "");
            }
          }
        }
      } catch (_) {}
      if (!content && typeof zotero.Fulltext.getIndexedText === "function") {
        try {
          content = String((await zotero.Fulltext.getIndexedText(att)) || "");
        } catch (_) {}
      }
      if (!content.trim()) return null;
      const pages = content.includes("\f")
        ? core.pagesFromPlainText(content)
        : [{ index: 1, label: null, labelSource: "none", text: content }];
      return { pages, kind: "zotero-fulltext", partial: false };
    }

    async function readAnnotationsFallback(resolved) {
      const anns = [];
      const collectFromAtt = (att) => {
        if (!att || typeof att.getAnnotations !== "function") return;
        try {
          for (const a of att.getAnnotations() || []) {
            if (!a || a.deleted) continue;
            const text = a.annotationText || safeGetField(a, "text") || "";
            if (text) {
              anns.push({
                text,
                pageLabel: a.annotationPageLabel != null && a.annotationPageLabel !== "" ? String(a.annotationPageLabel) : null,
              });
            }
          }
        } catch (_) {}
      };
      if (resolved.attachment) collectFromAtt(resolved.attachment);
      if (!anns.length && resolved.parentItem && typeof resolved.parentItem.getAttachments === "function") {
        const ids = resolved.parentItem.getAttachments() || [];
        const kids = ids.every((x) => typeof x === "object" && x) ? ids : await getItemsByIds(ids);
        for (const k of kids) {
          if (k && isPdfAttachmentItem(k)) collectFromAtt(k);
        }
      }
      if (!anns.length) return null;
      const pages = core.pagesFromAnnotations(anns);
      return pages.length ? { pages, kind: "zotero-annotations", partial: true } : null;
    }

    async function resolveSourcePages(citation, contextLibraryID, metaMap) {
      const resolved = await resolveCitationToZoteroItem(citation, contextLibraryID);
      if (!resolved) return null;

      const meta = {
        parentItemID: resolved.parentItem?.id ?? null,
        parentItemKey: resolved.parentItem?.key ?? null,
        attachmentID: resolved.attachment?.id ?? null,
        attachmentKey: resolved.attachment?.key ?? null,
        libraryID: resolved.libraryID,
        groupID: resolved.groupID,
        libPath: resolved.libPath,
        doi: resolved.doi,
        title: resolved.title,
        zoteroPdfUri: resolved.zoteroPdfUri,
        zoteroSelectUri: resolved.zoteroSelectUri,
      };
      if (metaMap) {
        const ck = citation.citekey ? "@" + citation.citekey : citation.itemKey ? "z:" + citation.itemKey : `${core.authorMatchKey(citation.surname)}|${citation.year}`;
        metaMap.set(ck, meta);
      }

      const mtime = resolved.attachment ? await getAttachmentMtime(resolved.attachment) : "0";
      const lruKey = resolved.attachment ? sourceCacheKey(resolved.libraryID, resolved.attachment.key, mtime) : null;
      if (lruKey) {
        const hit = cacheGet(lruKey);
        if (hit) {
          return Object.assign({}, hit, { title: resolved.title, zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri });
        }
      }

      // Tier 1A: Custom hook or already-open PDF.js reader tab (zero new tabs)
      if (resolved.attachment && getPref("usePdfTextLayer", true)) {
        try {
          const pdfData = await readPdfTextLayerFromReader(resolved.attachment, { allowOpen: false });
          if (pdfData && Array.isArray(pdfData.itemsPerPage) && pdfData.itemsPerPage.length) {
            const pages = core.pagesFromTextItems(pdfData.itemsPerPage, pdfData.pageLabels);
            const res = {
              pages,
              kind: "zotero-pdf",
              partial: false,
              title: resolved.title,
              zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri,
            };
            if (lruKey) cacheSet(lruKey, { pages, kind: res.kind, partial: false });
            return res;
          }
        } catch (e) {
          log(`Tier 1A PDF.js extraction failed for ${resolved.attachment.key}: ${e.message || e}`);
        }

        // Tier 1B: Silent headless Zotero.PDFWorker (zero reader tabs opened, zero focus theft)
        const workerRes = await readPdfViaWorker(resolved.attachment);
        if (workerRes && workerRes.pages.length) {
          if (lruKey) cacheSet(lruKey, workerRes);
          return Object.assign({}, workerRes, {
            title: resolved.title,
            zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri,
          });
        }

        // Tier 1C: Opt-in temporary reader tab fallback (disabled by default)
        if (getPref("openPdfForExtraction", false)) {
          try {
            const pdfData = await readPdfTextLayerFromReader(resolved.attachment, { allowOpen: true });
            if (pdfData && Array.isArray(pdfData.itemsPerPage) && pdfData.itemsPerPage.length) {
              const pages = core.pagesFromTextItems(pdfData.itemsPerPage, pdfData.pageLabels);
              const res = {
                pages,
                kind: "zotero-pdf",
                partial: false,
                title: resolved.title,
                zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri,
              };
              if (lruKey) cacheSet(lruKey, { pages, kind: res.kind, partial: false });
              return res;
            }
          } catch (e) {
            log(`Tier 1C PDF.js tab fallback failed for ${resolved.attachment.key}: ${e.message || e}`);
          }
        }
      }

      // Tier 2: Zotero.Fulltext fallback
      const collected = [];
      if (resolved.attachment && getPref("useFulltextFallback", true)) {
        const ft = await readFulltextFallback(resolved.attachment);
        if (ft && ft.pages.length) {
          const isPaged = ft.pages.some((p) => p.label !== null);
          if (isPaged) {
            if (lruKey) cacheSet(lruKey, ft);
            return Object.assign({}, ft, { title: resolved.title, zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri });
          }
          collected.push(ft);
        }
      }

      // Tier 3: Child annotations fallback (partial: true)
      if (getPref("useAnnotationsFallback", true)) {
        const ann = await readAnnotationsFallback(resolved);
        if (ann && ann.pages.length) {
          collected.push(ann);
        }
      }

      if (!collected.length) return null;
      if (collected.length === 1) {
        const only = collected[0];
        if (lruKey && !only.partial) cacheSet(lruKey, only);
        return Object.assign({}, only, { title: resolved.title, zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri });
      }
      const mergedPages = [];
      for (const c of collected) {
        for (const p of c.pages) {
          mergedPages.push(Object.assign({}, p, { index: mergedPages.length + 1 }));
        }
      }
      return {
        pages: mergedPages,
        partial: collected.every((c) => c.partial),
        kind: collected.map((c) => c.kind).join("+"),
        title: resolved.title,
        zoteroUrl: resolved.zoteroPdfUri || resolved.zoteroSelectUri,
      };
    }

    function enrichFindingsWithMeta(rows, audit, metaMap) {
      const resultsByLineText = new Map();
      for (const r of (audit && audit.results) || []) {
        const ck = r.citation.citekey
          ? "@" + r.citation.citekey
          : r.citation.itemKey
          ? "z:" + r.citation.itemKey
          : `${core.authorMatchKey(r.citation.surname)}|${r.citation.year}`;
        const key = `${r.filePath || ""}|${r.quote.line}|${r.quote.text}`;
        resultsByLineText.set(key, { r, ck });
      }
      return rows.map((row) => {
        const hit = resultsByLineText.get(`${row.filePath || ""}|${row.line}|${row.text}`);
        if (!hit) return Object.assign({}, row, { attachmentID: null, parentItemID: null, pageIndex: null, pdfPage: null, zoteroPdfUri: row.zoteroUrl || null, zoteroSelectUri: null, sourceSnippet: null });
        const meta = metaMap.get(hit.ck) || null;
        const v = hit.r.verification || {};
        const pdfPage = v.pdfPage || v.pageIndex || null;
        const pageIndex = pdfPage != null && Number(pdfPage) >= 1 ? Number(pdfPage) - 1 : null;
        const libDesc = meta ? { libPath: meta.libPath } : { libPath: "library" };
        const zoteroPdfUri = meta && meta.attachmentKey
          ? buildZoteroPdfUri(libDesc, meta.attachmentKey, pdfPage)
          : row.zoteroUrl || null;
        return Object.assign({}, row, {
          attachmentID: meta ? meta.attachmentID : null,
          attachmentKey: meta ? meta.attachmentKey : null,
          parentItemID: meta ? meta.parentItemID : null,
          parentItemKey: meta ? meta.parentItemKey : null,
          libraryID: meta ? meta.libraryID : null,
          groupID: meta ? meta.groupID : null,
          doi: meta ? meta.doi : null,
          pdfPage: pdfPage != null ? Number(pdfPage) : null,
          pageIndex,
          zoteroPdfUri,
          zoteroSelectUri: meta ? meta.zoteroSelectUri : null,
          sourceSnippet: v.sourceSnippet || null,
        });
      });
    }

    // ── Integrity Shield: Offline Zotero.Retractions + Opt-In Network ────────

    async function checkLocalRetractionsForItems(items = []) {
      if (!getPref("useLocalRetractions", true)) return null;
      const results = [];
      const retractedIds = new Set();

      if (zotero?.Retractions && typeof zotero.Retractions.getRetractedItems === "function") {
        const libs = new Set(items.map((it) => it && it.libraryID).filter((x) => x != null));
        if (!libs.size) libs.add(getActiveLibraryID());
        for (const lid of libs) {
          try {
            const list = await zotero.Retractions.getRetractedItems(lid);
            for (const x of list || []) {
              const id = typeof x === "object" && x ? x.id || x.itemID : x;
              if (id != null) retractedIds.add(Number(id));
            }
          } catch (_) {}
        }
      }

      if (zotero?.DB && typeof zotero.DB.queryAsync === "function" && items.length) {
        const ids = items.map((it) => it && it.id).filter((x) => x != null);
        if (ids.length) {
          const CHUNK_SIZE = 500;
          try {
            for (let offset = 0; offset < ids.length; offset += CHUNK_SIZE) {
              const slice = ids.slice(offset, offset + CHUNK_SIZE);
              const placeholders = slice.map(() => "?").join(",");
              const rows = await zotero.DB.queryAsync(
                `SELECT itemID, flag FROM retractedItems WHERE itemID IN (${placeholders})`,
                slice
              );
              for (const row of rows || []) {
                if (row && (row.flag === 1 || row.flag === 2 || row.flag == null)) {
                  retractedIds.add(Number(row.itemID));
                }
              }
            }
          } catch (_) {}
        }
      }

      for (const it of items) {
        if (!it || it.deleted) continue;
        let isRet = retractedIds.has(Number(it.id));
        let data = null;
        if (!isRet && zotero?.Retractions && typeof zotero.Retractions.isRetracted === "function") {
          try {
            isRet = Boolean(await zotero.Retractions.isRetracted(it));
          } catch (_) {}
        }
        if (!isRet && typeof it.isRetracted === "function") {
          try {
            isRet = Boolean(it.isRetracted());
          } catch (_) {}
        }
        if (!isRet) continue;
        try {
          if (zotero?.Retractions && typeof zotero.Retractions.getData === "function") {
            data = await zotero.Retractions.getData(it);
          } else if (typeof it.getRetractionData === "function") {
            data = it.getRetractionData();
          }
        } catch (_) {}

        const doi = extractItemDoi(it, core) || null;
        const noticeDoi = data && (data.noticeDOI || data.noticeDoi || data.retractionDOI)
          ? core.normalizeDoi(data.noticeDOI || data.noticeDoi || data.retractionDOI)
          : null;
        const rec = {
          doi: doi || `item:${it.key || it.id}`,
          itemKey: it.key || null,
          itemID: it.id ?? null,
          title: extractItemTitle(it),
          status: "retracted",
          icon: "\uD83D\uDEA8",
          label: "Retracted (Zotero Retraction Watch)",
          flags: [
            {
              kind: "retracted",
              icon: "\uD83D\uDEA8",
              label: "Retracted",
              source: "zotero-retractions",
              noticeDoi,
              date: (data && (data.date || data.retractionDate)) || null,
              detail: (data && (data.reason || data.notice)) || "Flagged offline by Zotero.Retractions",
            },
          ],
          isPreprint: false,
          preprintServer: null,
          sources: { zoteroRetractions: "retracted", crossref: "not-run", openalex: "not-run" },
        };
        results.push(rec);
        if (doi) localRetractionCache.set(doi, rec);
        if (it.key) localRetractionCache.set(String(it.key).toLowerCase(), rec);
        if (it.id != null) localRetractionCache.set(`item:${it.id}`, rec);
      }

      return {
        checkedAt: new Date().toISOString(),
        results,
        summary: {
          checked: items.length,
          localChecked: items.length,
          retracted: results.length,
          concern: 0,
          erratum: 0,
          preprintSuperseded: 0,
          clean: Math.max(0, items.length - results.length),
          notFound: 0,
          errors: 0,
        },
      };
    }

    async function zoteroHttpRequestFn({ url, method, headers }) {
      if (customHttpRequest) return customHttpRequest({ url, method, headers });
      if (!zotero?.HTTP || typeof zotero.HTTP.request !== "function") {
        throw new Error("Zotero.HTTP.request is unavailable");
      }
      const xhr = await zotero.HTTP.request(method || "GET", url, {
        headers: headers || { Accept: "application/json" },
        responseType: "text",
        successCodes: false,
      });
      const status = Number(xhr && xhr.status) || 0;
      const rawText = xhr && typeof xhr.responseText === "string" ? xhr.responseText : "";
      return {
        status,
        get json() {
          return rawText ? JSON.parse(rawText) : null;
        },
      };
    }

    async function runNetworkShield(doiEntries, opts = {}) {
      if (opts.userTriggered !== true) {
        throw new Error("Retraction shield is opt-in: pass userTriggered:true from an explicit user action.");
      }
      const cleanEntries = (doiEntries || [])
        .map((e) => (typeof e === "string" ? { doi: core.normalizeDoi(e), lines: [] } : Object.assign({}, e, { doi: core.normalizeDoi(e.doi) })))
        .filter((e) => e.doi && /^10\.\d{4,9}\/\S+$/.test(e.doi));
      const uniqueDois = [...new Set(cleanEntries.map((e) => e.doi))];
      if (!uniqueDois.length) {
        return { cancelled: false, shield: null, reason: "no-dois" };
      }

      const useCrossref = opts.useCrossref != null ? Boolean(opts.useCrossref) : Boolean(getPref("useCrossref", true));
      const useOpenAlex = opts.useOpenAlex != null ? Boolean(opts.useOpenAlex) : Boolean(getPref("useOpenAlex", true));
      const hosts = [useCrossref ? "api.crossref.org" : null, useOpenAlex ? "api.openalex.org" : null].filter(Boolean);
      if (!hosts.length) {
        return { cancelled: false, shield: null, reason: "no-providers" };
      }

      const mailto = opts.mailto != null ? String(opts.mailto).trim() : String(getPref("mailto", "")).trim();
      const shouldConfirm = opts.confirmBeforeNetwork != null
        ? Boolean(opts.confirmBeforeNetwork)
        : Boolean(getPref("confirmBeforeNetwork", true));

      if (shouldConfirm) {
        const payload = { doiCount: uniqueDois.length, dois: uniqueDois, hosts, mailto };
        let approved = false;
        if (customConfirmDialog) {
          approved = Boolean(await customConfirmDialog(payload));
        } else if (auditWin && !isDeadWin(auditWin) && auditWin.CitationProvenanceUI?.confirmNetworkRequest) {
          approved = Boolean(await auditWin.CitationProvenanceUI.confirmNetworkRequest(payload));
        } else if (services?.prompt?.confirm) {
          const hostStr = hosts.join(" and ");
          approved = Boolean(
            services.prompt.confirm(
              zotero?.getMainWindow?.() || null,
              "Check DOIs for retractions & preprints?",
              `Send ${uniqueDois.length} bare DOI(s) to ${hostStr}${mailto ? ` (mailto: ${mailto})` : ""}?\n\nOnly bare DOIs are transmitted. Zero note text, titles, or local paths leave your device.`
            )
          );
        }
        if (!approved) {
          return { cancelled: true, shield: null, reason: "user-declined" };
        }
      }

      const shield = await core.auditRetractions(cleanEntries, {
        userTriggered: true,
        requestFn: zoteroHttpRequestFn,
        cache: shieldCache,
        useCrossref,
        useOpenAlex,
        mailto: mailto || undefined,
        onProgress: opts.onProgress,
        signal: opts.signal,
      });

      return { cancelled: false, shield };
    }

    // ── Auditing Entry Points ────────────────────────────────────────────────

    function recordHistory(key, bundle) {
      if (!key || !bundle) return;
      const frontmatterSummary = core.buildAuditFrontmatterSummary(bundle.audit, bundle.shield);
      auditHistory.set(String(key), {
        audit: bundle.audit,
        shield: bundle.shield || null,
        summary: bundle.audit.summary,
        frontmatterSummary,
        rows: bundle.rows || [],
        label: bundle.label || String(key),
        timestamp: nowFn(),
      });
    }

    async function runAuditForMarkdown(text, opts = {}) {
      const label = String(opts.label || "Pasted Draft");
      const key = String(opts.key || label);
      const contextLibraryID = opts.libraryID != null ? Number(opts.libraryID) : getActiveLibraryID();
      const metaMap = new Map();
      const audit = await core.auditDraft(text, {
        minQuoteWords: Number(getPref("minQuoteWords", 4)) || 4,
        ignoreSecondaryCitationsInQuotes: getPref("ignoreSecondaryCitationsInQuotes", true) !== false,
        resolvePages: (cit) => resolveSourcePages(cit, contextLibraryID, metaMap),
      });
      const doiEntries = core.extractDois(text);
      const itemsToCheck = [];
      for (const meta of metaMap.values()) {
        if (meta && meta.parentItemID != null) {
          const it = await getItemById(meta.parentItemID);
          if (it) itemsToCheck.push(it);
        }
      }
      if (Array.isArray(opts.contextItems)) itemsToCheck.push(...opts.contextItems);
      const uniqueItems = [...new Map(itemsToCheck.filter(Boolean).map((it) => [it.id ?? it.key, it])).values()];
      const localShield = await checkLocalRetractionsForItems(uniqueItems);
      const shield = mergeShieldResults(localShield, opts.existingShield || null);
      const rows = enrichFindingsWithMeta(core.collectFindings(audit, shield), audit, metaMap);

      const bundle = {
        key,
        label,
        audit,
        shield,
        localShield,
        rows,
        doiEntries,
        isFolder: false,
        libraryID: contextLibraryID,
        contextItemIDs: opts.contextItemIDs || [],
      };
      lastAuditState = bundle;
      recordHistory(key, bundle);
      if (opts.writeTags !== false && getPref("writeAuditTags", false) && opts.targetItem) {
        await applyProvenanceTagsToItem(opts.targetItem, audit, shield);
      }
      notifyState("audit-complete");
      if (auditWin && !isDeadWin(auditWin)) {
        try {
          auditWin.focus?.();
        } catch (_) {}
      }
      return bundle;
    }

    async function auditNoteItem(itemOrId, opts = {}) {
      const item = typeof itemOrId === "object" && itemOrId ? itemOrId : await getItemById(itemOrId);
      if (!item) return null;
      const type = getItemTypeName(item, zotero);
      if (type !== "note") {
        // If a regular item was passed, audit its child notes together.
        const noteIds = typeof item.getNotes === "function" ? item.getNotes() || [] : [];
        if (!noteIds.length) {
          return runAuditForMarkdown("", { label: extractItemTitle(item), key: item.key || String(item.id), libraryID: item.libraryID, contextItems: [item], contextItemIDs: [item.id] });
        }
        const notes = noteIds.every((x) => typeof x === "object" && x) ? noteIds : await getItemsByIds(noteIds);
        return auditNoteCollection(notes, { label: `${extractItemTitle(item)} — Notes`, key: item.key || String(item.id), libraryID: item.libraryID, targetItem: item });
      }
      const rawNote = typeof item.getNote === "function" ? item.getNote() : item.noteHtml || item.note || "";
      const md = extractNoteMarkdown(rawNote);
      const parentItem = item.parentItemID != null ? await getItemById(item.parentItemID) : null;
      const label = extractNoteTitle(item, parentItem ? `${extractItemTitle(parentItem)} (Note)` : `Note ${item.key || item.id}`);
      const contextItems = parentItem ? [parentItem, item] : [item];
      const bundle = await runAuditForMarkdown(md, {
        label,
        key: item.key || String(item.id),
        libraryID: item.libraryID,
        contextItems,
        contextItemIDs: [item.id, parentItem?.id].filter((x) => x != null),
        targetItem: item,
        writeTags: opts.writeTags,
      });
      if (opts.openWindow) openAuditWindow({ bundle });
      return bundle;
    }

    async function auditNoteCollection(notes, opts = {}) {
      const list = (Array.isArray(notes) ? notes : []).filter(Boolean);
      const contextLibraryID = opts.libraryID != null ? Number(opts.libraryID) : (list[0]?.libraryID ?? getActiveLibraryID());
      const drafts = list.map((n) => ({
        path: extractNoteTitle(n, `Note ${n.key || n.id}`),
        text: extractNoteMarkdown(typeof n.getNote === "function" ? n.getNote() : n.noteHtml || n.note || ""),
        noteItem: n,
      }));
      const metaMap = new Map();
      const audit = await core.auditFolderDrafts(drafts, {
        minQuoteWords: Number(getPref("minQuoteWords", 4)) || 4,
        ignoreSecondaryCitationsInQuotes: getPref("ignoreSecondaryCitationsInQuotes", true) !== false,
        resolvePages: (cit) => resolveSourcePages(cit, contextLibraryID, metaMap),
      });
      const itemsToCheck = [];
      for (const meta of metaMap.values()) {
        if (meta && meta.parentItemID != null) {
          const it = await getItemById(meta.parentItemID);
          if (it) itemsToCheck.push(it);
        }
      }
      if (opts.targetItem) itemsToCheck.push(opts.targetItem);
      const localShield = await checkLocalRetractionsForItems(itemsToCheck);
      const shield = mergeShieldResults(localShield, null);
      const rows = enrichFindingsWithMeta(core.collectFindings(audit, shield), audit, metaMap);
      const key = String(opts.key || `collection:${Date.now()}`);
      const label = String(opts.label || `Collection Notes (${list.length})`);
      const bundle = {
        key,
        label,
        audit,
        shield,
        localShield,
        rows,
        doiEntries: audit.doiEntries || [],
        isFolder: true,
        libraryID: contextLibraryID,
        contextItemIDs: list.map((n) => n.id).filter((x) => x != null),
      };
      lastAuditState = bundle;
      recordHistory(key, bundle);
      if (opts.openWindow) openAuditWindow({ bundle });
      notifyState("audit-complete");
      if (auditWin && !isDeadWin(auditWin)) {
        try {
          auditWin.focus?.();
        } catch (_) {}
      }
      return bundle;
    }

    async function auditActiveDraft(target) {
      if (target != null) {
        if (typeof target === "string" || typeof target === "number") {
          return auditNoteItem(target);
        }
        if (typeof target === "object" && target.text != null) {
          return runAuditForMarkdown(String(target.text), {
            label: target.label || target.name || "Active Draft",
            key: target.key || target.path || target.name || "active-draft",
            libraryID: target.libraryID,
          });
        }
        return auditNoteItem(target);
      }
      const sel = getSelectedItemsSync();
      const note = sel.find((it) => getItemTypeName(it, zotero) === "note");
      if (note) return auditNoteItem(note);
      if (sel[0]) return auditNoteItem(sel[0]);
      return null;
    }

    function mergeNetworkShieldIntoState(networkShield) {
      if (!networkShield || !lastAuditState || !lastAuditState.audit) return lastAuditState;
      const merged = mergeShieldResults(lastAuditState.shield, networkShield);
      const existingByKey = new Map();
      for (const row of lastAuditState.rows || []) {
        existingByKey.set(`${row.filePath || ""}|${row.line}|${row.text}`, row);
      }
      const nextRows = core.collectFindings(lastAuditState.audit, merged).map((row) => {
        const prev = existingByKey.get(`${row.filePath || ""}|${row.line}|${row.text}`);
        if (!prev) {
          return Object.assign({}, row, {
            attachmentID: null,
            parentItemID: null,
            pageIndex: null,
            pdfPage: null,
            zoteroPdfUri: row.zoteroUrl || null,
            zoteroSelectUri: null,
            sourceSnippet: null,
          });
        }
        return Object.assign({}, row, {
          attachmentID: prev.attachmentID,
          attachmentKey: prev.attachmentKey,
          parentItemID: prev.parentItemID,
          parentItemKey: prev.parentItemKey,
          libraryID: prev.libraryID,
          groupID: prev.groupID,
          doi: prev.doi,
          pdfPage: prev.pdfPage,
          pageIndex: prev.pageIndex,
          zoteroPdfUri: prev.zoteroPdfUri,
          zoteroSelectUri: prev.zoteroSelectUri,
          sourceSnippet: prev.sourceSnippet,
        });
      });
      lastAuditState = Object.assign({}, lastAuditState, {
        shield: merged,
        rows: nextRows,
      });
      recordHistory(lastAuditState.key, lastAuditState);
      notifyState("shield-complete");
      return lastAuditState;
    }

    async function checkItemsShield(items, opts = {}) {
      const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
      const localShield = await checkLocalRetractionsForItems(list);
      const doiEntries = [];
      for (const it of list) {
        const doi = extractItemDoi(it, core);
        if (doi) doiEntries.push({ doi, lines: [], where: "item", filePath: extractItemTitle(it) });
      }
      let networkShield = null;
      let cancelled = false;
      if (opts.runNetwork && doiEntries.length) {
        const res = await runNetworkShield(doiEntries, Object.assign({}, opts, { userTriggered: true }));
        cancelled = Boolean(res.cancelled);
        networkShield = res.shield || null;
      }
      const merged = mergeShieldResults(localShield, networkShield);
      if (lastAuditState && lastAuditState.audit) {
        lastAuditState = Object.assign({}, lastAuditState, {
          localShield: localShield || lastAuditState.localShield,
        });
        mergeNetworkShieldIntoState(merged);
      }
      return { localShield, networkShield, shield: merged, cancelled, doiCount: doiEntries.length };
    }

    // ── Opt-In Tag Write-Back & Certificate Exports ──────────────────────────

    async function applyProvenanceTagsToItem(item, audit, shield) {
      if (!item || typeof item.addTag !== "function" || typeof item.saveTx !== "function") {
        return null;
      }
      const lib = zotero?.Libraries?.get?.(item.libraryID);
      if (lib && lib.editable === false) {
        throw new Error("Library is read-only; cannot write provenance tags.");
      }
      const tagInfo = buildAuditStatusTags(audit, shield, core);
      const existing = getItemTags(item);
      if (typeof item.removeTag === "function") {
        for (const t of existing) {
          if (STATUS_TAG_SET.has(t)) {
            item.removeTag(t);
          }
        }
      }
      item.addTag(PROVENANCE_TAG);
      item.addTag(tagInfo.statusTag);
      await item.saveTx();
      return tagInfo;
    }

    async function findOrCreateCollection(libraryID, name) {
      const target = String(name || "").trim();
      if (!target || !zotero?.Collections) return null;
      const libID = libraryID || zotero?.Libraries?.userLibraryID || 1;
      if (!isLibraryEditable(libID, zotero)) return null;
      const rawAll = await zotero.Collections.getByLibrary?.(libID, false);
      const all = Array.isArray(rawAll) ? rawAll : [];
      const found = all.find((c) => c && String(c.name || "").trim() === target);
      if (found) return found;
      const col = new zotero.Collection();
      col.libraryID = libID;
      col.name = target;
      await col.saveTx();
      return col;
    }

    async function scrubCertificateTextForIrbFailClosed(rawText) {
      let configuredKeyPath = "";
      try {
        configuredKeyPath = String(zotero?.Prefs?.get?.("extensions.taxonomy-triage.irb.keyPath", true) || "").trim();
      } catch (_) {}
      if (!configuredKeyPath) return String(rawText == null ? "" : rawText);
      let parsedKey = null;
      try {
        const io = ioUtils || (typeof IOUtils !== "undefined" ? IOUtils : null);
        if (!io || !(await io.exists(configuredKeyPath))) {
          throw new Error(`Configured IRB key file not found: ${configuredKeyPath}`);
        }
        parsedKey = JSON.parse(await io.readUTF8(configuredKeyPath));
      } catch (err) {
        throw new Error(`IRB Shield fail-closed: cannot load IRB key (${(err && err.message) || err}). Aborting certificate export.`);
      }
      if (!parsedKey || typeof parsedKey !== "object" || Array.isArray(parsedKey)) {
        throw new Error("IRB Shield fail-closed: invalid pseudonyms.json root schema.");
      }
      if (parsedKey.enabled === false) return String(rawText == null ? "" : rawText);
      const rawEntries = Array.isArray(parsedKey.entries)
        ? parsedKey.entries
        : Array.isArray(parsedKey.participants)
        ? parsedKey.participants
        : Array.isArray(parsedKey.pseudonyms)
        ? parsedKey.pseudonyms
        : [];
      const pairs = [];
      for (const e of rawEntries) {
        if (!e || e.enabled === false) continue;
        const pseudo = String(e.pseudonym || e.token || e.code || "").trim();
        if (!pseudo) continue;
        const names = [e.real, e.original, e.realName, ...(Array.isArray(e.aliases) ? e.aliases : [])]
          .map((x) => String(x || "").normalize("NFC").trim())
          .filter((x) => x.length >= 2);
        for (const nm of names) pairs.push({ nm, pseudo });
      }
      pairs.sort((a, b) => b.nm.length - a.nm.length);
      const escRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      let out = String(rawText == null ? "" : rawText).normalize("NFC");
      for (const { nm, pseudo } of pairs) {
        const pat = nm.split(/[\s_]+/).map(escRx).join("[\\s_]+");
        out = out.replace(new RegExp(pat, "gi"), () => pseudo);
      }
      const low = out.toLowerCase();
      for (const { nm } of pairs) {
        if (low.includes(nm.toLowerCase())) {
          throw new Error("IRB Shield fail-closed: unredacted participant identifier remained in certificate export.");
        }
      }
      return out;
    }

    async function applyNotePageQuickFix(bundle, row) {
      if (!bundle || !row || !row.claimedPage || !row.foundPage || String(row.claimedPage) === String(row.foundPage)) {
        return { ok: false, reason: "No mismatched page locator on this row." };
      }
      const targetId = Array.isArray(bundle.contextItemIDs) ? bundle.contextItemIDs[0] : null;
      if (targetId == null) {
        return { ok: false, reason: "Quick-Fix applies to Zotero Notes; for external drafts, update the manuscript file directly." };
      }
      const item = await getItemById(targetId);
      if (!item || getItemTypeName(item, zotero) !== "note") {
        return { ok: false, reason: "Audited target is not an editable Zotero Note." };
      }
      const rawHtml = String(typeof item.getNote === "function" ? item.getNote() : item.noteHtml || "");
      const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const cp = esc(String(row.claimedPage).trim());
      const fp = String(row.foundPage).trim();
      const locRe = new RegExp(`(\\bpp?\\.\\s*)${cp}\\b`, "i");
      const colonRe = new RegExp(`(:\\s*)${cp}(\\b|\\)|\\])`);
      const replaceInSlice = (slice) => {
        if (locRe.test(slice)) return slice.replace(locRe, `$1${fp}`);
        if (colonRe.test(slice)) return slice.replace(colonRe, `$1${fp}$2`);
        return slice;
      };
      let nextHtml = rawHtml;
      const anchors = [
        String(row.quote || row.text || "").trim().slice(0, 36),
        String(row.citation || "").trim(),
        String(row.citekey || "").replace(/^@/, "").trim(),
      ].filter((a) => a && a.length >= 3);
      for (const anchor of anchors) {
        const idx = rawHtml.toLowerCase().indexOf(anchor.toLowerCase());
        if (idx >= 0) {
          const winStart = Math.max(0, idx - 120);
          const winEnd = Math.min(rawHtml.length, idx + anchor.length + 260);
          const before = rawHtml.slice(0, winStart);
          const mid = rawHtml.slice(winStart, winEnd);
          const after = rawHtml.slice(winEnd);
          const patchedMid = replaceInSlice(mid);
          if (patchedMid !== mid) {
            nextHtml = before + patchedMid + after;
            break;
          }
        }
      }
      if (nextHtml === rawHtml) {
        const globalMatches = rawHtml.match(new RegExp(`(?:\\bpp?\\.\\s*|:\\s*)${cp}\\b`, "gi")) || [];
        if (globalMatches.length === 1) {
          nextHtml = replaceInSlice(rawHtml);
        }
      }
      if (nextHtml === rawHtml) {
        return { ok: false, reason: `Could not locate "p. ${row.claimedPage}" unambiguously in note HTML.` };
      }
      item.setNote(nextHtml);
      await item.saveTx();
      const updated = await auditNoteItem(item, { openWindow: false });
      return { ok: true, bundle: updated, label: `p. ${row.claimedPage} → p. ${fp}` };
    }

    async function saveCertificateAsZoteroNote(bundle = lastAuditState, opts = {}) {
      if (!bundle || !bundle.audit) return null;
      let libID = opts.libraryID || bundle.libraryID || getActiveLibraryID();
      let fellBackToPersonal = false;
      if (!isLibraryEditable(libID, zotero)) {
        const fallbackLibID = zotero?.Libraries?.userLibraryID || 1;
        if (!isLibraryEditable(fallbackLibID, zotero)) return null;
        libID = fallbackLibID;
        fellBackToPersonal = true;
      }
      const colName = String(opts.collectionName != null ? opts.collectionName : getPref("reportCollection", "🛡️ Provenance Reports")).trim();
      const tagInfo = buildAuditStatusTags(bundle.audit, bundle.shield, core, opts.date);
      const rawHtml = buildZoteroCertificateNoteHtml(
        bundle,
        { title: opts.title || bundle.label, date: tagInfo.date, version: runtimeVersion },
        core
      );
      const html = await scrubCertificateTextForIrbFailClosed(rawHtml);
      const note = new zotero.Item("note");
      note.libraryID = libID;
      note.setNote(html);
      note.addTag(PROVENANCE_TAG);
      note.addTag(CERTIFICATE_TAG);
      note.addTag(tagInfo.statusTag);
      if (colName) {
        const col = await findOrCreateCollection(libID, colName);
        if (col && typeof note.addToCollection === "function") {
          note.addToCollection(col.id);
        }
      }
      await note.saveTx();
      showToast(
        fellBackToPersonal ? "Saved Certificate to My Library (Group Read-Only)" : "Saved Provenance Certificate Note",
        [colName || "My Library", tagInfo.statusTag]
      );
      return note;
    }

    function getLastAuditForFile(pathOrKey) {
      const k = String(pathOrKey || "").trim();
      if (!k) return null;
      return auditHistory.get(k) || null;
    }

    function getItemIntegrityStatus(doiOrItemKey) {
      const raw = String(doiOrItemKey || "").trim();
      if (!raw) return null;
      const norm = core.normalizeDoi(raw);
      const low = raw.toLowerCase();
      const localHit = localRetractionCache.get(norm) || localRetractionCache.get(low);
      if (localHit && localHit.status === "retracted") return "retracted";
      const netHit = shieldCache.get(norm) || shieldCache.get(low);
      if (!netHit || !netHit.status) return localHit ? localHit.status : null;
      if (netHit.status === "retracted") return "retracted";
      if (netHit.status === "concern" || netHit.status === "erratum") return "concern";
      if (netHit.status === "preprint-superseded") return "preprint-upgraded";
      if (netHit.status === "clean") return "pass";
      return null;
    }

    function getHealth() {
      return {
        id: PLUGIN_ID,
        active: true,
        version: runtimeVersion,
        lastScore: lastAuditState?.audit?.summary ? lastAuditState.audit.summary.score : null,
        lastPath: lastAuditState?.label || null,
        cachedDois: shieldCache.size,
      };
    }

    // ── Reader & Item Navigation ─────────────────────────────────────────────

    async function openPdfAtPage(attID, pageIndex = 0, opts = {}) {
      if (attID == null || !zotero?.Reader || typeof zotero.Reader.open !== "function") return false;
      const idx = Math.max(0, Number(pageIndex) || 0);
      const openInWin = Boolean(opts && opts.openInWindow);
      const pgz = zotero.AporiaPipelineGuideZotero || null;
      if (openInWin && pgz && typeof pgz.openZoteroPdfTarget === "function") {
        return await pgz.openZoteroPdfTarget(attID, { pageIndex: idx, openInWindow: true });
      }
      await zotero.Reader.open(attID, { pageIndex: idx }, openInWin ? { openInWindow: true, openInBackground: false } : { openInBackground: false });
      return true;
    }

    async function selectZoteroItem(itemID) {
      if (itemID == null) return false;
      try {
        if (zotero?.Items && typeof zotero.Items.selectItem === "function") {
          await zotero.Items.selectItem(itemID);
          return true;
        }
        const zp = (typeof zotero?.getActiveZoteroPane === "function" && zotero.getActiveZoteroPane()) || zotero?.getMainWindow?.()?.ZoteroPane;
        if (zp && typeof zp.selectItem === "function") {
          await zp.selectItem(itemID);
          return true;
        }
      } catch (e) {
        logError(e);
      }
      return false;
    }

    function getSelectedItemsSync() {
      try {
        const zp = (typeof zotero?.getActiveZoteroPane === "function" && zotero.getActiveZoteroPane()) || zotero?.getMainWindow?.()?.ZoteroPane;
        return zp && typeof zp.getSelectedItems === "function" ? zp.getSelectedItems() || [] : [];
      } catch (_) {
        return [];
      }
    }

    function getSelectedCollectionSync() {
      try {
        const zp = (typeof zotero?.getActiveZoteroPane === "function" && zotero.getActiveZoteroPane()) || zotero?.getMainWindow?.()?.ZoteroPane;
        if (!zp) return null;
        if (typeof zp.getSelectedCollections === "function") {
          const cols = zp.getSelectedCollections();
          return (Array.isArray(cols) && cols[0]) || null;
        }
        return typeof zp.getSelectedCollection === "function" ? zp.getSelectedCollection() : null;
      } catch (_) {
        return null;
      }
    }

    async function collectNotesFromCollection(col, recursive = true) {
      const seen = new Set();
      const notes = [];
      const visit = async (c) => {
        if (!c || seen.has(c.id)) return;
        seen.add(c.id);
        const items = typeof c.getChildItems === "function" ? c.getChildItems(false) || [] : [];
        for (const it of items) {
          if (!it || it.deleted) continue;
          const t = getItemTypeName(it, zotero);
          if (t === "note") {
            const tags = getItemTags(it);
            if (!tags.includes(CERTIFICATE_TAG)) notes.push(it);
          } else if (t !== "attachment" && t !== "annotation" && typeof it.getNotes === "function") {
            const nIds = it.getNotes() || [];
            const kids = nIds.every((x) => typeof x === "object" && x) ? nIds : await getItemsByIds(nIds);
            for (const n of kids) {
              if (n && !n.deleted && !getItemTags(n).includes(CERTIFICATE_TAG)) notes.push(n);
            }
          }
        }
        if (recursive && typeof c.getChildCollections === "function") {
          for (const sub of c.getChildCollections(false) || []) {
            await visit(sub);
          }
        }
      };
      await visit(col);
      return notes;
    }

    // ── Standalone Window & Preferences Launcher ─────────────────────────────

    function openAuditWindow(opts = {}) {
      const initialTab = opts.tab || "findings";
      if (opts.bundle) {
        lastAuditState = opts.bundle;
      }
      if (auditWin && !isDeadWin(auditWin)) {
        try {
          auditWin.focus();
          auditWin.CitationProvenanceUI?.setTab?.(initialTab);
          if (typeof auditWin.CitationProvenanceUI?.applyLaunchOptions === "function") {
            auditWin.CitationProvenanceUI.applyLaunchOptions(opts);
          } else {
            auditWin.CitationProvenanceUI?.render?.();
          }
          return auditWin;
        } catch (_) {}
      }
      const win = opts.parentWin || zotero?.getMainWindow?.();
      if (!win || typeof win.openDialog !== "function") return null;
      const io = {
        api: publicApi,
        core,
        Zotero: zotero,
        Services: services,
        Components: components,
        IOUtils: ioUtils,
        initialTab,
        initialShowGuide: Boolean(opts.showGuide),
        initialOpenDoctor: Boolean(opts.openDoctor),
        initialDraftText: typeof opts.draftText === "string" ? opts.draftText : "",
        initialDraftLabel: String(opts.draftLabel || (opts.draftText ? "Evidence Loom Draft" : "") || ""),
      };
      auditWin = win.openDialog(
        "chrome://citation-provenance/content/audit-window.xhtml",
        "zcp-audit-window",
        "chrome,dialog,dependent,centerscreen,resizable,width=1280,height=820",
        io
      );
      try {
        auditWin?.focus?.();
      } catch (_) {}
      return auditWin;
    }

    function openPreferencesPane() {
      const targetPane = prefPaneID || runtimeAddonID;
      try {
        if (zotero?.Utilities?.Internal?.openPreferences) {
          zotero.Utilities.Internal.openPreferences(targetPane);
          return true;
        }
        const win = zotero?.getMainWindow?.();
        if (win?.ZoteroPane?.openPreferences) {
          win.ZoteroPane.openPreferences(targetPane);
          return true;
        }
        if (win?.Zotero_Preferences?.open) {
          win.Zotero_Preferences.open(targetPane);
          return true;
        }
      } catch (e) {
        logError(e);
      }
      return false;
    }

    // ── Suite Registry Registration ──────────────────────────────────────────

    let menusConsolidated = false;
    let unsubSuiteRegistry = null;

    function isMenuConsolidated() {
      try {
        return Boolean(
          zotero?.ResearcherSuiteRegistry &&
          typeof zotero.ResearcherSuiteRegistry.isMenuConsolidated === "function" &&
          zotero.ResearcherSuiteRegistry.isMenuConsolidated()
        );
      } catch (_) {
        return false;
      }
    }

    function syncConsolidatedMenus() {
      if (!alive) return;
      const nextConsolidated = isMenuConsolidated();
      if (nextConsolidated === menusConsolidated && registeredMenuIds.length > 0) return;
      menusConsolidated = nextConsolidated;
      unregisterMenusViaManager();
      const mainWins = zotero?.getMainWindows?.() || [];
      for (const win of mainWins) removeXulFallbackMenus(win);
      const usedManager = registerMenusViaManager();
      if (!usedManager) {
        for (const win of mainWins) addXulFallbackMenus(win);
      }
    }

    function registerWithSuiteRegistry() {
      const reg = ensureResearcherSuiteRegistry(zotero, "ResearcherSuiteRegistry");
      const descriptor = {
        id: PLUGIN_ID,
        name: "Citation Provenance Auditor",
        layer: 4,
        version: runtimeVersion,
        getHealth: () => getHealth(),
        auditNoteItem: (itemID) => auditNoteItem(itemID),
        auditActiveDraft: (target) => auditActiveDraft(target),
        getLastAuditForFile: (pathOrKey) => getLastAuditForFile(pathOrKey),
        getItemIntegrityStatus: (doiOrItemKey) => getItemIntegrityStatus(doiOrItemKey),
        getAssetFolders: () => [String(getPref("reportCollection", "🛡️ Provenance Reports"))],
        getActions: () => [
          {
            label: "🛡️ Audit Active Note",
            tooltip: "Verify verbatim quotes, page locators, and references for the selected Zotero note",
            run: () => auditActiveDraft(),
          },
          {
            label: "📋 Open Audit Workspace",
            tooltip: "Open standalone OLED Citation Provenance Auditor window",
            run: () => openAuditWindow({ tab: "findings" }),
          },
        ],
      };
      const entry = reg.registerPlugin(descriptor);
      // Guard against older Layer 2/3 registries that clone a fixed subset of fields.
      if (entry && typeof entry === "object") {
        for (const fnName of ["getHealth", "auditNoteItem", "auditActiveDraft", "getLastAuditForFile", "getItemIntegrityStatus", "getActions"]) {
          if (typeof entry[fnName] !== "function") entry[fnName] = descriptor[fnName];
        }
      }
      if (typeof reg.subscribe === "function" && !unsubSuiteRegistry) {
        unsubSuiteRegistry = reg.subscribe((_ev, detail) => {
          if (!detail || detail.id !== PLUGIN_ID) {
            syncConsolidatedMenus();
          }
        });
      }
      return entry;
    }

    function unregisterFromSuiteRegistry() {
      if (typeof unsubSuiteRegistry === "function") {
        try { unsubSuiteRegistry(); } catch (_) {}
        unsubSuiteRegistry = null;
      }
      try {
        zotero?.ResearcherSuiteRegistry?.unregisterPlugin?.(PLUGIN_ID);
      } catch (_) {}
    }

    // ── Menus (Zotero.MenuManager First, XUL Fallback) ───────────────────────

    function registerMenusViaManager() {
      if (!zotero?.MenuManager || typeof zotero.MenuManager.registerMenu !== "function") {
        return false;
      }
      try {
        const iconUrl = runtimeRootURI + "content/icons/icon.svg";
        let itemMenuId = true;
        let colMenuId = true;
        if (!isMenuConsolidated()) {
          itemMenuId = zotero.MenuManager.registerMenu({
            menuID: "zcp-item-menu",
            pluginID: runtimeAddonID,
            target: "main/library/item",
            menus: [
              {
                menuType: "menuitem",
                l10nID: "citation-provenance-item-audit-note",
                icon: iconUrl,
                onShowing: (_ev, ctx) => {
                  const items = (ctx && ctx.items) || getSelectedItemsSync();
                  const vis = !isMenuConsolidated() && items.length > 0;
                  if (ctx && typeof ctx.setVisible === "function") ctx.setVisible(vis);
                  else if (ctx && ctx.menuElem) ctx.menuElem.hidden = !vis;
                },
                onCommand: async (_ev, ctx) => {
                  const items = (ctx && ctx.items) || getSelectedItemsSync();
                  if (!items.length) return;
                  openAuditWindow({ tab: "findings" });
                  await auditNoteItem(items[0]);
                },
              },
              {
                menuType: "menuitem",
                l10nID: "citation-provenance-item-check-shield",
                icon: iconUrl,
                onShowing: (_ev, ctx) => {
                  const items = (ctx && ctx.items) || getSelectedItemsSync();
                  const vis = !isMenuConsolidated() && items.length > 0;
                  if (ctx && typeof ctx.setVisible === "function") ctx.setVisible(vis);
                  else if (ctx && ctx.menuElem) ctx.menuElem.hidden = !vis;
                },
                onCommand: async (_ev, ctx) => {
                  const items = (ctx && ctx.items) || getSelectedItemsSync();
                  if (!items.length) return;
                  openAuditWindow({ tab: "shield" });
                  await checkItemsShield(items, { runNetwork: false });
                },
              },
            ],
          });
          if (itemMenuId && itemMenuId !== true) registeredMenuIds.push(itemMenuId);

          colMenuId = zotero.MenuManager.registerMenu({
            menuID: "zcp-collection-menu",
            pluginID: runtimeAddonID,
            target: "main/library/collection",
            menus: [
              {
                menuType: "menuitem",
                l10nID: "citation-provenance-collection-audit",
                icon: iconUrl,
                onCommand: async (_ev, ctx) => {
                  const col =
                    (ctx && Array.isArray(ctx.collectionTreeRows) && ctx.collectionTreeRows[0]?.isCollection?.()
                      ? ctx.collectionTreeRows[0].ref
                      : null) ||
                    (ctx && ctx.collection) ||
                    getSelectedCollectionSync();
                  if (!col) return;
                  const notes = await collectNotesFromCollection(col, Boolean(getPref("includeSubcollections", true)));
                  openAuditWindow({ tab: "notes" });
                  await auditNoteCollection(notes, { label: `${col.name || "Collection"} (${notes.length} notes)`, libraryID: col.libraryID });
                },
              },
            ],
          });
          if (colMenuId && colMenuId !== true) registeredMenuIds.push(colMenuId);
        }

        const toolsMenuId = zotero.MenuManager.registerMenu({
          menuID: "zcp-tools-menu",
          pluginID: runtimeAddonID,
          target: "main/menubar/tools",
          menus: [
            {
              menuType: "menuitem",
              l10nID: "citation-provenance-tools-audit-draft",
              icon: iconUrl,
              onCommand: () => openAuditWindow({ tab: "notes" }),
            },
            {
              menuType: "menuitem",
              l10nID: "citation-provenance-tools-open-window",
              icon: iconUrl,
              onCommand: () => openAuditWindow({ tab: "findings" }),
            },
            {
              menuType: "menuitem",
              l10nID: "citation-provenance-tools-settings",
              onCommand: () => openPreferencesPane(),
            },
          ],
        });
        if (toolsMenuId) registeredMenuIds.push(toolsMenuId);
        if (!itemMenuId || !colMenuId || !toolsMenuId) {
          unregisterMenusViaManager();
          return false;
        }
        return true;
      } catch (e) {
        unregisterMenusViaManager();
        logError(e);
        return false;
      }
    }

    function unregisterMenusViaManager() {
      while (registeredMenuIds.length) {
        const id = registeredMenuIds.pop();
        try {
          zotero?.MenuManager?.unregisterMenu?.(id);
        } catch (_) {}
      }
    }

    function addXulFallbackMenus(win) {
      if (isDeadWin(win) || !win.document) return;
      const doc = win.document;

      const toolsPopup = doc.getElementById("menu_ToolsPopup");
      if (toolsPopup && !doc.getElementById(TOOLS_AUDIT_DRAFT_ID)) {
        const miDraft = doc.createXULElement("menuitem");
        miDraft.id = TOOLS_AUDIT_DRAFT_ID;
        miDraft.className = MENU_CLASS;
        miDraft.setAttribute("label", "🛡️ Citation Provenance Auditor — Audit Pasted Draft or File…");
        miDraft.addEventListener("command", () => openAuditWindow({ tab: "notes", parentWin: win }));
        toolsPopup.appendChild(miDraft);
      }
      if (toolsPopup && !doc.getElementById(TOOLS_OPEN_WINDOW_ID)) {
        const miOpen = doc.createXULElement("menuitem");
        miOpen.id = TOOLS_OPEN_WINDOW_ID;
        miOpen.className = MENU_CLASS;
        miOpen.setAttribute("label", "🛡️ Citation Provenance Auditor: Open Audit Workspace…");
        miOpen.addEventListener("command", () => openAuditWindow({ tab: "findings", parentWin: win }));
        toolsPopup.appendChild(miOpen);
      }
      if (toolsPopup && !doc.getElementById(TOOLS_SETTINGS_ID)) {
        const miPrefs = doc.createXULElement("menuitem");
        miPrefs.id = TOOLS_SETTINGS_ID;
        miPrefs.className = MENU_CLASS;
        miPrefs.setAttribute("label", "Citation Provenance Auditor Settings…");
        miPrefs.addEventListener("command", () => openPreferencesPane());
        toolsPopup.appendChild(miPrefs);
      }

      const itemMenu = doc.getElementById("zotero-itemmenu");
      if (itemMenu && !itemMenu._zcpBound) {
        itemMenu._zcpBound = true;
        const handler = () => {
          if (!alive) return;
          let sep = doc.getElementById(ITEM_SEP_ID);
          let miAudit = doc.getElementById(ITEM_AUDIT_ID);
          let miShield = doc.getElementById(ITEM_SHIELD_ID);
          if (!sep) {
            sep = doc.createXULElement("menuseparator");
            sep.id = ITEM_SEP_ID;
            sep.className = MENU_CLASS;
            itemMenu.appendChild(sep);
          }
          if (!miAudit) {
            miAudit = doc.createXULElement("menuitem");
            miAudit.id = ITEM_AUDIT_ID;
            miAudit.className = MENU_CLASS;
            miAudit.setAttribute("label", "🛡️ Audit Note for Citation Provenance");
            miAudit.addEventListener("command", async () => {
              const sel = getSelectedItemsSync();
              if (!sel.length) return;
              openAuditWindow({ tab: "findings", parentWin: win });
              await auditNoteItem(sel[0]);
            });
            itemMenu.appendChild(miAudit);
          }
          if (!miShield) {
            miShield = doc.createXULElement("menuitem");
            miShield.id = ITEM_SHIELD_ID;
            miShield.className = MENU_CLASS;
            miShield.setAttribute("label", "🛡️ Check Item Retractions & Preprint Status");
            miShield.addEventListener("command", async () => {
              const sel = getSelectedItemsSync();
              if (!sel.length) return;
              openAuditWindow({ tab: "shield", parentWin: win });
              await checkItemsShield(sel, { runNetwork: false });
            });
            itemMenu.appendChild(miShield);
          }
          const hasSel = !isMenuConsolidated() && getSelectedItemsSync().length > 0;
          sep.hidden = !hasSel;
          miAudit.hidden = !hasSel;
          miShield.hidden = !hasSel;
        };
        itemMenu.addEventListener("popupshowing", handler);
        menuListeners.push({ doc, popup: itemMenu, handler, prop: "_zcpBound" });
      }

      const colMenu = doc.getElementById("zotero-collectionmenu");
      if (colMenu && !colMenu._zcpBound) {
        colMenu._zcpBound = true;
        const handler = () => {
          if (!alive) return;
          let sep = doc.getElementById(COL_SEP_ID);
          let miCol = doc.getElementById(COL_AUDIT_ID);
          if (!sep) {
            sep = doc.createXULElement("menuseparator");
            sep.id = COL_SEP_ID;
            sep.className = MENU_CLASS;
            colMenu.appendChild(sep);
          }
          if (!miCol) {
            miCol = doc.createXULElement("menuitem");
            miCol.id = COL_AUDIT_ID;
            miCol.className = MENU_CLASS;
            miCol.setAttribute("label", "🛡️ Audit Collection Notes for Citation Provenance");
            miCol.addEventListener("command", async () => {
              const col = getSelectedCollectionSync();
              if (!col) return;
              const notes = await collectNotesFromCollection(col, Boolean(getPref("includeSubcollections", true)));
              openAuditWindow({ tab: "notes", parentWin: win });
              await auditNoteCollection(notes, { label: `${col.name || "Collection"} (${notes.length} notes)`, libraryID: col.libraryID });
            });
            colMenu.appendChild(miCol);
          }
          const hasCol = !isMenuConsolidated() && Boolean(getSelectedCollectionSync());
          sep.hidden = !hasCol;
          miCol.hidden = !hasCol;
        };
        colMenu.addEventListener("popupshowing", handler);
        menuListeners.push({ doc, popup: colMenu, handler, prop: "_zcpBound" });
      }
    }

    function removeXulFallbackMenus(win) {
      if (isDeadWin(win) || !win.document) return;
      const doc = win.document;
      doc.querySelectorAll(`.${MENU_CLASS}`).forEach((n) => n.remove());
      for (let i = menuListeners.length - 1; i >= 0; i--) {
        const rec = menuListeners[i];
        if (rec.doc !== doc) continue;
        menuListeners.splice(i, 1);
        try {
          rec.popup.removeEventListener("popupshowing", rec.handler);
          delete rec.popup[rec.prop];
        } catch (_) {}
      }
    }

    function buildNoteEditorContextMenu(popup, editor) {
      if (!popup || !editor) return;
      const doc = popup.ownerDocument;
      if (!doc) return;
      const oldNodes = popup.querySelectorAll ? popup.querySelectorAll('[data-zcp-note-menu="1"]') : [];
      for (const n of oldNodes) {
        try {
          n.remove();
        } catch (_) {}
      }
      const mk = (tag) => (typeof doc.createXULElement === "function" ? doc.createXULElement(tag) : doc.createElement(tag));
      const sep = mk("menuseparator");
      sep.setAttribute("data-zcp-note-menu", "1");
      const mi = mk("menuitem");
      mi.setAttribute("data-zcp-note-menu", "1");
      mi.setAttribute("label", "🛡️ Audit Note for Citation Provenance");
      mi.addEventListener("command", async () => {
        try {
          const noteItem =
            editor._item ||
            editor.item ||
            (editor._itemID != null ? await getItemById(editor._itemID) : null);
          openAuditWindow({ tab: "findings" });
          if (noteItem) {
            await auditNoteItem(noteItem);
          } else {
            showToast("Could not resolve active note item.", "warn");
          }
        } catch (e) {
          logError(e);
        }
      });
      popup.appendChild(sep);
      popup.appendChild(mi);
    }

    async function attachNoteEditorPopup(editor) {
      if (!alive || !editor) return;
      const edKey = editor.instanceID != null ? editor.instanceID : editor;
      if (hookedEditorIds.has(edKey)) return;
      hookedEditorIds.add(edKey);
      try {
        if (editor._initPromise) {
          const timeoutPromise =
            zotero?.Promise && typeof zotero.Promise.delay === "function"
              ? zotero.Promise.delay(8000)
              : new Promise((r) => {
                  const mainWin = zotero?.getMainWindow?.();
                  if (mainWin && typeof mainWin.setTimeout === "function") mainWin.setTimeout(r, 8000);
                  else r();
                });
          await Promise.race([editor._initPromise, timeoutPromise]);
        }
      } catch (_) {}
      if (!alive) return;
      const popup = editor._popup || (await waitUntil(() => (!alive ? null : editor._popup), 8000, 80));
      if (!alive || !popup || typeof popup.addEventListener !== "function") return;
      if (notePopupListeners.some(([p]) => p === popup)) return;
      const handler = (ev) => {
        if (ev && ev.target && ev.target !== popup) return;
        try {
          buildNoteEditorContextMenu(popup, editor);
        } catch (e) {
          logError(e);
        }
      };
      popup.addEventListener("popupshowing", handler);
      notePopupListeners.push([popup, handler]);
    }

    function installNoteEditorHooks() {
      const notes = zotero?.Notes;
      if (!notes) return;
      const existing = Array.isArray(notes._editorInstances) ? notes._editorInstances : [];
      for (const ed of existing) {
        attachNoteEditorPopup(ed).catch(logError);
      }
      if (typeof notes.registerEditorInstance === "function" && !editorRegisterSubscriber) {
        if (
          !notes._aporiaEditorSubscribers ||
          typeof notes._aporiaEditorSubscribers.add !== "function" ||
          typeof notes._aporiaEditorSubscribers.delete !== "function"
        ) {
          notes._aporiaEditorSubscribers = new Set();
        }
        const subs = notes._aporiaEditorSubscribers;
        editorRegisterSubscriber = (instance) => {
          if (!alive) return;
          try {
            attachNoteEditorPopup(instance).catch(logError);
          } catch (e) {
            logError(e);
          }
        };
        subs.add(editorRegisterSubscriber);
        if (!notes._aporiaEditorDispatcher) {
          const orig = notes.registerEditorInstance;
          const dispatcher = function (instance) {
            const ret = orig.apply(this, arguments);
            for (const fn of Array.from(subs)) {
              try {
                fn(instance);
              } catch (_) {}
            }
            return ret;
          };
          notes._aporiaEditorOrigRegister = orig;
          notes._aporiaEditorDispatcher = dispatcher;
          notes.registerEditorInstance = dispatcher;
        }
      }
    }

    function uninstallNoteEditorHooks() {
      const notes = zotero?.Notes;
      if (notes) {
        const subs = notes._aporiaEditorSubscribers;
        if (editorRegisterSubscriber && subs && typeof subs.delete === "function") {
          subs.delete(editorRegisterSubscriber);
        }
        if (subs && typeof subs.size === "number" && subs.size === 0 && notes._aporiaEditorDispatcher) {
          if (notes.registerEditorInstance === notes._aporiaEditorDispatcher && notes._aporiaEditorOrigRegister) {
            notes.registerEditorInstance = notes._aporiaEditorOrigRegister;
            delete notes._aporiaEditorDispatcher;
            delete notes._aporiaEditorOrigRegister;
            delete notes._aporiaEditorSubscribers;
          }
        }
      }
      editorRegisterSubscriber = null;
      for (const [popup, handler] of notePopupListeners) {
        try {
          popup.removeEventListener("popupshowing", handler);
        } catch (_) {}
        try {
          const nodes = popup.querySelectorAll ? popup.querySelectorAll('[data-zcp-note-menu="1"]') : [];
          for (const n of nodes) n.remove();
        } catch (_) {}
      }
      notePopupListeners.length = 0;
      hookedEditorIds.clear();
    }

    // ── Item Pane Section (Zotero.ItemPaneManager) ───────────────────────────

    function formatItemByline(item) {
      const creators = extractItemCreators(item);
      const year = extractItemYear4(item);
      let author = "";
      if (creators.length > 0) {
        const first = creators[0] || {};
        const name = String(first.lastName || first.name || "").trim();
        if (name) {
          author = creators.length > 2 ? name + " et al." : creators.length === 2 ? name + " & " + String((creators[1] && (creators[1].lastName || creators[1].name)) || "").trim() : name;
        }
      }
      if (author && year) return author + " · " + year;
      return author || year || "Citation & Integrity Watch";
    }

    let _paneDemoAudit = null;
    let _paneFindingFilter = "all";
    let _paneLastItemKey = "";

    function ensureItemPaneStyle(doc) {
      if (!doc) return;
      const existing = doc.getElementById(PANE_STYLE_ID);
      if (existing && (typeof existing.getAttribute === "function" ? existing.getAttribute("data-aa-rev") === "4" : existing._aaRev === "4")) return;
      const style = existing || doc.createElementNS(XHTML_NS, "style");
      style.id = PANE_STYLE_ID;
      style._aaRev = "4";
      if (typeof style.setAttribute === "function") style.setAttribute("data-aa-rev", "4");
      style.textContent = [
        ".zotero-view-item-main { min-width:0; }",
        'item-pane-custom-section[data-pane="' + PANE_SECTION_ID + '"], collapsible-section[data-pane="' + PANE_SECTION_ID + '"], collapsible-section[data-pane="' + PANE_SECTION_ID + '"] > .body, .zcp-pane-body { min-width:0; max-width:100%; width:100%; box-sizing:border-box; }',
        ".zcp-pane { display:flex; flex-direction:column; gap:6px; padding:3px 2px 6px; font-size:11.5px; color:inherit; width:100%; max-width:100%; min-width:0; box-sizing:border-box; overflow-x:clip; overflow-y:visible; contain:inline-size; }",
        ".zcp-pane-head { position:relative; display:flex; align-items:flex-start; justify-content:space-between; gap:6px; padding:6px 7px; border-radius:8px; border:1px solid rgba(217,119,6,0.3); border-left:2.5px solid #d97706; background:linear-gradient(180deg, #ffffff 0%, #f8fafc 100%); box-shadow:inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 2px rgba(15,23,42,0.04); width:100%; max-width:100%; min-width:0; box-sizing:border-box; overflow:visible; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-head { border-color:rgba(251,191,36,0.3); border-left-color:#fbbf24; background:linear-gradient(180deg, rgba(15,23,42,0.76) 0%, rgba(9,14,26,0.90) 100%); box-shadow:inset 0 1px 0 rgba(255,255,255,0.045); } }",
        ".zcp-pane-brand { display:flex; align-items:flex-start; gap:7px; min-width:0; flex:1 1 0; width:0; overflow:hidden; }",
        ".zcp-pane-logo-col { display:flex; flex-direction:column; align-items:center; gap:2.5px; flex:0 0 48px; }",
        ".zcp-pane-right { display:inline-flex; align-items:center; gap:2px; flex:0 0 auto; }",
        ".zcp-pane-icon-btn { appearance:none; box-sizing:border-box; margin:0; display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; min-width:18px; padding:0; border-radius:5px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; flex:0 0 18px; cursor:pointer; }",
        ".zcp-pane-icon-btn:hover { border-color:#d97706; color:#b45309; background:rgba(245,158,11,0.12); }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-icon-btn { background:rgba(15,23,42,0.52); border-color:rgba(148,163,184,0.36); color:#cbd5e1; } .zcp-pane-icon-btn:hover { border-color:#fbbf24; color:#fbbf24; background:rgba(251,191,36,0.16); } }",
        ".zcp-pane-doc-btn { appearance:none; box-sizing:border-box; margin:0; display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; min-width:18px; padding:0; border-radius:5px; border:1px solid rgba(16,185,129,0.48); background:rgba(16,185,129,0.14); color:#059669; flex:0 0 18px; cursor:pointer; }",
        ".zcp-pane-doc-btn:hover { background:rgba(16,185,129,0.26); border-color:rgba(16,185,129,0.82); }",
        ".zcp-pane-help-btn { appearance:none; box-sizing:border-box; margin:0; display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; min-width:18px; padding:0; border-radius:5px; border:1px solid rgba(124,58,237,0.45); background:rgba(124,58,237,0.12); color:#6d28d9; flex:0 0 18px; cursor:pointer; }",
        ".zcp-pane-help-btn:hover { background:rgba(124,58,237,0.24); border-color:rgba(139,92,246,0.82); }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-doc-btn { color:#34d399; } .zcp-pane-help-btn { color:#c4b5fd; } }",
        ".zcp-pane-aa-mark { appearance:none; box-sizing:border-box; margin:0; display:inline-flex; align-items:center; justify-content:center; width:19px; height:19px; min-width:19px; padding:0; border-radius:999px; border:1px solid rgba(124,58,237,0.38); background:rgba(124,58,237,0.11); flex:0 0 19px; cursor:pointer; }",
        ".zcp-pane-aa-mark:hover { background:rgba(124,58,237,0.22); border-color:rgba(139,92,246,0.72); }",
        ".zcp-pane-aa-mark img { display:block; width:13px; height:13px; }",
        "@media (prefers-color-scheme: light) { .zcp-pane-aa-mark { border-color:rgba(109,40,217,0.32); background:rgba(124,58,237,0.08); } }",
        ".zcp-pane-logo { width:48px; height:30px; flex:0 0 30px; display:block; border-radius:6px; }",
        ".zcp-pane-micro-pill { appearance:none; box-sizing:border-box; margin:0; width:48px; height:11.5px; padding:0 2px; border-radius:4px; border:1px solid rgba(251,191,36,0.48); background:rgba(251,191,36,0.14); color:#b45309; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:6.4px; font-weight:800; letter-spacing:0.02em; line-height:1; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; white-space:nowrap; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-micro-pill { color:#fbbf24; } }",
        ".zcp-pane-titles { display:flex; flex-direction:column; min-width:0; flex:1 1 0; width:0; gap:2.5px; overflow:hidden; }",
        ".zcp-pane-title-row { display:flex; align-items:center; justify-content:space-between; gap:4px; min-width:0; width:100%; }",
        ".zcp-pane-title { font-family:'Roboto Condensed','Inter Tight','Noto Sans Condensed',system-ui,sans-serif; font-stretch:semi-condensed; font-size:10.4px; font-weight:800; letter-spacing:0.045em; text-transform:uppercase; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:#b45309; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-title { color:#fbbf24; } }",
        ".zcp-pane-dock { display:flex; align-items:center; gap:2px; flex-wrap:wrap; min-width:0; }",
        ".zcp-pane-dock-btn { appearance:none; box-sizing:border-box; margin:0; width:18px; height:18px; min-width:18px; padding:0; border-radius:4.5px; border:1px solid rgba(148,163,184,0.24); background:rgba(15,23,42,0.08); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex:0 0 18px; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-dock-btn { background:rgba(15,23,42,0.38); } }",
        ".zcp-pane-dock-btn:hover { border-color:currentColor; }",
        ".zcp-pane-sub { font-size:10.2px; opacity:0.78; line-height:1.35; padding-bottom:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
        ".zcp-pane-bezel { display:flex; flex-direction:column; gap:5px; padding:6px; border-radius:8px; border:1px solid rgba(217,119,6,0.28); border-left:2.5px solid #d97706; background:linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%); box-shadow:inset 0 1px 2px rgba(15,23,42,0.04); min-width:0; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-bezel { background:linear-gradient(180deg, rgba(8,13,23,0.76) 0%, rgba(15,23,38,0.66) 100%); border-color:rgba(251,191,36,0.28); border-left-color:#fbbf24; box-shadow:inset 0 1px 3px rgba(0,0,0,0.44); } }",
        ".zcp-pane-gauge { display:flex; align-items:center; gap:8px; min-width:0; }",
        ".zcp-pane-ring { flex:0 0 42px; width:42px; height:42px; display:block; }",
        ".zcp-pane-meter-col { display:flex; flex-direction:column; gap:4px; flex:1 1 0; min-width:0; }",
        ".zcp-pane-verdict-row { display:flex; align-items:center; justify-content:space-between; gap:5px; min-width:0; }",
        ".zcp-pane-verdict { padding:1px 5px; border-radius:4px; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:8.4px; font-weight:800; letter-spacing:0.05em; border:1px solid rgba(148,163,184,0.34); }",
        ".zcp-pane-verdict.is-ok { border-color:rgba(52,211,153,0.52); background:rgba(16,185,129,0.16); color:#047857; }",
        ".zcp-pane-verdict.is-warn { border-color:rgba(251,191,36,0.52); background:rgba(245,158,11,0.16); color:#b45309; }",
        ".zcp-pane-verdict.is-bad { border-color:rgba(248,113,113,0.58); background:rgba(239,68,68,0.18); color:#dc2626; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-verdict.is-ok { color:#6ee7b7; } .zcp-pane-verdict.is-warn { color:#fde68a; } .zcp-pane-verdict.is-bad { color:#fecaca; } }",
        ".zcp-pane-seg-track { display:grid; grid-template-columns:repeat(10, minmax(0, 1fr)); gap:2px; padding:2px; border-radius:4px; background:rgba(15,23,42,0.12); border:1px solid rgba(148,163,184,0.2); }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-seg-track { background:rgba(2,6,23,0.58); border-color:rgba(148,163,184,0.16); } }",
        ".zcp-pane-seg { height:4.5px; border-radius:1.5px; background:rgba(148,163,184,0.22); }",
        ".zcp-pane-kpis { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:3.5px; padding:4px; border-radius:6px; background:rgba(15,23,42,0.08); border:1px solid rgba(148,163,184,0.18); min-width:0; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-kpis { background:rgba(2,6,23,0.58); border-color:rgba(148,163,184,0.16); } }",
        ".zcp-pane-kpi { appearance:none; box-sizing:border-box; margin:0; font:inherit; color:inherit; text-align:left; cursor:pointer; display:flex; flex-direction:column; align-items:flex-start; justify-content:center; gap:1.5px; padding:3px 4.5px; border-radius:4.5px; border:1px solid rgba(148,163,184,0.22); background:rgba(255,255,255,0.72); min-width:0; transition:border-color 120ms ease, background 120ms ease; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-kpi { background:rgba(15,23,42,0.78); border-color:rgba(148,163,184,0.18); } }",
        ".zcp-pane-kpi:hover { border-color:#d97706; background:rgba(251,191,36,0.12); }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-kpi:hover { border-color:#fbbf24; background:rgba(251,191,36,0.14); } }",
        ".zcp-pane-kpi.is-selected { border-color:#f59e0b; background:rgba(251,191,36,0.18); box-shadow:inset 0 0 0 1px rgba(245,158,11,0.42); }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-kpi.is-selected { border-color:#fbbf24; background:rgba(251,191,36,0.22); } }",
        ".zcp-pane-kpi-top { display:flex; align-items:center; justify-content:space-between; width:100%; gap:2.5px; }",
        ".zcp-pane-kpi-val { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:9.3px; font-weight:800; line-height:1.05; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
        ".zcp-pane-kpi-lbl { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:6.6px; font-weight:750; letter-spacing:0.02em; opacity:0.82; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }",
        ".zcp-pane-console { display:flex; align-items:center; gap:4px; padding:3px 6px; border-radius:4.5px; border:1px solid rgba(148,163,184,0.2); background:rgba(15,23,42,0.06); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:8.6px; opacity:0.86; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-console { background:rgba(2,6,23,0.48); } }",
        ".zcp-pane-pills { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:3.5px; align-items:center; min-width:0; }",
        ".zcp-pane-pill { display:inline-flex; align-items:center; justify-content:center; gap:4px; padding:2px 5px; border-radius:5px; font-size:9.6px; font-weight:650; border:1px solid rgba(148,163,184,0.34); background:rgba(148,163,184,0.1); max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
        ".zcp-pane-pill.is-clickable { cursor:pointer; }",
        ".zcp-pane-pill.is-active { border-color:#fbbf24; background:rgba(251,191,36,0.22); }",
        ".zcp-pane-pill.is-ok { border-color:rgba(52,211,153,0.48); background:rgba(52,211,153,0.16); color:#047857; }",
        ".zcp-pane-pill.is-warn { border-color:rgba(251,191,36,0.48); background:rgba(251,191,36,0.16); color:#b45309; }",
        ".zcp-pane-pill.is-bad { border-color:rgba(248,113,113,0.52); background:rgba(239,68,68,0.16); color:#dc2626; }",
        ".zcp-pane-dot { width:5.5px; height:5.5px; border-radius:999px; display:inline-block; flex:0 0 auto; }",
        ".zcp-pane-acts { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:3.5px; margin-top:2px; min-width:0; }",
        ".zcp-pane-btn { appearance:none; box-sizing:border-box; margin:0; width:100%; min-width:0; padding:3px 6px; border-radius:5.5px; border:1px solid #cbd5e1; background:linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%); color:#0f172a; box-shadow:0 1px 2px rgba(15,23,42,0.06); font-size:9.9px; font-weight:650; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }",
        ".zcp-pane-btn.is-primary { border-color:#f59e0b; background:linear-gradient(180deg, #fef3c7 0%, #fde68a 100%); color:#92400e; }",
        ".zcp-pane-btn.is-wide { grid-column:1 / -1; }",
        ".zcp-pane-btn:hover:not(:disabled) { border-color:#d97706; }",
        ".zcp-pane-btn:disabled { opacity:0.52; cursor:not-allowed; }",
        ".zcp-pane-muted { font-size:10px; opacity:0.78; line-height:1.32; overflow-wrap:anywhere; }",
        ".zcp-pane-diffs { display:flex; flex-direction:column; gap:4px; margin-top:2px; }",
        ".zcp-pane-diff-card { padding:4px 7px; border-radius:6px; border:1px solid rgba(251,191,36,0.38); border-left-width:3px; background:rgba(251,191,36,0.08); font-size:10.2px; line-height:1.35; }",
        ".zcp-pane-diff-card summary { cursor:pointer; font-weight:650; }",
        ".zcp-pane-diff-body { margin-top:4px; font-family:monospace; font-size:9.8px; line-height:1.38; word-break:break-word; }",
        ".zcp-pane-diff-del { background:rgba(239,68,68,0.22); border-bottom:1px dashed rgba(239,68,68,0.8); opacity:0.86; padding:0 2px; border-radius:3px; }",
        ".zcp-pane-diff-ins { background:rgba(16,185,129,0.22); padding:0 2px; border-radius:3px; }",
        "@media (prefers-color-scheme: dark) { .zcp-pane-pill.is-ok { color:#34d399; } .zcp-pane-pill.is-warn { color:#fbbf24; } .zcp-pane-pill.is-bad { color:#f87171; } .zcp-pane-btn { border-color:rgba(148,163,184,0.32); background:rgba(15,23,42,0.72); color:#f1f5f9; box-shadow:none; } .zcp-pane-btn.is-primary { border-color:rgba(251,191,36,0.58); background:rgba(245,158,11,0.24); color:#fef3c7; } .zcp-pane-btn:hover:not(:disabled) { border-color:#fbbf24; } }",
        ":root[data-color-scheme=\"dark\"] .zcp-pane-btn { border-color:rgba(148,163,184,0.32); background:rgba(15,23,42,0.72); color:#f1f5f9; box-shadow:none; }",
        ":root[data-color-scheme=\"dark\"] .zcp-pane-btn.is-primary { border-color:rgba(251,191,36,0.58); background:rgba(245,158,11,0.24); color:#fef3c7; }",
        ":root[data-color-scheme=\"light\"] .zcp-pane-btn { border-color:#cbd5e1; background:linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%); color:#0f172a; }",
        ":root[data-color-scheme=\"light\"] .zcp-pane-btn.is-primary { border-color:#f59e0b; background:linear-gradient(180deg, #fef3c7 0%, #fde68a 100%); color:#92400e; }",
      ].join("\n");
      if (!existing) (doc.head || doc.documentElement).appendChild(style);
    }

    function renderItemPaneContent(doc, body, item, localShield) {
      while (body.firstChild) body.removeChild(body.firstChild);
      ensureItemPaneStyle(doc);
      const win = doc.defaultView || zotero?.getMainWindow?.();
      body._zcpLiveCtx = { doc, body, item, localShield };
      if (!body._zcpThemeWatchBound && win && doc.documentElement) {
        body._zcpThemeWatchBound = true;
        const rerenderOnTheme = () => {
          const ctx = body._zcpLiveCtx;
          if (!alive || !ctx || !ctx.item || ctx.item.deleted || !body.isConnected) return;
          renderItemPaneContent(ctx.doc, ctx.body, ctx.item, ctx.localShield);
        };
        const pgZotWatch = (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) || zotero?.AporiaPipelineGuideZotero || null;
        if (pgZotWatch && typeof pgZotWatch.bindZoteroThemeWatcher === "function") {
          pgZotWatch.bindZoteroThemeWatcher(doc, rerenderOnTheme, body, { persistent: true });
        } else {
          try {
            if (typeof win.MutationObserver === "function") {
              const mo = new win.MutationObserver(rerenderOnTheme);
              mo.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
              win.addEventListener("unload", () => { try { mo.disconnect(); } catch (_) {} }, { once: true });
            }
            if (typeof win.matchMedia === "function") {
              const mq = win.matchMedia("(prefers-color-scheme: dark)");
              if (typeof mq.addEventListener === "function") {
                mq.addEventListener("change", rerenderOnTheme);
                win.addEventListener("unload", () => { try { mq.removeEventListener("change", rerenderOnTheme); } catch (_) {} }, { once: true });
              }
            }
          } catch (_) {}
        }
      }
      const pgZot = (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) || zotero?.AporiaPipelineGuideZotero || null;
      const isDark = pgZot && typeof pgZot.detectTheme === "function"
        ? pgZot.detectTheme(doc) === "dark"
        : Boolean(
            doc.documentElement?.getAttribute("data-color-scheme") === "dark" ||
            win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches
          );
      const mk = (tag, cls, text) => {
        const el = doc.createElementNS(XHTML_NS, tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = String(text);
        return el;
      };
      const wrap = mk("div", "zcp-pane");

      // Top Unified Sidebar Header matching Obsidian Citation Provenance & Research Radar (inline SVG — immune to JAR hot-swap cache)
      const SVG_NS = "http://www.w3.org/2000/svg";
      const mkSvgEl = (tag, attrs) => {
        const el = doc.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
        return el;
      };
      const head = mk("div", "zcp-pane-head");
      const brand = mk("div", "zcp-pane-brand");
      const logoCol = mk("div", "zcp-pane-logo-col");
      const logoSvg = mkSvgEl("svg", { viewBox: "0 0 48 30", width: 48, height: 30, class: "zcp-pane-logo", "aria-hidden": "true" });
      logoSvg.appendChild(mkSvgEl("rect", { x: 0.75, y: 0.75, width: 46.5, height: 28.5, rx: 6.5, fill: isDark ? "#0b111c" : "#f8fafc", stroke: isDark ? "#4a3714" : "#cbd5e1", "stroke-width": 1.1 }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 3.5, y: 3.5, width: 18.5, height: 23, rx: 4.5, fill: isDark ? "#d97706" : "#f59e0b" }));
      logoSvg.appendChild(mkSvgEl("path", { d: "M12.7 7.5L18 9.7V14.2C18 17.5 15.5 19.9 12.7 21C9.9 19.9 7.5 17.5 7.5 14.2V9.7L12.7 7.5Z", fill: "rgba(255,255,255,0.18)", stroke: "#ffffff", "stroke-width": 1.35, "stroke-linejoin": "round" }));
      logoSvg.appendChild(mkSvgEl("path", { d: "M10.4 14.1L12.1 15.8L15.4 12.2", fill: "none", stroke: "#ffffff", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 25, y: 4.5, width: 19, height: 6.2, rx: 2.2, fill: isDark ? "#111827" : "#ffffff", stroke: "#fbbf24", "stroke-opacity": 0.62 }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 27.5, y: 6.8, width: 10, height: 1.7, rx: 0.85, fill: "#fbbf24" }));
      logoSvg.appendChild(mkSvgEl("circle", { cx: 41, cy: 7.6, r: 1.3, fill: "#34d399" }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 25, y: 12.1, width: 19, height: 6.2, rx: 2.2, fill: isDark ? "#111827" : "#ffffff", stroke: "#34d399", "stroke-opacity": 0.5 }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 27.5, y: 14.4, width: 8.5, height: 1.7, rx: 0.85, fill: "#34d399" }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 25, y: 19.7, width: 19, height: 6, rx: 2.2, fill: isDark ? "#111827" : "#ffffff", stroke: "#f87171", "stroke-opacity": 0.45 }));
      logoSvg.appendChild(mkSvgEl("rect", { x: 27.5, y: 21.9, width: 7.5, height: 1.7, rx: 0.85, fill: "#f87171" }));
      logoCol.appendChild(logoSvg);
      const microPill = mk("button", "zcp-pane-micro-pill", "L4 AUDIT");
      microPill.setAttribute("type", "button");
      microPill.setAttribute("title", "L4 · Citation Provenance & Pre-Submission Audit — Click to open Workspace");
      microPill.addEventListener("click", () => openAuditWindow({ tab: "findings" }));
      logoCol.appendChild(microPill);
      brand.appendChild(logoCol);

      const titles = mk("div", "zcp-pane-titles");
      const titleRow = mk("div", "zcp-pane-title-row");
      titleRow.appendChild(mk("div", "zcp-pane-title", "Citation Provenance"));

      const rightCluster = mk("div", "zcp-pane-right");
      const mkSvgIcon = (kind) => {
        const svg = doc.createElementNS(SVG_NS, "svg");
        svg.setAttribute("width", "11");
        svg.setAttribute("height", "11");
        svg.setAttribute("aria-hidden", "true");
        if (kind === "doctor") {
          svg.setAttribute("viewBox", "0 0 24 24");
          svg.setAttribute("fill", "none");
          svg.setAttribute("stroke", "currentColor");
          svg.setAttribute("stroke-width", "2.15");
          svg.setAttribute("stroke-linecap", "round");
          svg.setAttribute("stroke-linejoin", "round");
          svg.appendChild(mkSvgEl("path", { d: "M3.5 3.5h2.5 M12 3.5h2.5 M4.8 3.5v4.7a4.2 4.2 0 0 0 8.4 0V3.5" }));
          svg.appendChild(mkSvgEl("path", { d: "M9 12.4v3.1a4.8 4.8 0 0 0 9.6 0v-2.7" }));
          svg.appendChild(mkSvgEl("circle", { cx: 18.6, cy: 10.2, r: 2.3 }));
        } else if (kind === "refresh") {
          svg.setAttribute("viewBox", "0 0 24 24");
          svg.setAttribute("fill", "none");
          svg.setAttribute("stroke", "currentColor");
          svg.setAttribute("stroke-width", "2.2");
          svg.setAttribute("stroke-linecap", "round");
          svg.setAttribute("stroke-linejoin", "round");
          svg.appendChild(mkSvgEl("path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }));
          svg.appendChild(mkSvgEl("polyline", { points: "21 3 21 9 15 9" }));
        } else {
          svg.setAttribute("viewBox", "0 0 16 16");
          const txt = mkSvgEl("text", { x: 8, y: 12.5, "text-anchor": "middle", "font-family": "Inter, system-ui, -apple-system, sans-serif", "font-size": 13, "font-weight": 900, fill: "currentColor" });
          txt.textContent = "?";
          svg.appendChild(txt);
        }
        return svg;
      };

      const refBtn = mk("button", "zcp-pane-icon-btn");
      refBtn.setAttribute("type", "button");
      refBtn.setAttribute("title", "Refresh Citation Provenance audit & offline retraction watch");
      refBtn.setAttribute("aria-label", "Refresh Citation Provenance");
      refBtn.appendChild(mkSvgIcon("refresh"));
      refBtn.addEventListener("click", async () => {
        try {
          if (_paneDemoAudit && core && typeof core.runDemoProvenanceAudit === "function") {
            _paneDemoAudit = await core.runDemoProvenanceAudit();
            renderItemPaneContent(doc, body, item, localShield);
            return;
          }
          const freshLocal = await checkLocalRetractionsForItems([item]);
          const hasNotes = getItemTypeName(item, zotero) === "note" || (typeof item.getNotes === "function" && (item.getNotes() || []).length > 0);
          if (hasNotes) {
            await auditNoteItem(item, { openWindow: false });
          }
          renderItemPaneContent(doc, body, item, freshLocal);
        } catch (e) {
          logError(e);
        }
      });
      rightCluster.appendChild(refBtn);

      const docBtn = mk("button", "zcp-pane-doc-btn");
      docBtn.setAttribute("type", "button");
      docBtn.setAttribute("title", "Organon Suite Doctor (F4) — Troubleshoot Citation Provenance or report a privacy-scrubbed GitHub issue");
      docBtn.setAttribute("aria-label", "Organon Suite Doctor");
      docBtn.appendChild(mkSvgIcon("doctor"));
      docBtn.addEventListener("click", () => {
        if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openSuiteDoctorDialog === "function") {
          AporiaPipelineGuideZotero.openSuiteDoctorDialog(doc, {
            cssUri: (typeof rootURI === "string" ? rootURI : "chrome://citation-provenance/content/") + "content/pipeline-guide-zotero.css",
            stageId: "l4",
            sourcePluginId: "zotero-citation-provenance@asstrole",
            sourcePluginName: "Citation Provenance Auditor (Zotero)",
          });
        } else {
          openAuditWindow({ tab: "findings", openDoctor: true });
        }
      });
      rightCluster.appendChild(docBtn);

      const helpBtn = mk("button", "zcp-pane-help-btn");
      helpBtn.setAttribute("type", "button");
      helpBtn.setAttribute("title", "Open Citation Provenance & .docx/.odt Pre-Submission Visual Guide");
      helpBtn.setAttribute("aria-label", "Citation Provenance Quick Guide");
      helpBtn.appendChild(mkSvgIcon("help"));
      helpBtn.addEventListener("click", () => {
        if (typeof AporiaPipelineGuideZotero !== "undefined" && typeof AporiaPipelineGuideZotero.openStudioGuideDialog === "function") {
          AporiaPipelineGuideZotero.openStudioGuideDialog(doc, "citation-provenance", {
            cssUri: (typeof rootURI === "string" ? rootURI : "chrome://citation-provenance/content/") + "content/pipeline-guide-zotero.css",
            actions: [
              {
                label: "🛡️ Open Audit Workspace",
                accent: true,
                closeOnClick: true,
                onClick: () => openAuditWindow({ tab: "findings" }),
              },
            ],
          });
        } else {
          openAuditWindow({ tab: "findings", showGuide: true });
        }
      });
      rightCluster.appendChild(helpBtn);

      const unifiedOrbTip = (pgZot && pgZot.ZOTERO_UNIFIED_ORB_TIP) || "Aporia Atelier — Click for Suite Cockpit & Plugins · Right-click for Organon Suite Doctor";
      const aaMark = mk("button", "zcp-pane-aa-mark");
      aaMark.setAttribute("type", "button");
      aaMark.setAttribute("title", unifiedOrbTip);
      aaMark.setAttribute("aria-label", unifiedOrbTip);
      const onZcpOrb = (ev) => {
        if (ev && ev.defaultPrevented) return;
        const pg = pgZot || zotero?.AporiaPipelineGuideZotero;
        if (pg && pg.handleZoteroAporiaOrbActivation) return pg.handleZoteroAporiaOrbActivation(win, doc, aaMark, ev);
        const cc = zotero?.TaxonomyTriage?.api?.openCommandCenterWindow;
        if (typeof cc === "function") cc({ parentWin: win, tab: "cockpit" });
        else openAuditWindow({ tab: "findings" });
      };
      aaMark.addEventListener("click", onZcpOrb);
      aaMark.addEventListener("contextmenu", onZcpOrb);
      const aaSvg = mkSvgEl("svg", { viewBox: "0 0 28 28", width: 13, height: 13, "aria-hidden": "true" });
      aaSvg.appendChild(mkSvgEl("path", { d: "M 19.8 4.2 A 11.4 11.4 0 1 0 23.8 8.2", fill: "none", stroke: isDark ? "#818cf8" : "#4f46e5", "stroke-width": 1.9, "stroke-linecap": "round" }));
      aaSvg.appendChild(mkSvgEl("circle", { cx: 22.3, cy: 5.7, r: 1.6, fill: isDark ? "#c4b5fd" : "#7c3aed" }));
      aaSvg.appendChild(mkSvgEl("path", { d: "M 8.6 20.4 L 14 7.0 L 19.4 20.4", fill: "none", stroke: isDark ? "#a78bfa" : "#6d28d9", "stroke-width": 2.05, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      aaSvg.appendChild(mkSvgEl("line", { x1: 10.6, y1: 15.8, x2: 17.4, y2: 15.8, stroke: "#7c3aed", "stroke-width": 1.5, "stroke-linecap": "round" }));
      aaSvg.appendChild(mkSvgEl("circle", { cx: 14, cy: 15.8, r: 1.75, fill: "#7c3aed", stroke: "#ddd6fe", "stroke-width": 0.9 }));
      aaMark.appendChild(aaSvg);
      rightCluster.appendChild(aaMark);
      titleRow.appendChild(rightCluster);
      titles.appendChild(titleRow);

      // Row-2 Canonical Zotero Suite Companion Dock (L0 -> L5)
      const zcpDockDefs = [
        {
          ok: Boolean(zotero?.LibrarySentinel && typeof zotero.LibrarySentinel.openWindow === "function"),
          color: isDark ? "#34d399" : "#047857",
          tip: "L0 · Library Sentinel — Open Hygiene & Citation Chaser",
          path: "M12 2.8L19 5.8v5.8c0 4.6-3.1 7.9-7 9.4-3.9-1.5-7-4.8-7-9.4V5.8L12 2.8z M9.2 12.2l2 2 3.8-4",
          run: () => zotero.LibrarySentinel.openWindow({ parentWin: win }),
        },
        {
          ok: Boolean(zotero?.TaxonomyNotetaker),
          color: isDark ? "#f59e0b" : "#d97706",
          tip: "L1 · Taxonomy Note-Taker — Open Nested Tag Tree Explorer",
          path: "M12 3l7 7-8.5 8.5H4v-6.5L12 3z M4 21h16",
          run: () => {
            const api = zotero.TaxonomyNotetaker.api || zotero.TaxonomyNotetaker;
            if (api && typeof api.openNestedTagTreeWindow === "function") api.openNestedTagTreeWindow({ win });
            else if (api && typeof api.openDigestForCollectionOrLibrary === "function") api.openDigestForCollectionOrLibrary(null, { win });
          },
        },
        {
          ok: Boolean(zotero?.QualitativeStudio),
          color: isDark ? "#e879f9" : "#a21caf",
          tip: "L1.5 · Qualitative Studio — Open CAQDAS, Transcripts & REFI-QDA",
          path: "M9 5H2v7l6.29 6.29c.94.94 2.48.94 3.42 0l3.58-3.58c.94-.94.94-2.48 0-3.42L9 5Z M6 9.01V9 M15 5l6.3 6.3a2.4 2.4 0 0 1 0 3.4L17 19",
          run: () => {
            const api = zotero.QualitativeStudio && (zotero.QualitativeStudio.openWindow ? zotero.QualitativeStudio : zotero.QualitativeStudio.api);
            if (api && typeof api.openWindow === "function") api.openWindow({ parentWin: win });
          },
        },
        {
          ok: Boolean(zotero?.TaxonomyTriage?.api?.openCommandCenterWindow),
          color: isDark ? "#38bdf8" : "#0284c7",
          tip: "Aporia Atelier Command Center",
          path: "M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",
          run: () => zotero.TaxonomyTriage.api.openCommandCenterWindow({ parentWin: win, tab: "objectives" }),
        },
        {
          ok: Boolean(zotero?.TaxonomyConstellation),
          color: isDark ? "#a78bfa" : "#6d28d9",
          tip: "L3 · Taxonomy Constellation — Open Epistemic Graph",
          path: "M12 3l2.2 5.3L19.5 10.5l-5.3 2.2L12 18l-2.2-5.3L4.5 10.5l5.3-2.2z",
          run: () => {
            const api = zotero.TaxonomyConstellation.api || zotero.TaxonomyConstellation;
            if (api && typeof api.openWindow === "function") api.openWindow({ parentWin: win });
            else if (api && typeof api.openConstellationWindow === "function") api.openConstellationWindow(win);
          },
        },
        {
          ok: Boolean(zotero?.EvidenceLoom),
          color: isDark ? "#fb923c" : "#c2410c",
          tip: "L3.5 · Evidence Loom — Open Manuscript Outliner & R&R Studio",
          path: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z M22 17.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65 M22 12.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65",
          run: () => {
            const api = zotero.EvidenceLoom && (zotero.EvidenceLoom.openWindow ? zotero.EvidenceLoom : zotero.EvidenceLoom.api);
            if (api && typeof api.openWindow === "function") api.openWindow({ parentWin: win });
          },
        },
        {
          ok: Boolean(zotero?.AtelierOrganon),
          color: isDark ? "#c084fc" : "#7e22ce",
          tip: "L5 · Atelier Organon — Open Multi-Model AI Workbench",
          path: "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z M15.8 8.2l-2.2 5.4-5.4 2.2 2.2-5.4z",
          run: () => {
            const api = zotero.AtelierOrganon.api || zotero.AtelierOrganon;
            if (api && typeof api.openWorkbenchWindow === "function") api.openWorkbenchWindow({ parentWin: win });
            else if (api && typeof api.openWindow === "function") api.openWindow(win);
          },
        },
      ].filter((d) => d.ok);
      let zcpDockEl = null;
      if (zcpDockDefs.length) {
        const dock = mk("div", "zcp-pane-dock");
        for (const d of zcpDockDefs) {
          const b = mk("button", "zcp-pane-dock-btn");
          b.setAttribute("type", "button");
          b.setAttribute("title", d.tip);
          b.style.color = d.color;
          const sv = mkSvgEl("svg", { viewBox: "0 0 24 24", width: 11, height: 11, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
          sv.appendChild(mkSvgEl("path", { d: d.path }));
          b.appendChild(sv);
          b.addEventListener("click", () => { try { d.run(); } catch (_) {} });
          dock.appendChild(b);
        }
        zcpDockEl = dock;
        titles.appendChild(dock);
      }

      titles.appendChild(mk("div", "zcp-pane-sub", _paneDemoAudit ? "🧪 Demo Audit · 5 sample citations (in-memory)" : formatItemByline(item)));
      brand.appendChild(titles);
      head.appendChild(brand);
      if (
        zcpDockEl &&
        typeof AporiaPipelineGuideZotero !== "undefined" &&
        typeof AporiaPipelineGuideZotero.attachZoteroPaneFloatingAppsBar === "function"
      ) {
        AporiaPipelineGuideZotero.attachZoteroPaneFloatingAppsBar(doc, {
          headEl: head,
          rightClusterEl: rightCluster,
          dockEl: zcpDockEl,
          isDark,
          accentDark: "#fbbf24",
          accentLight: "#b45309",
        });
      }
      wrap.appendChild(head);

      const doi = extractItemDoi(item, core);
      const cachedStatus = getItemIntegrityStatus(doi || item.key);
      const last = (_paneDemoAudit && _paneDemoAudit.audit) || getLastAuditForFile(item.key);
      const activeShield = (_paneDemoAudit && _paneDemoAudit.shield) || localShield;
      const isRetracted = Boolean((activeShield && activeShield.summary && activeShield.summary.retracted > 0) || cachedStatus === "retracted");

      // Forensic Chronometer + 10-Segment Meter + 6-Lamp Avionics Annunciator Bezel (1:1 parity with Obsidian AuditView)
      const bezel = mk("div", "zcp-pane-bezel");
      const gaugeBox = mk("div", "zcp-pane-gauge");
      const scoreVal = last && last.summary && Number.isFinite(Number(last.summary.score)) ? Math.round(Number(last.summary.score)) : null;
      const ringColor = isRetracted ? "#f87171" : scoreVal == null ? "#94a3b8" : scoreVal >= 85 ? "#34d399" : scoreVal >= 65 ? "#fbbf24" : "#f87171";
      const circ = 2 * Math.PI * 15.5;
      const dash = scoreVal == null ? 0 : Math.max(0, Math.min(circ, (scoreVal / 100) * circ));
      const ringSvg = mkSvgEl("svg", { viewBox: "0 0 42 42", width: 42, height: 42, class: "zcp-pane-ring", "aria-hidden": "true" });
      ringSvg.appendChild(mkSvgEl("circle", { cx: 21, cy: 21, r: 19.2, fill: "none", stroke: "rgba(148,163,184,0.25)", "stroke-width": 1.2, "stroke-dasharray": "1.1 3.9" }));
      ringSvg.appendChild(mkSvgEl("circle", { cx: 21, cy: 21, r: 15.5, fill: "none", stroke: "rgba(148,163,184,0.22)", "stroke-width": 3.4 }));
      if (scoreVal != null) {
        ringSvg.appendChild(mkSvgEl("circle", { cx: 21, cy: 21, r: 15.5, fill: "none", stroke: ringColor, "stroke-width": 3.4, "stroke-linecap": "round", "stroke-dasharray": `${dash.toFixed(1)} ${circ.toFixed(1)}`, transform: "rotate(-90 21 21)" }));
      }
      const ringTxt = mkSvgEl("text", { x: 21, y: 24.2, "text-anchor": "middle", "font-family": "ui-monospace,SFMono-Regular,Menlo,monospace", "font-size": scoreVal == null ? 10 : 10.5, "font-weight": 800, fill: ringColor });
      ringTxt.textContent = scoreVal == null ? "—" : String(scoreVal);
      ringSvg.appendChild(ringTxt);
      gaugeBox.appendChild(ringSvg);

      const meterCol = mk("div", "zcp-pane-meter-col");
      const verdictRow = mk("div", "zcp-pane-verdict-row");
      const verdictCls = isRetracted
        ? "is-bad"
        : cachedStatus === "preprint-upgraded" || cachedStatus === "concern"
          ? "is-warn"
          : scoreVal != null
            ? (scoreVal >= 85 ? "is-ok" : scoreVal >= 65 ? "is-warn" : "is-bad")
            : "";
      const verdictTxt = isRetracted
        ? "RETRACTED"
        : cachedStatus === "preprint-upgraded"
          ? "PREPRINT UPGRADE"
          : cachedStatus === "concern"
            ? "CONCERN / ERRATUM"
            : scoreVal != null
              ? (scoreVal >= 85 ? "VERIFIED" : scoreVal >= 65 ? "REVIEW" : "ALERT")
              : "STANDBY";
      verdictRow.appendChild(mk("span", "zcp-pane-verdict" + (verdictCls ? " " + verdictCls : ""), verdictTxt));
      const sSum = (last && last.summary) || {};
      verdictRow.appendChild(mk("span", "zcp-pane-muted", last ? `${sSum.quotesChecked || 0}/${sSum.quotes || 0} Q` : (doi ? "DOI Ready" : "No DOI")));
      meterCol.appendChild(verdictRow);

      const segTrack = mk("div", "zcp-pane-seg-track");
      const litSegs = scoreVal == null ? 0 : Math.max(0, Math.min(10, Math.round(scoreVal / 10)));
      for (let si = 0; si < 10; si++) {
        const seg = mk("span", "zcp-pane-seg");
        if (si < litSegs) seg.style.backgroundColor = ringColor;
        segTrack.appendChild(seg);
      }
      meterCol.appendChild(segTrack);
      gaugeBox.appendChild(meterCol);
      bezel.appendChild(gaugeBox);

      const kpis = mk("div", "zcp-pane-kpis");
      const pageCount = Number(sSum.wrongPage || 0) + Number(sSum.quotesMissingLocator || 0);
      const unverifCount = Number(sSum.unverified || 0) + Number(sSum.uncitedQuotes || 0);
      const missRefCount = Number(sSum.missingReferences || 0);
      const orphanCount = Number(sSum.orphanReferences || 0);
      const noSrcCount = Number(sSum.sourceUnavailable || 0);
      const shieldVal = isRetracted
        ? "ALERT"
        : cachedStatus === "concern"
          ? "ERRAT"
          : cachedStatus === "preprint-upgraded"
            ? "UPGRD"
            : doi
              ? "CLEAN"
              : "0 DOI";
      const shieldCol = isRetracted
        ? (isDark ? "#f87171" : "#dc2626")
        : cachedStatus === "concern" || cachedStatus === "preprint-upgraded"
          ? (isDark ? "#fbbf24" : "#b45309")
          : doi
            ? (isDark ? "#34d399" : "#047857")
            : "#94a3b8";
      const okCol = isDark ? "#34d399" : "#047857";
      const warnCol = isDark ? "#fbbf24" : "#b45309";
      const orangeCol = isDark ? "#fb923c" : "#c2410c";
      const badCol = isDark ? "#f87171" : "#dc2626";
      const violetCol = isDark ? "#c4b5fd" : "#6d28d9";
      const lampSpecs = [
        { id: "exact", lbl: "EXACT", val: last ? String(Number(sSum.exact || 0)) : "—", col: okCol, lit: Boolean(last && Number(sSum.exact || 0) > 0), tip: "Exact verbatim matches (click to filter findings)" },
        { id: "variance", lbl: "VARIANCE", val: last ? String(Number(sSum.variance || 0)) : "—", col: warnCol, lit: Boolean(last && Number(sSum.variance || 0) > 0), tip: "Minor punctuation or capitalization variances (click to filter)" },
        { id: "page", lbl: "PAGE #", val: last ? String(pageCount) : "—", col: pageCount > 0 ? orangeCol : okCol, lit: Boolean(last), tip: `${Number(sSum.wrongPage || 0)} wrong page(s), ${Number(sSum.quotesMissingLocator || 0)} missing locator(s) (click to filter)` },
        { id: "unverified", lbl: "UNVERIF", val: last ? String(unverifCount) : "—", col: unverifCount > 0 ? badCol : okCol, lit: Boolean(last), tip: `${Number(sSum.unverified || 0)} unverified quote(s), ${Number(sSum.uncitedQuotes || 0)} uncited quote(s) (click to filter)` },
        { id: "missing-ref", lbl: "MISS REF", val: last ? String(missRefCount) : "—", col: missRefCount > 0 ? badCol : okCol, lit: Boolean(last), tip: "Cited in prose but missing from bibliography (click to open Findings)" },
        { id: "orphan", lbl: "ORPHAN", val: last ? String(orphanCount) : "—", col: orphanCount > 0 ? violetCol : "#94a3b8", lit: Boolean(last && orphanCount > 0), tip: "Listed in references but uncited in text (click to open Findings)" },
        { id: "no-src", lbl: "NO SRC", val: last ? String(noSrcCount) : "—", col: noSrcCount > 0 ? warnCol : "#94a3b8", lit: Boolean(last && noSrcCount > 0), tip: "Source PDF unavailable locally (click to filter)" },
        { id: "shield", lbl: isRetracted ? "RETRACT" : "SHIELD", val: shieldVal, col: shieldCol, lit: Boolean(doi || isRetracted), tip: isRetracted ? "Retracted DOI flagged — click to inspect Shield" : (doi ? `DOI ${doi} — click to check Crossref & OpenAlex retractions` : "No DOI on selected item") },
      ];
      for (const lp of lampSpecs) {
        const isSel = _paneFindingFilter === lp.id;
        const cell = mk("button", "zcp-pane-kpi" + (isSel ? " is-selected" : ""));
        cell.setAttribute("type", "button");
        cell.setAttribute("aria-pressed", isSel ? "true" : "false");
        cell.setAttribute("title", lp.tip);
        const top = mk("div", "zcp-pane-kpi-top");
        const dot = mk("span", "zcp-pane-dot");
        dot.style.backgroundColor = lp.lit ? lp.col : "#64748b";
        top.appendChild(dot);
        const vEl = mk("span", "zcp-pane-kpi-val", lp.val);
        if (lp.lit) vEl.style.color = lp.col;
        top.appendChild(vEl);
        cell.appendChild(top);
        cell.appendChild(mk("span", "zcp-pane-kpi-lbl", lp.lbl));
        cell.addEventListener("click", async () => {
          if (lp.id === "shield") {
            if (_paneDemoAudit) {
              openAuditWindow({ tab: "shield", bundle: _paneDemoAudit });
              return;
            }
            if (doi) {
              await checkItemsShield([item], { runNetwork: true });
              const freshLocal = await checkLocalRetractionsForItems([item]);
              renderItemPaneContent(doc, body, item, freshLocal);
            } else {
              openAuditWindow({ tab: "shield" });
            }
            return;
          }
          if (!last) return;
          if ((lp.id === "missing-ref" && missRefCount > 0) || (lp.id === "orphan" && orphanCount > 0)) {
            openAuditWindow({ tab: "findings" });
            return;
          }
          _paneFindingFilter = _paneFindingFilter === lp.id ? "all" : lp.id;
          renderItemPaneContent(doc, body, item, localShield);
        });
        kpis.appendChild(cell);
      }
      bezel.appendChild(kpis);

      const watchText = isRetracted
        ? "SYS▸ RETRACTED IN OFFLINE WATCH" + (doi ? " · " + doi : "")
        : "SYS▸ WATCH CLEAN" + (doi ? " · " + doi : " · NO DOI ON ITEM");
      bezel.appendChild(mk("div", "zcp-pane-console", watchText));
      wrap.appendChild(bezel);

      if (last && Array.isArray(last.results) && last.results.length) {
        const allRes = last.results;
        const hasNoLoc = (r) => !(r && r.citation && r.citation.locator && Array.isArray(r.citation.locator.labels) && r.citation.locator.labels.length);
        const flagged = allRes.filter((r) => {
          const st = r && r.verification && r.verification.status;
          return (st && st !== "exact") || hasNoLoc(r);
        });
        const exactOnly = allRes.filter((r) => r && r.verification && r.verification.status === "exact");
        const matchLampFilter = (r, fKey) => {
          const st = String((r && r.verification && r.verification.status) || "");
          if (fKey === "exact") return st === "exact";
          if (fKey === "variance") return st === "variance";
          if (fKey === "page") return st === "wrong-page" || st === "wrong_page" || hasNoLoc(r);
          if (fKey === "unverified") return st === "unverified" || st === "not-found" || !(r && r.citation);
          if (fKey === "no-src") return st === "source-unavailable" || st === "no-source";
          if (fKey === "flagged") return (st && st !== "exact") || hasNoLoc(r);
          return true;
        };

        const filterBar = mk("div", "zcp-pane-pills");
        for (const [fId, fLbl, fCnt] of [
          ["all", "All", allRes.length],
          ["flagged", "Flagged", flagged.length],
          ["exact", "Exact", exactOnly.length],
        ]) {
          const fb = mk("button", "zcp-pane-pill is-clickable" + (_paneFindingFilter === fId ? " is-active" : ""), `${fLbl} (${fCnt})`);
          fb.setAttribute("type", "button");
          fb.addEventListener("click", () => {
            _paneFindingFilter = fId;
            renderItemPaneContent(doc, body, item, localShield);
          });
          filterBar.appendChild(fb);
        }
        wrap.appendChild(filterBar);

        const shownList = _paneFindingFilter === "all" ? allRes : allRes.filter((r) => matchLampFilter(r, _paneFindingFilter));
        if (shownList.length) {
          const diffsWrap = mk("div", "zcp-pane-diffs");
          for (let fi = 0; fi < Math.min(4, shownList.length); fi++) {
            const f = shownList[fi];
            const v = f.verification || {};
            const locLabels = (f.citation && f.citation.locator && f.citation.locator.labels) || [];
            const claimedP = locLabels.length ? "p. " + locLabels.join(",") : "No page #";
            const actualP = v.actualPages && v.actualPages.length ? " → PDF p. " + v.actualPages.join(",") : v.page ? " (p. " + v.page + ")" : "";
            const det = mk("details", "zcp-pane-diff-card");
            if (fi === 0) det.setAttribute("open", "true");
            const sum = mk("summary", "", (v.statusLabel || v.status || "Finding") + " · " + claimedP + actualP);
            det.appendChild(sum);
            const bodyBox = mk("div", "zcp-pane-diff-body");
            if (Array.isArray(v.diff) && v.diff.length) {
              for (let di = 0; di < v.diff.length; di++) {
                const seg = v.diff[di];
                if (!seg || !seg.text) continue;
                const cls = seg.op === "delete" || seg.type === "del" ? "zcp-pane-diff-del" : seg.op === "insert" || seg.type === "ins" ? "zcp-pane-diff-ins" : "";
                bodyBox.appendChild(mk("span", cls, seg.text));
              }
            } else {
              bodyBox.textContent = '"' + String((f.quote && f.quote.text) || "").slice(0, 140) + '"';
            }
            det.appendChild(bodyBox);
            diffsWrap.appendChild(det);
          }
          wrap.appendChild(diffsWrap);
        }
      }

      const btnRow = mk("div", "zcp-pane-acts");
      const btnAudit = mk("button", "zcp-pane-btn is-primary", "🛡️ Audit Notes");
      btnAudit.type = "button";
      btnAudit.title = "Audit notes on this item inline (Shift+Click to open Audit Workspace)";
      btnAudit.addEventListener("click", async (ev) => {
        _paneDemoAudit = null;
        if (ev && ev.shiftKey) {
          openAuditWindow({ tab: "findings" });
        }
        const hasNotes = getItemTypeName(item, zotero) === "note" || (typeof item.getNotes === "function" && (item.getNotes() || []).length > 0);
        if (!hasNotes) {
          openAuditWindow({ tab: "findings" });
          return;
        }
        await auditNoteItem(item, { openWindow: Boolean(ev && ev.shiftKey) });
        renderItemPaneContent(doc, body, item, localShield);
      });
      const btnDocx = mk("button", "zcp-pane-btn", "📄 .docx/.odt");
      btnDocx.type = "button";
      btnDocx.title = "Audit a Word (.docx) or LibreOffice (.odt) manuscript draft against Zotero PDFs";
      btnDocx.addEventListener("click", () => openAuditWindow({ tab: "notes" }));
      const btnDois = mk("button", "zcp-pane-btn", "🔍 Check DOIs");
      btnDois.type = "button";
      btnDois.addEventListener("click", async () => {
        _paneDemoAudit = null;
        openAuditWindow({ tab: "shield" });
        await checkItemsShield([item], { runNetwork: Boolean(doi) });
      });
      const btnDemo = mk("button", "zcp-pane-btn", _paneDemoAudit ? "Exit Demo" : "🧪 Demo");
      btnDemo.type = "button";
      btnDemo.title = _paneDemoAudit
        ? "Exit in-memory Demo Audit"
        : "Preview instant offline 5-citation Demo Audit (exact, variance, wrong page, unverified & retracted)";
      btnDemo.addEventListener("click", async () => {
        if (_paneDemoAudit) {
          _paneDemoAudit = null;
          _paneFindingFilter = "all";
        } else if (core && typeof core.runDemoProvenanceAudit === "function") {
          _paneDemoAudit = await core.runDemoProvenanceAudit();
          _paneFindingFilter = "all";
        }
        renderItemPaneContent(doc, body, item, localShield);
      });
      btnRow.appendChild(btnAudit);
      btnRow.appendChild(btnDocx);
      btnRow.appendChild(btnDois);
      btnRow.appendChild(btnDemo);

      if (last && core && typeof core.buildCertificateMarkdown === "function") {
        const buildScrubbedCertMd = async () => {
          const rawMd = core.buildCertificateMarkdown(last, activeShield, {
            pluginVersion: runtimeVersion,
            title: _paneDemoAudit ? "Demo Provenance Audit" : (extractItemTitle(item) || formatItemByline(item)),
          });
          return scrubCertificateTextForIrbFailClosed(rawMd);
        };
        const btnCert = mk("button", "zcp-pane-btn", "📜 Certificate (.md)");
        btnCert.type = "button";
        btnCert.title = _paneDemoAudit
          ? "Copy in-memory Demo Certificate (.md) to clipboard"
          : "Save IRB-scrubbed Provenance Certificate Note in Zotero (Alt+Click to copy Markdown)";
        btnCert.addEventListener("click", async (ev) => {
          try {
            const certMd = await buildScrubbedCertMd();
            if (_paneDemoAudit || (ev && ev.altKey)) {
              try {
                zotero?.Utilities?.Internal?.copyTextToClipboard?.(certMd);
              } catch (_) {}
              btnCert.textContent = "✓ Copied (.md)";
            } else {
              const bundleForNote = _paneDemoAudit || lastAuditState || { audit: last, shield: activeShield, label: extractItemTitle(item) || item.key };
              await saveCertificateAsZoteroNote(bundleForNote, { parentItem: item.isRegularItem?.() ? item : null });
              btnCert.textContent = "✓ Saved Note";
            }
          } catch (e) {
            logError(e);
          }
        });
        btnRow.appendChild(btnCert);

        const pgz =
          (win && win.AporiaPipelineGuideZotero) ||
          (typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) ||
          zotero?.AporiaPipelineGuideZotero;
        const triageShareApi = zotero?.TaxonomyTriage?.api;
        if ((pgz && typeof pgz.stageZoteroShareKitAssets === "function") || (triageShareApi && typeof triageShareApi.stageAssetsInShareKit === "function")) {
          const btnShare = mk("button", "zcp-pane-btn", "🎁 + Share Kit");
          btnShare.type = "button";
          btnShare.title = "Stage IRB-scrubbed Provenance Certificate (.md) into your 🛒 Colleague Share Kit";
          btnShare.addEventListener("click", async () => {
            try {
              const certMd = await buildScrubbedCertMd();
              const itemTitle = _paneDemoAudit ? "Demo Audit" : (extractItemTitle(item) || item.key || "Item");
              const safeSlug = String(item.key || "demo").replace(/[^a-zA-Z0-9_-]+/g, "_");
              const payload = [
                {
                  id: `zcp_cert_${safeSlug}`,
                  title: `Provenance Certificate — ${itemTitle}`,
                  fileName: `Provenance_Certificate_${safeSlug}.md`,
                  ext: ".md",
                  stageId: "l4",
                  collection: "L4 Citation Provenance",
                  sourceLabel: "Citation Provenance",
                  content: certMd,
                },
              ];
              if (pgz && typeof pgz.stageZoteroShareKitAssets === "function") {
                await pgz.stageZoteroShareKitAssets(win, payload, {
                  stageId: "l4",
                  sourceLabel: "Citation Provenance",
                  openShareTab: false,
                });
              } else {
                await triageShareApi.stageAssetsInShareKit(payload, { parentWin: win, openShareTab: false });
              }
              btnShare.textContent = "✓ In 🛒 Kit";
            } catch (e) {
              logError(e);
            }
          });
          btnRow.appendChild(btnShare);
        }
      }

      const btnOpen = mk("button", "zcp-pane-btn is-wide", "↗ Open Provenance Workspace");
      btnOpen.type = "button";
      btnOpen.addEventListener("click", () => openAuditWindow({ tab: "findings" }));
      btnRow.appendChild(btnOpen);
      wrap.appendChild(btnRow);
      body.appendChild(wrap);
    }

    function registerItemPaneSection() {
      if (itemPaneSectionID || !zotero?.ItemPaneManager?.registerSection) return itemPaneSectionID;
      try {
        try { ((typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) || zotero?.AporiaPipelineGuideZotero)?.seedCalmItemPaneDefault?.(zotero, runtimeAddonID, PANE_SECTION_ID, false); } catch (_) {}
        itemPaneSectionID = zotero.ItemPaneManager.registerSection({
          paneID: PANE_SECTION_ID,
          pluginID: runtimeAddonID,
          header: {
            l10nID: "citation-provenance-pane-header",
            icon: runtimeRootURI + "content/icons/shield-sidenav.svg",
          },
          sidenav: {
            l10nID: "citation-provenance-pane-sidenav",
            icon: runtimeRootURI + "content/icons/shield-sidenav.svg",
          },
          onInit: ({ doc }) => {
            ensureItemPaneStyle(doc);
          },
          onItemChange: ({ item, setEnabled, setSectionSummary }) => {
            const nextKey = String((item && item.key) || "");
            if (nextKey !== _paneLastItemKey) {
              _paneLastItemKey = nextKey;
              _paneDemoAudit = null;
              _paneFindingFilter = "all";
            }
            const eligible = Boolean(item && !item.deleted && (item.isRegularItem?.() || item.isNote?.() || getItemTypeName(item, zotero) === "note"));
            if (typeof setEnabled === "function") setEnabled(eligible);
            if (eligible && typeof setSectionSummary === "function") {
              const last = getLastAuditForFile(item.key);
              const doi = extractItemDoi(item, core);
              const st = getItemIntegrityStatus(doi || item.key);
              setSectionSummary(st === "retracted" ? "Retracted" : last ? `${last.summary.score}/100` : "");
            }
            return eligible;
          },
          onRender: ({ doc, body, item }) => {
            if (!alive || !item || item.deleted) return;
            if (body) {
              const seq = (renderSeqByBody.get(body) || 0) + 1;
              renderSeqByBody.set(body, seq);
            }
            renderItemPaneContent(doc, body, item, null);
          },
          onAsyncRender: async ({ doc, body, item }) => {
            if (!alive || !item || item.deleted) return;
            const seq = body ? (renderSeqByBody.get(body) || 0) + 1 : 0;
            if (body) renderSeqByBody.set(body, seq);
            const local = await checkLocalRetractionsForItems([item]);
            if (!alive || (body && renderSeqByBody.get(body) !== seq)) return;
            const foundLocalRetraction = Boolean(local && local.summary && Number(local.summary.retracted || 0) > 0);
            if (!foundLocalRetraction && body && body.firstChild) return;
            renderItemPaneContent(doc, body, item, local);
          },
        });
      } catch (e) {
        logError(e);
      }
      return itemPaneSectionID;
    }

    function unregisterItemPaneSection() {
      if (itemPaneSectionID && zotero?.ItemPaneManager?.unregisterSection) {
        try {
          zotero.ItemPaneManager.unregisterSection(itemPaneSectionID);
        } catch (e) {
          logError(e);
        }
        itemPaneSectionID = null;
      }
    }

    async function registerPrefPane() {
      if (!zotero?.PreferencePanes?.register) return;
      try {
        prefPaneID = await zotero.PreferencePanes.register({
          pluginID: runtimeAddonID,
          src: runtimeRootURI + "content/preferences.xhtml",
          scripts: [
            runtimeRootURI + "content/pipeline-guide-core.js",
            runtimeRootURI + "content/pipeline-guide-zotero.js",
            runtimeRootURI + "content/preferences.js",
          ],
          stylesheets: [runtimeRootURI + "content/pipeline-guide-zotero.css"],
          label: "Citation Provenance Auditor",
          image: runtimeRootURI + "content/icons/icon.svg",
        });
      } catch (e) {
        logError(e);
      }
    }

    function injectFtl(win) {
      try {
        win?.MozXULElement?.insertFTLIfNeeded?.("citation-provenance.ftl");
      } catch (_) {}
    }

    // ── Public API & Lifecycle Hooks ─────────────────────────────────────────

    const publicApi = {
      PREF_PREFIX,
      PLUGIN_ID,
      PROVENANCE_TAG,
      CERTIFICATE_TAG,
      STATUS_TAGS,
      MAX_SOURCE_CACHE,
      core,
      getPref,
      setPref,
      getHealth,
      getLastState: () => lastAuditState,
      getCacheStats: () => ({
        sourceEntries: sourceCache.size,
        shieldDois: shieldCache.size,
        localRetractions: localRetractionCache.size,
      }),
      clearCaches,
      onStateChange,
      buildLibraryIndex,
      resolveCitationToZoteroItem,
      resolveSourcePages,
      runAuditForMarkdown,
      auditNoteItem,
      auditNoteCollection,
      auditActiveDraft,
      checkLocalRetractionsForItems,
      runNetworkShield,
      mergeNetworkShieldIntoState,
      checkItemsShield,
      applyProvenanceTagsToItem,
      saveCertificateAsZoteroNote,
      applyNotePageQuickFix,
      scrubCertificateTextForIrbFailClosed,
      buildZoteroCertificateNoteHtml: (bundle, meta) => buildZoteroCertificateNoteHtml(bundle, meta, core),
      buildStandaloneCertificateHtml: (bundle, meta) => buildStandaloneCertificateHtml(bundle, meta, core),
      buildCertificateCsv: (bundle) => (bundle && bundle.audit ? core.buildCertificateCsv(bundle.audit, bundle.shield) : ""),
      buildCertificateMarkdown: (bundle, meta) => (bundle && bundle.audit ? core.buildCertificateMarkdown(bundle.audit, bundle.shield, Object.assign({ pluginVersion: runtimeVersion }, meta || {})) : ""),
      buildAuditStatusTags: (audit, shield, dateStr) => buildAuditStatusTags(audit, shield, core, dateStr),
      getLastAuditForFile,
      getItemIntegrityStatus,
      openPdfAtPage,
      selectZoteroItem,
      openAuditWindow,
      openPreferencesPane,
      getSelectedItems: getSelectedItemsSync,
      getSelectedCollection: getSelectedCollectionSync,
      collectNotesFromCollection,
      renderProvenanceLogoBentoSvg,
      renderProvenanceTabBannerSvg,
      renderDiffHtml,
      hasInlineDiffTokens,
      extractNoteMarkdown,
      isVisualBookAttachment,
      parseZoteroUri,
      resolveLibraryDescriptor: (lid) => resolveLibraryDescriptor(lid, zotero),
      resolveGroupLibraryID: (gid) => resolveGroupLibraryID(gid, zotero),
      sanitizeFileName,
      showToast,
    };

    const hooks = {
      async onStartup() {
        alive = true;
        await registerPrefPane();
        const mainWins = zotero?.getMainWindows?.() || [];
        for (const win of mainWins) {
          injectFtl(win);
        }
        menusConsolidated = isMenuConsolidated();
        const usedManager = registerMenusViaManager();
        if (!usedManager) {
          for (const win of mainWins) {
            addXulFallbackMenus(win);
          }
        }
        registerItemPaneSection();
        installNoteEditorHooks();
        registerWithSuiteRegistry();
        try { ((typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) || zotero?.AporiaPipelineGuideZotero)?.registerAporiaLocalBridgeOwner?.(zotero, { ownerId: runtimeAddonID, addonVersion: runtimeVersion }); } catch (_) {}
        log(`v${runtimeVersion} started (MenuManager=${usedManager})`);
      },
      async onMainWindowLoad(win) {
        injectFtl(win);
        if (!registeredMenuIds.length) addXulFallbackMenus(win);
        try {
          const pgz =
            win?.AporiaPipelineGuideZotero ||
            (typeof AporiaPipelineGuideZotero !== "undefined" ? AporiaPipelineGuideZotero : null) ||
            Zotero?.AporiaPipelineGuideZotero;
          if (pgz && typeof pgz.bindF4DoctorShortcut === "function" && win?.document) {
            pgz.bindF4DoctorShortcut(win, win.document, {
              cssUri: (typeof rootURI === "string" ? rootURI : "chrome://citation-provenance/content/") + "content/pipeline-guide-zotero.css",
              stageId: "l4",
              sourcePluginId: "zotero-citation-provenance@asstrole",
              sourcePluginName: "Citation Provenance Auditor (Zotero)",
            });
          }
        } catch (_) {}
      },
      async onMainWindowUnload(win) {
        try {
          const pg = win?.AporiaPipelineGuideZotero || (typeof AporiaPipelineGuideZotero !== "undefined" ? AporiaPipelineGuideZotero : null);
          pg?.teardownZoteroWindowOverlays?.(win);
        } catch (_) {}
        removeXulFallbackMenus(win);
      },
      async onShutdown() {
        alive = false;
        try { ((typeof AporiaPipelineGuideZotero !== "undefined" && AporiaPipelineGuideZotero) || zotero?.AporiaPipelineGuideZotero)?.unregisterAporiaLocalBridgeOwner?.(zotero, runtimeAddonID); } catch (_) {}
        uninstallNoteEditorHooks();
        unregisterFromSuiteRegistry();
        unregisterMenusViaManager();
        unregisterItemPaneSection();
        if (auditWin && !isDeadWin(auditWin)) {
          try {
            auditWin.close();
          } catch (_) {}
          auditWin = null;
        }
        for (const win of zotero?.getMainWindows?.() || []) {
          try {
            const pg = win?.AporiaPipelineGuideZotero || (typeof AporiaPipelineGuideZotero !== "undefined" ? AporiaPipelineGuideZotero : null);
            pg?.teardownZoteroWindowOverlays?.(win);
          } catch (_) {}
          removeXulFallbackMenus(win);
          try { win?.document?.getElementById?.(PANE_STYLE_ID)?.remove?.(); } catch (_) {}
        }
        if (prefPaneID && zotero?.PreferencePanes?.unregister) {
          try {
            zotero.PreferencePanes.unregister(prefPaneID);
          } catch (_) {}
          prefPaneID = null;
        }
        clearCaches();
      },
    };

    return {
      version: runtimeVersion,
      api: publicApi,
      hooks,
      _internals: {
        sourceCache,
        shieldCache,
        localRetractionCache,
        auditHistory,
        registeredMenuIds,
        getItemPaneSectionID: () => itemPaneSectionID,
      },
    };
  }

  const EXPORTS = {
    PREF_PREFIX,
    PLUGIN_ID,
    PROVENANCE_TAG,
    CERTIFICATE_TAG,
    STATUS_TAGS,
    MAX_SOURCE_CACHE,
    escapeHtml,
    decodeHtmlEntities,
    sanitizeFileName,
    resolveLibraryDescriptor,
    resolveGroupLibraryID,
    parseZoteroUri,
    buildZoteroPdfUri,
    buildZoteroSelectUri,
    extractItemCitekey,
    extractItemDoi,
    extractNoteMarkdown,
    isVisualBookAttachment,
    hasInlineDiffTokens,
    renderDiffHtml,
    renderProvenanceLogoBentoSvg,
    renderProvenanceTabBannerSvg,
    buildAuditStatusTags,
    mergeShieldResults,
    isLibraryEditable,
    ensureResearcherSuiteRegistry,
    buildZoteroCertificateNoteHtml,
    buildStandaloneCertificateHtml,
    createProvenanceAdapter,
  };

  if (typeof module === "object" && module && module.exports) {
    module.exports = EXPORTS;
  }

  // Auto-initialize when loaded inside Zotero bootstrap.js subscript scope
  if (typeof Zotero !== "undefined" && Zotero && typeof CitationProvenanceCore !== "undefined") {
    Zotero.CitationProvenance = createProvenanceAdapter({
      Zotero,
      Services: typeof Services !== "undefined" ? Services : undefined,
      Components: typeof Components !== "undefined" ? Components : undefined,
      IOUtils: typeof IOUtils !== "undefined" ? IOUtils : undefined,
      core: CitationProvenanceCore,
      rootURI: typeof rootURI !== "undefined" ? rootURI : "",
      addonID: typeof addonID !== "undefined" ? addonID : DEFAULT_ADDON_ID,
      addonVersion: typeof addonVersion !== "undefined" ? addonVersion : DEFAULT_VERSION,
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
