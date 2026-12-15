/**
 * modules/discord-theme.js
 * Injects a CSS theme preset via <style id="pingping-theme-css"> into
 * the main document and accessible same-origin iframe documents.
 */
const DISCORD_STYLE_ID = "pingping-theme-css";

const PRESETS = {
  "discord-charcoal": {
    name: "Discord Charcoal",
    vars: { bg: "#1e2024", elev: "#25282e", elev2: "#2d3139", text: "#e6e8eb", muted: "#b8bcc4", border: "#3a3f48", accent: "#5865f2", input: "#1a1d22" }
  },
  "midnight-slate": {
    name: "Midnight Slate",
    vars: { bg: "#171a21", elev: "#1f2430", elev2: "#272d3a", text: "#e7eaf0", muted: "#b7c0cf", border: "#3a4354", accent: "#7aa2ff", input: "#141821" }
  },
  "deep-obsidian": {
    name: "Deep Obsidian",
    vars: { bg: "#121316", elev: "#1a1c21", elev2: "#23262d", text: "#eceef2", muted: "#b5b9c2", border: "#333842", accent: "#8b93ff", input: "#101114" }
  }
};

function buildCss(presetKey, customCss) {
  const p = PRESETS[presetKey] || PRESETS["discord-charcoal"];
  const v = p.vars;
  const base = `
/* PingPing theme preset: ${p.name} (no transitions) */
:root {
  --pp-bg: ${v.bg};
  --pp-bg-elev: ${v.elev};
  --pp-bg-elev2: ${v.elev2};
  --pp-text: ${v.text};
  --pp-text-muted: ${v.muted};
  --pp-border: ${v.border};
  --pp-accent: ${v.accent};
  --pp-input: ${v.input};
}
html, body {
  background: var(--pp-bg) !important;
  color: var(--pp-text) !important;
}
/* Broad surface normalization (avoid media) */
body, body *:not(img):not(svg):not(video):not(canvas):not(path):not(use):not(picture):not(source) {
  border-color: var(--pp-border);
  text-shadow: none !important;
}
div, section, article, aside, main, header, footer, nav, form, table, thead, tbody, tr, td, th, li, ul, ol, p, span, label, details, summary {
  background-color: transparent;
  color: inherit;
}
main, section, article, aside, header, footer, nav, .card, .panel, .container, .content, .box, .modal, .dialog, .surface,
[class*="card"], [class*="panel"], [class*="modal"], [class*="dialog"], [class*="container"], [class*="content"], [class*="sheet"] {
  background-color: var(--pp-bg) !important;
  color: var(--pp-text) !important;
  border-color: var(--pp-border) !important;
  box-shadow: none !important;
}
input, textarea, select, button, [role="button"] {
  background-color: var(--pp-input) !important;
  color: var(--pp-text) !important;
  border-color: var(--pp-border) !important;
  box-shadow: none !important;
}
button:hover, [role="button"]:hover { background-color: var(--pp-bg-elev2) !important; }
a { color: var(--pp-accent) !important; }
hr { border-color: var(--pp-border) !important; }
* { transition: none !important; animation: none !important; }
/* Preserve media */
img, svg, canvas, video, picture, source { filter: none !important; mix-blend-mode: normal !important; background-color: transparent !important; }
`;
  const extra = (customCss || "").trim();
  return base + (extra ? "\n/* User custom CSS */\n" + extra + "\n" : "");
}

function applyToDoc(doc, cssText) {
  if (!doc) return false;
  try {
    let el = doc.getElementById(DISCORD_STYLE_ID);
    if (!el) {
      el = doc.createElement("style");
      el.id = DISCORD_STYLE_ID;
      el.setAttribute("data-pingping-theme", "1");
      (doc.head || doc.documentElement || doc.body).appendChild(el);
    }
    if (el.textContent !== cssText) el.textContent = cssText;
    return true;
  } catch { return false; }
}
function removeFromDoc(doc) { if (!doc) return; try { const el = doc.getElementById(DISCORD_STYLE_ID); if (el) el.remove(); } catch {} }

export function createDiscordThemeModule({ getSettings, getCustomCss, listDocuments }) {
  let active = false;
  function getDocs() {
    const docs = [];
    try { if (document) docs.push(document); } catch {}
    try { const extra = typeof listDocuments === "function" ? (listDocuments() || []) : []; for (const d of extra) if (d && !docs.includes(d)) docs.push(d); } catch {}
    return docs;
  }
  function apply() {
    const s = getSettings?.() || {};
    const enabled = !!s.enabled;
    const preset = s.preset || "discord-charcoal";
    const customCss = typeof getCustomCss === "function" ? getCustomCss() : (s.customCss || "");
    if (!enabled) { removeAll(); return; }
    active = true;
    const css = buildCss(preset, customCss);
    for (const doc of getDocs()) applyToDoc(doc, css);
  }
  function removeAll() { active = false; for (const doc of getDocs()) removeFromDoc(doc); }
  function destroy() { removeAll(); }
  return { apply, removeAll, destroy, isActive: () => active, styleId: DISCORD_STYLE_ID, presets: PRESETS };
}
