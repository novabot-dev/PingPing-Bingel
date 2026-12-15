// PingPing Client bundle (single file, no imports)
(() => {
"use strict";

// ---- storage.js ----
/**
 * storage.js - small namespaced localStorage wrapper for PingPing Client.
 */
const PREFIX = "ppc_v7:";
const PREFIX_FALLBACK = "ppc_v8:";

function safeParse(json, fallback) { try { return JSON.parse(json); } catch { return fallback; } }
function load(key, fallback = null) { try { const raw = localStorage.getItem(PREFIX + key); if (raw == null) return fallback; return safeParse(raw, fallback); } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { return false; } }
function remove(key) { try { localStorage.removeItem(PREFIX + key); return true; } catch { return false; } }

function defaults() {
  return {
    ui: { visible: true, x: 16, y: 16, tab: "modules", style: "liquid" },
    hideKey: { key: "F8", code: "F8", ctrl: false, shift: false, alt: false, meta: false },
    showKey: { key: "F9", code: "F9", ctrl: false, shift: false, alt: false, meta: false },
    emergencyResetKey: { key: "Backspace", code: "Backspace", ctrl: true, shift: true, alt: false, meta: false },
    hudToggleKey: { key: "H", code: "KeyH", ctrl: false, shift: true, alt: true, meta: false },
    speedrunKey: { key: "r", code: "KeyR", ctrl: false, shift: false, alt: false, meta: false },
    speedrunResetKey: { key: "f", code: "KeyF", ctrl: false, shift: false, alt: false, meta: false },
    clipSaveKey: { key: "S", code: "KeyS", ctrl: true, shift: true, alt: false, meta: false },
    modules: {
      autoNasta: { enabled: false, delayMs: 250, jitterMs: 0, paused: false },
      autoDone: { enabled: false, delayMs: 250, jitterMs: 0, paused: false },
      autoOmforsok: { enabled: false, delayMs: 250, jitterMs: 0, paused: false },
      typingGuard: { enabled: true },
      hud: { enabled: true, visible: true, linkToMainHide: false, x: 16, y: 70, showHealth: true, health: 3 },
      discordTheme: { enabled: false, preset: "discord-charcoal", customCss: "" },
      speedrun: { enabled: true, pbMs: null, lastMs: null },
      clipBuffer: { enabled: false, seconds: 30, fps: 12, saveToServer: false },
      companion: { enabled: true, baseUrl: "https://pingpingpp.duckdns.org", rpcEnabled: true, discordToken: "" }
    },
    keybindRules: [],
    profiles: { active: "Default", items: { "Default": null } }
  };
}

function deepMerge(base, src) {
  if (!src || typeof src !== "object") return base;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(src)) {
    const bv = out[k], sv = src[k];
    if (Array.isArray(sv)) out[k] = sv.slice();
    else if (bv && typeof bv === "object" && !Array.isArray(bv) && sv && typeof sv === "object") out[k] = deepMerge(bv, sv);
    else out[k] = sv;
  }
  return out;
}

function loadState() {
  const d = defaults();
  const s = load("state", {});
  const merged = deepMerge(d, s || {});
  if (!Array.isArray(merged.keybindRules)) merged.keybindRules = [];
  if (!merged.profiles?.items) merged.profiles = d.profiles;
  if (!merged.modules?.hud) merged.modules.hud = d.modules.hud;
  merged.modules.hud.health = Math.max(0, Math.min(3, Math.round(Number(merged.modules.hud.health ?? 3))));
  if (!merged.modules?.discordTheme) merged.modules.discordTheme = d.modules.discordTheme;
  if (!merged.modules.discordTheme.preset) merged.modules.discordTheme.preset = "discord-charcoal";
  return merged;
}
function saveState(state) { return save("state", state); }
function exportState(state) {
  // Never leak the Discord token into exported config JSON (incl. profiles).
  let safe = state;
  try {
    safe = JSON.parse(JSON.stringify(state || {}));
    const scrub = (o) => {
      if (!o || typeof o !== "object") return;
      for (const k of Object.keys(o)) {
        if (k === "discordToken") o[k] = "";
        else scrub(o[k]);
      }
    };
    scrub(safe);
  } catch {}
  return JSON.stringify({ __pingpingClientConfig: 1, version: 7, exportedAt: new Date().toISOString(), state: safe }, null, 2);
}
function importState(jsonText) {
  const obj = safeParse(jsonText, null);
  if (!obj || typeof obj !== "object") return { ok: false, error: "Invalid JSON" };
  const state = obj.state && typeof obj.state === "object" ? obj.state : obj;
  if (!state || typeof state !== "object") return { ok: false, error: "Missing state object" };
  return { ok: true, state: deepMerge(defaults(), state) };
}


// ---- keybinds.js ----
﻿/**
 * keybinds.js - key combo utilities and custom key remap rule engine.
 */
const SYNTHETIC_FLAG = "__ppcSynthetic";
const SYNTHETIC_EVENTS = new WeakSet();

function markSyntheticEvent(e) {
  if (!e) return;
  try { SYNTHETIC_EVENTS.add(e); } catch {}
  try { Object.defineProperty(e, SYNTHETIC_FLAG, { value: true, configurable: true }); } catch {}
}

function isSyntheticEvent(e) {
  if (!e) return false;
  try { if (SYNTHETIC_EVENTS.has(e)) return true; } catch {}
  try { if (e[SYNTHETIC_FLAG]) return true; } catch {}
  // Synthetic KeyboardEvents dispatched via constructor are usually not trusted.
  if (typeof e.isTrusted === "boolean" && e.isTrusted === false) return true;
  return false;
}

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = (target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  const role = (target.getAttribute("role") || "").toLowerCase();
  if (role === "textbox" || role === "searchbox" || role === "combobox") return true;
  return false;
}

function isTypingContext(target, doc) {
  try {
    if (isEditableTarget(target)) return true;
    const ae = (doc && doc.activeElement) || (target && target.ownerDocument && target.ownerDocument.activeElement) || null;
    if (isEditableTarget(ae)) return true;
  } catch {}
  return false;
}

function normalizeKeyEvent(e) {
  return { key: e.key || "", code: e.code || "", ctrl: !!e.ctrlKey, shift: !!e.shiftKey, alt: !!e.altKey, meta: !!e.metaKey };
}

function comboToString(combo) {
  if (!combo) return "(none)";
  const parts = [];
  if (combo.ctrl) parts.push("Ctrl");
  if (combo.alt) parts.push("Alt");
  if (combo.shift) parts.push("Shift");
  if (combo.meta) parts.push("Meta");
  let key = combo.key || combo.code || "";
  if (key === " ") key = "Space";
  const code = combo.code || "";
  const map = {
    AltLeft: "Left Alt", AltRight: "Right Alt / AltGr",
    ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl",
    ShiftLeft: "Left Shift", ShiftRight: "Right Shift",
    MetaLeft: "Meta", MetaRight: "Meta",
    Escape: "Esc", Backspace: "Backspace", Enter: "Enter", Tab: "Tab",
    ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight",
    IntlBackslash: "§/½ (IntlBackslash)", Backquote: "`/§",
  };
  let label = map[code] || key;
  if (label === "\\") label = "Backslash (\\)";
  if (label.length === 1) label = label.toUpperCase();
  parts.push(label);
  return parts.join("+");
}

function normKey(v) { return String(v || "").toLowerCase(); }

function eventMatchesCombo(e, combo) {
  if (!e || !combo) return false;
  const code = combo.code ? String(combo.code) : "";
  const key = combo.key ? String(combo.key) : "";
  const codeMatch = code ? (e.code === code) : false;
  const keyMatch = key ? (normKey(e.key) === normKey(key)) : false;
  // Layout-friendly: accept either code or key match.
  const primary = codeMatch || keyMatch;
  if (!primary) return false;

  const k = normKey(key);
  const isAltOnly = k === "alt" || code === "AltLeft" || code === "AltRight";
  const isCtrlOnly = k === "control" || code === "ControlLeft" || code === "ControlRight";
  const isShiftOnly = k === "shift" || code === "ShiftLeft" || code === "ShiftRight";
  const isMetaOnly = k === "meta" || code === "MetaLeft" || code === "MetaRight";

  if (!isCtrlOnly && !!combo.ctrl !== !!e.ctrlKey) return false;
  if (!isAltOnly && !!combo.alt !== !!e.altKey) return false;
  if (!isShiftOnly && !!combo.shift !== !!e.shiftKey) return false;
  if (!isMetaOnly && !!combo.meta !== !!e.metaKey) return false;
  return true;
}

function comboFromEvent(e, { includeModifiers = true } = {}) {
  return {
    key: e.key || "",
    code: e.code || "",
    ctrl: includeModifiers ? !!e.ctrlKey : false,
    shift: includeModifiers ? !!e.shiftKey : false,
    alt: includeModifiers ? !!e.altKey : false,
    meta: includeModifiers ? !!e.metaKey : false,
  };
}

function isModifierOnlyEvent(e) {
  const k = e.key || "";
  return k === "Shift" || k === "Control" || k === "Alt" || k === "Meta";
}

function createRuleId() {
  return "rule_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function normalizeRule(rule) {
  return {
    id: rule?.id || createRuleId(),
    enabled: !!rule?.enabled,
    from: { key: rule?.from?.key || "", code: rule?.from?.code || "", ctrl: !!rule?.from?.ctrl, shift: !!rule?.from?.shift, alt: !!rule?.from?.alt, meta: !!rule?.from?.meta },
    to:   { key: rule?.to?.key || "", code: rule?.to?.code || "", ctrl: !!rule?.to?.ctrl, shift: !!rule?.to?.shift, alt: !!rule?.to?.alt, meta: !!rule?.to?.meta }
  };
}

function createKeybindEngine({ getRules, onRuleTriggered, shouldIgnoreEvent } = {}) {
  const attached = new Set(); // win objects
  let installed = false;
  let lastFiredAt = 0;

  function matchesRuleFrom(e, rule) { return eventMatchesCombo(e, rule.from); }

  function dispatchRemappedKey(originalEvent, rule) {
    const target = originalEvent.target || (originalEvent.view && originalEvent.view.document && originalEvent.view.document.activeElement) || document.activeElement || window;
    const to = rule.to || {};
    const init = {
      key: to.key || to.code || "",
      code: to.code || "",
      bubbles: true, cancelable: true, composed: true,
      ctrlKey: !!to.ctrl, shiftKey: !!to.shift, altKey: !!to.alt, metaKey: !!to.meta,
      repeat: false, location: 0
    };
    let synth;
    try { synth = new KeyboardEvent("keydown", init); }
    catch { synth = document.createEvent("KeyboardEvent"); synth.initKeyboardEvent("keydown", true, true, window, init.key, 0, init.ctrlKey, init.altKey, init.shiftKey, init.metaKey); }
    try { markSyntheticEvent(synth); Object.defineProperty(synth, "__ppcRuleId", { value: rule.id, configurable: true }); } catch {}

    originalEvent.preventDefault();
    originalEvent.stopImmediatePropagation();
    try { target.dispatchEvent(synth); } catch {}
    try { const up = new KeyboardEvent("keyup", { ...init, bubbles: true, cancelable: true }); markSyntheticEvent(up); target.dispatchEvent(up); } catch {}

    if (typeof onRuleTriggered === "function") { try { onRuleTriggered(rule, originalEvent); } catch {} }
  }

  function onKeyDown(e) {
    try {
      if (!e || isSyntheticEvent(e)) return; // loop protection
      if (e.isComposing) return;
      if (isModifierOnlyEvent(e)) return;
      if (typeof shouldIgnoreEvent === "function" && shouldIgnoreEvent(e)) return;
      // Don't remap when typing in inputs/textareas/contenteditable
      const doc = (e.view && e.view.document) || document;
      if (isTypingContext(e.target, doc)) return;

      const rules = typeof getRules === "function" ? (getRules() || []) : [];
      for (const raw of rules) {
        const rule = normalizeRule(raw);
        if (!rule.enabled) continue;
        // Avoid self-loop rules
        if (eventMatchesCombo(e, rule.from) && rule.to && rule.to.code === rule.from.code && !!rule.to.ctrl === !!rule.from.ctrl && !!rule.to.shift === !!rule.from.shift && !!rule.to.alt === !!rule.from.alt && !!rule.to.meta === !!rule.from.meta) {
          continue;
        }
        if (matchesRuleFrom(e, rule)) {
          // simple debounce guard
          const now = Date.now();
          if (now - lastFiredAt < 10) return;
          lastFiredAt = now;
          dispatchRemappedKey(e, rule);
          return;
        }
      }
    } catch {}
  }

  function attachToWindow(win) {
    if (!win) return false;
    if (attached.has(win)) return true;
    try {
      win.addEventListener("keydown", onKeyDown, true);
      attached.add(win);
      return true;
    } catch { return false; }
  }

  function detachFromWindow(win) {
    if (!win || !attached.has(win)) return;
    try { win.removeEventListener("keydown", onKeyDown, true); } catch {}
    attached.delete(win);
  }

  function install() {
    if (installed) return;
    attachToWindow(window);
    installed = true;
  }

  function uninstall() {
    for (const win of Array.from(attached)) detachFromWindow(win);
    installed = false;
  }

  function reset() {
    // No held-key state in this simple engine, but keep hook for lifecycle/reset.
    lastFiredAt = 0;
  }

  return { install, uninstall, reset, attachToWindow, detachFromWindow, isInstalled: () => installed };
}


// ---- ui.js ----
/**
 * ui.js - PingPing Client UI (closed Shadow DOM). Glossy "liquid glass" style, zero transitions.
 * Tabs: Modules, Keybinds, HUD, Theme
 */

let NO_TRANSITION = "transition:none !important; animation:none !important;";

function createUI({ initialState, onStateChange, onAction }) {
  const host = document.createElement("div");
  host.style.cssText = `all:initial !important; position:fixed !important; z-index:2147483647 !important; top:0 !important; left:0 !important; width:0 !important; height:0 !important; ${NO_TRANSITION}`;
  const shadow = host.attachShadow({ mode: "closed" });

  let state = structuredClone(initialState);
  if (!state.ui) state.ui = {};
  if (!state.ui.style) state.ui.style = "liquid";
  let capturing = null; // {type:'hideKey'|'showKey'|'emergencyResetKey'|'hudToggleKey'|'ruleFrom'|'ruleTo', ruleId?}
  let configText = "";

  const style = document.createElement("style");
  style.textContent = `
    :host, * { box-sizing: border-box; ${NO_TRANSITION} }
    * { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Arial, sans-serif; }
    .panel {
      position: fixed;
      top: ${Number(state.ui?.y ?? 16)}px; left: ${Number(state.ui?.x ?? 16)}px;
      width: 700px; height: 440px;
      color: #f4f7fb;
      border-radius: 22px;
      overflow: hidden;
      ${NO_TRANSITION}
    }
    .panel.hidden { display:none !important; }

    /* Default: genuine Liquid Glass (clear, glossy, low-fill) */
    .panel.style-liquid {
      background:
        linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.06) 42%, rgba(170,210,255,0.05) 100%),
        rgba(18, 24, 34, 0.10);
      border: 1px solid rgba(255,255,255,0.38);
      box-shadow:
        0 18px 44px rgba(0,0,0,0.28),
        0 2px 8px rgba(0,0,0,0.14),
        inset 0 1px 0 rgba(255,255,255,0.72),
        inset 0 -1px 0 rgba(255,255,255,0.16),
        inset 0 0 0 1px rgba(255,255,255,0.10);
      backdrop-filter: blur(6px) saturate(170%);
      -webkit-backdrop-filter: blur(6px) saturate(170%);
    }
    .sheen { display:none; position:absolute; inset:0; pointer-events:none; border-radius:inherit; }
    .style-liquid .sheen {
      display:block;
      background:
        linear-gradient(180deg, rgba(255,255,255,0.26) 0%, rgba(255,255,255,0.06) 18%, rgba(255,255,255,0.00) 42%),
        radial-gradient(85% 45% at 12% 0%, rgba(255,255,255,0.20), rgba(255,255,255,0.00) 72%);
      mix-blend-mode: screen;
    }
    /* Subtle edge refraction overlay (Chromium SVG backdrop-filter where supported). Center stays clean. */
    .edge-refraction { display:none; position:absolute; inset:0; pointer-events:none; border-radius:inherit; }
    .style-liquid .edge-refraction {
      display:block;
      /* Fallback no-op blur if url() filter is unsupported */
      backdrop-filter: blur(0px);
      -webkit-backdrop-filter: blur(0px);
      backdrop-filter: url(#pp-glass-refraction);
      -webkit-backdrop-filter: url(#pp-glass-refraction);
      opacity: 0.55;
      -webkit-mask-image: radial-gradient(closest-side, transparent 72%, rgba(0,0,0,0.35) 86%, #000 100%);
      mask-image: radial-gradient(closest-side, transparent 72%, rgba(0,0,0,0.35) 86%, #000 100%);
    }

    /* Frosted Glass (explicit higher-blur / higher-tint option) */
    .panel.style-frosted {
      background: rgba(35, 40, 48, 0.58);
      border: 1px solid rgba(255,255,255,0.22);
      box-shadow: 0 14px 30px rgba(0,0,0,0.30), inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -1px 0 rgba(255,255,255,0.10);
      backdrop-filter: blur(18px) saturate(120%);
      -webkit-backdrop-filter: blur(18px) saturate(120%);
    }
    .style-frosted .edge-refraction { display:none !important; }
    .layout { position:relative; display:flex; height:100%; min-height:0; }
    .sidebar {
      width: 150px; min-width:150px; padding: 14px 10px 10px 10px;
      border-right: 1px solid rgba(255,255,255,0.14);
      background: linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02));
      display:flex; flex-direction:column; gap:8px;
    }
    .brand { padding: 4px 6px 8px 6px; }
    .title { font-size:16px; font-weight:700; color:#fff; letter-spacing:.2px; text-shadow: 0 1px 10px rgba(0,0,0,0.2); }
    .subtitle { font-size:10px; color:rgba(235,242,255,0.75); margin-top:3px; }
    .side-tabs { display:flex; flex-direction:column; gap:6px; }
    .tab {
      text-align:left; border:1px solid rgba(255,255,255,0.14);
      background: rgba(255,255,255,0.06); color: rgba(243,247,252,0.92);
      padding:9px 10px; font-size:12px; border-radius:12px; cursor:pointer;
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.16); ${NO_TRANSITION}
    }
    .tab.active {
      background: linear-gradient(180deg, rgba(150,205,255,0.55), rgba(80,130,235,0.28));
      color:#fff; border-color: rgba(175,215,255,0.75);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.62), 0 6px 14px rgba(40,90,180,0.18);
    }
    .sidebar-spacer { flex:1; }
    .side-note { font-size:10px; color:rgba(230,238,248,0.68); padding:6px; line-height:1.35; }

    .main { flex:1; min-width:0; display:flex; flex-direction:column; min-height:0; }
    .header {
      display:flex; align-items:center; justify-content:space-between; gap:10px;
      padding: 12px 14px;
      background: linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0.03));
      border-bottom: 1px solid rgba(255,255,255,0.12);
      cursor: move; user-select:none;
    }
    .header-title { font-size:13px; font-weight:700; color:#fff; }
    .header-sub { font-size:10px; color:rgba(230,238,248,0.72); margin-top:2px; }
    .header-actions { display:flex; gap:8px; align-items:center; }
    .pill { font-size:10px; padding:5px 8px; border-radius:999px; border:1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color:rgba(245,248,252,0.95); }
    .icon-btn, .btn {
      border:1px solid rgba(255,255,255,0.24);
      background: linear-gradient(180deg, rgba(255,255,255,0.24), rgba(255,255,255,0.08));
      color:#fff; border-radius:11px; padding:7px 10px; font-size:11px; cursor:pointer;
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.42); ${NO_TRANSITION}
    }
    .btn.primary { background: linear-gradient(180deg, rgba(130,185,255,0.65), rgba(70,120,235,0.35)); border-color: rgba(170,210,255,0.7); }
    .btn.danger { background: linear-gradient(180deg, rgba(255,120,120,0.35), rgba(120,40,40,0.25)); border-color: rgba(255,150,150,0.45); }
    .btn.capture { background: linear-gradient(180deg, rgba(255,205,120,0.40), rgba(140,95,20,0.25)); border-color: rgba(255,220,150,0.55); color:#fff; }
    .btn.small { padding:5px 8px; font-size:10px; }

    .content { flex:1; min-height:0; overflow:auto; padding:12px 14px 10px 14px; }
    .grid { display:grid; grid-template-columns: 1fr 1fr; gap:10px; align-items:start; }
    .section {
      border:1px solid rgba(255,255,255,0.14);
      background: linear-gradient(180deg, rgba(255,255,255,0.12), rgba(255,255,255,0.05));
      border-radius:14px; padding:10px; margin-bottom:10px;
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.28);
      min-width:0;
    }
    .section.full { grid-column: 1 / -1; }
    .section h3 { margin:0 0 8px 0; font-size:12px; color:#fff; }
    .row { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:7px 0; }
    .row.col { align-items:stretch; flex-direction:column; }
    .label { font-size:11px; color:rgba(242,246,252,0.94); }
    .muted { font-size:10px; color:rgba(225,233,245,0.72); line-height:1.4; }
    input[type="number"], input[type="text"], input[type="password"], select, textarea {
      width: 150px; background: rgba(10,14,20,0.30); color:#f5f8fc;
      border:1px solid rgba(255,255,255,0.16); border-radius:10px; padding:7px 8px; font-size:11px;
      box-shadow: inset 0 1px 2px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.08);
      ${NO_TRANSITION}
    }
    textarea { width:100%; min-height:90px; resize:vertical; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size:10px; }
    input[type="checkbox"] { width:16px; height:16px; accent-color:#8ec5ff; }
    .btn-row { display:flex; gap:8px; flex-wrap:wrap; }
    .kbd { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size:10px; padding:3px 6px; background: rgba(0,0,0,0.20); border:1px solid rgba(255,255,255,0.14); border-radius:8px; color:#f3f7fb; }
    .rules { display:flex; flex-direction:column; gap:8px; }
    .rule { border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:8px; background: rgba(0,0,0,0.10); }
    .rule-top { display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:6px; }
    .rule-grid { display:grid; grid-template-columns: 1fr auto 1fr; gap:6px; align-items:center; }
    .arrow { color:rgba(235,242,255,0.8); font-size:12px; text-align:center; }
    .statusbar { padding: 8px 14px; border-top: 1px solid rgba(255,255,255,0.10); background: rgba(0,0,0,0.10); font-size:10px; color:rgba(230,238,248,0.82); min-height:30px; white-space:pre-wrap; }
  `;
  shadow.appendChild(style);

  const root = document.createElement("div");
  root.className = "panel style-" + (state.ui.style === "frosted" ? "frosted" : "liquid");
  root.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false">
      <defs>
        <filter id="pp-glass-refraction" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.028" numOctaves="2" seed="7" result="noise" />
          <feComponentTransfer in="noise" result="softNoise">
            <feFuncR type="gamma" amplitude="1" exponent="1.2" offset="0" />
            <feFuncG type="gamma" amplitude="1" exponent="1.2" offset="0" />
          </feComponentTransfer>
          <feGaussianBlur in="softNoise" stdDeviation="1.2" result="blurNoise" />
          <feDisplacementMap in="SourceGraphic" in2="blurNoise" scale="8" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
    <div class="sheen"></div>
    <div class="edge-refraction" aria-hidden="true"></div>
    <div class="layout">
      <div class="sidebar">
        <div class="brand">
          <div class="title">PingPing</div>
          <div class="subtitle">Bingel client</div>
        </div>
        <div class="side-tabs">
          <button class="tab active" data-tab="modules">Modules</button>
          <button class="tab" data-tab="keybinds">Keybinds</button>
          <button class="tab" data-tab="hud">HUD</button>
          <button class="tab" data-tab="theme">Theme</button>
        </div>
        <div class="sidebar-spacer"></div>
        <div class="side-note">F8 hide • F9 show<br>Ctrl+Shift+P unbrick</div>
      </div>
      <div class="main">
        <div class="header" id="ppcHeader">
          <div>
            <div class="header-title" id="ppcHeaderTitle">Modules</div>
            <div class="header-sub" id="ppcHeaderSub">Automation & safety</div>
          </div>
          <div class="header-actions">
            <span class="pill" id="ppcStylePill">${state.ui.style === "frosted" ? "Frosted" : "Liquid Glass"}</span>
            <button class="icon-btn" id="ppcHideBtn" title="Hide (uses Hide Key too)">Hide</button>
          </div>
        </div>
        <div class="content">
          <div id="tab-modules"></div>
          <div id="tab-keybinds" style="display:none;"></div>
          <div id="tab-hud" style="display:none;"></div>
          <div id="tab-theme" style="display:none;"></div>
        </div>
        <div class="statusbar" id="ppcStatusText"></div>
      </div>
    </div>
  `;
  shadow.appendChild(root);

  function q(sel) { return root.querySelector(sel); }
  function qa(sel) { return Array.from(root.querySelectorAll(sel)); }
  function persist() { try { onStateChange?.(structuredClone(state)); } catch {} }
  function act(name, payload) { try { onAction?.(name, payload); } catch {} }
  function setStatus(text) { const el = q("#ppcStatusText"); if (el) el.textContent = String(text || ""); }
  function applyUiStyle() {
    const mode = state.ui?.style === "frosted" ? "frosted" : "liquid";
    root.classList.toggle("style-frosted", mode === "frosted");
    root.classList.toggle("style-liquid", mode === "liquid");
    const pill = q("#ppcStylePill"); if (pill) pill.textContent = mode === "frosted" ? "Frosted" : "Liquid Glass";
  }
  function tabMeta(tab){
    if(tab==="keybinds") return ["Keybinds","Show/hide, remaps, emergency reset"];
    if(tab==="hud") return ["HUD","Main HUD + Health field"];
    if(tab==="theme") return ["Theme","Bingel CSS presets + UI style + config"];
    return ["Modules","Automation & safety"];
  }

  function setTab(tab) {
    state.ui.tab = tab;
    qa(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    q("#tab-modules").style.display = tab === "modules" ? "" : "none";
    q("#tab-keybinds").style.display = tab === "keybinds" ? "" : "none";
    q("#tab-hud").style.display = tab === "hud" ? "" : "none";
    q("#tab-theme").style.display = tab === "theme" ? "" : "none";
    const m = tabMeta(tab); const t=q("#ppcHeaderTitle"); const sub=q("#ppcHeaderSub"); if(t) t.textContent=m[0]; if(sub) sub.textContent=m[1];
    persist();
  }

  function clampNum(v, min, max, fallback) { const n = Number(v); if (!Number.isFinite(n)) return fallback; return Math.max(min, Math.min(max, n)); }
  function escapeHtml(s) { return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

  function comboBtn(type, ruleId) {
    const active = capturing && capturing.type === type && (ruleId ? capturing.ruleId === ruleId : true);
    let text = "(none)";
    if (type === "hideKey") text = comboToString(state.hideKey);
    else if (type === "showKey") text = comboToString(state.showKey);
    else if (type === "emergencyResetKey") text = comboToString(state.emergencyResetKey);
    else if (type === "hudToggleKey") text = comboToString(state.hudToggleKey);
    else if (type === "speedrunKey") text = comboToString(state.speedrunKey);
    else if (type === "speedrunResetKey") text = comboToString(state.speedrunResetKey);
    else if (type === "clipSaveKey") text = comboToString(state.clipSaveKey);
    else if (type === "ruleFrom") { const r = (state.keybindRules || []).find(x => x.id === ruleId); text = comboToString(r?.from); }
    else if (type === "ruleTo") { const r = (state.keybindRules || []).find(x => x.id === ruleId); text = comboToString(r?.to); }
    return `<button class="btn ${active ? "capture" : ""}" data-cap="${type}" data-rule-id="${ruleId || ""}">${active ? "Press keys... (Esc cancel)" : escapeHtml(text)}</button>`;
  }

  function renderModules() {
    const m = state.modules;
    const el = q("#tab-modules");
    el.innerHTML = `
      <div class="section">
        <h3>Auto-Nästa</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="mNastaEn" ${m.autoNasta.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Paused</div><input type="checkbox" id="mNastaPaused" ${m.autoNasta.paused ? "checked" : ""}></div>
        <div class="row"><div class="label">Delay (ms)</div><input type="number" id="mNastaDelay" min="0" max="10000" value="${Number(m.autoNasta.delayMs ?? 250)}"></div>
        <div class="row"><div class="label">Jitter (ms)</div><input type="number" id="mNastaJitter" min="0" max="5000" value="${Number(m.autoNasta.jitterMs ?? 0)}"></div>
      </div>
      <div class="section">
        <h3>Auto-Done</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="mDoneEn" ${m.autoDone.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Paused</div><input type="checkbox" id="mDonePaused" ${m.autoDone.paused ? "checked" : ""}></div>
        <div class="row"><div class="label">Delay (ms)</div><input type="number" id="mDoneDelay" min="0" max="10000" value="${Number(m.autoDone.delayMs ?? 250)}"></div>
        <div class="row"><div class="label">Jitter (ms)</div><input type="number" id="mDoneJitter" min="0" max="5000" value="${Number(m.autoDone.jitterMs ?? 0)}"></div>
      </div>
      <div class="section">
        <h3>Speedrun Mode</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="mSrEn" ${m.speedrun?.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">PB</div><div class="kbd" id="mSrPb">${(m.speedrun?.pbMs==null) ? "--" : (Math.floor(m.speedrun.pbMs/60000)+":"+String(Math.floor((m.speedrun.pbMs%60000)/1000)).padStart(2,"0")+"."+Math.floor((m.speedrun.pbMs%1000)/100))}</div></div>
        <div class="btn-row">
          <button class="btn" id="srResetTimer">Reset timer</button>
          <button class="btn danger" id="srResetPb">Reset PB</button>
        </div>
        <div class="muted">Press the Speedrun keybind (default R) to start/stop. PB saves automatically when you beat it. Timer shows in HUD.</div>
      </div>
      <div class="section">
        <h3>Clip Buffer (30s)</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="mClipEn" ${m.clipBuffer?.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Buffer seconds</div><input type="number" id="mClipSec" min="5" max="120" value="${Number(m.clipBuffer?.seconds ?? 30)}"></div>
        <div class="row"><div class="label">FPS (school laptop: 10-15)</div><input type="number" id="mClipFps" min="5" max="30" value="${Number(m.clipBuffer?.fps ?? 12)}"></div>
        <div class="row"><div class="label">Save to server folder (instead of download)</div><input type="checkbox" id="mClipServer" ${m.clipBuffer?.saveToServer ? "checked" : ""}></div>
        <div class="btn-row">
          <button class="btn" id="clipStartBtn">Start buffer</button>
          <button class="btn" id="clipStopBtn">Stop buffer</button>
          <button class="btn primary" id="clipSaveBtn">Save clip now</button>
        </div>
        <div class="muted">Default: downloads clip in Chrome. Enable "Save to server folder" to save into the running server\'s clips/ folder (pingpingpp.duckdns.org). Ctrl+Shift+S saves the last ~30s (default, rebindable).</div>
      </div>
      <div class="section">
        <h3>Discord RPC</h3>
        <div class="row"><div class="label">Companion server</div><input type="checkbox" id="mCompEn" ${m.companion?.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Discord RPC push</div><input type="checkbox" id="mRpcEn" ${m.companion?.rpcEnabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Server URL</div><input type="text" id="mCompUrl" value="${escapeHtml(m.companion?.baseUrl || 'https://pingpingpp.duckdns.org')}"></div>
        <div class="row"><div class="label">Discord token</div><input type="password" id="mCompToken" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="paste token" value="${escapeHtml(m.companion?.discordToken || "")}"></div>
        <div class="btn-row">
          <button class="btn danger" id="compClearTokenBtn">Clear token</button>
        </div>
        <div class="muted">Discord token is saved only in this browser and sent only to the Server URL above with RPC updates; config exports strip it. Presence is only pushed while you are in an uppgift.</div>
      </div>
      <div class="section">
        <h3>Auto-Omförsök</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="mOmfEn" ${m.autoOmforsok?.enabled ? "checked" : ""}></div>
        <div class="row"><div class="label">Paused</div><input type="checkbox" id="mOmfPaused" ${m.autoOmforsok?.paused ? "checked" : ""}></div>
        <div class="row"><div class="label">Delay (ms)</div><input type="number" id="mOmfDelay" min="0" max="10000" value="${Number(m.autoOmforsok?.delayMs ?? 250)}"></div>
        <div class="row"><div class="label">Jitter (ms)</div><input type="number" id="mOmfJitter" min="0" max="5000" value="${Number(m.autoOmforsok?.jitterMs ?? 0)}"></div>
        <div class="muted">Clicks all visible "Försök igen" buttons.</div>
      </div>
      <div class="section">
        <h3>Safety / Tools</h3>
        <div class="row"><div class="label">Input Typing Guard</div><input type="checkbox" id="mTypingGuard" ${m.typingGuard?.enabled ? "checked" : ""}></div>
        <div class="btn-row" style="margin-top:8px;"><button class="btn" id="rescanFramesBtn">Re-scan frames/listeners</button></div>
        <div class="muted" style="margin-top:8px;">Typing Guard pauses auto-clicks and remaps while typing in inputs/textareas/contenteditable.</div>
      </div>
    `;
    el.querySelector("#mNastaEn").addEventListener("change", (e)=>{ state.modules.autoNasta.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mNastaPaused").addEventListener("change", (e)=>{ state.modules.autoNasta.paused = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mNastaDelay").addEventListener("input", (e)=>{ state.modules.autoNasta.delayMs = clampNum(e.target.value,0,10000,250); persist(); act("modulesChanged"); });
    el.querySelector("#mNastaJitter").addEventListener("input", (e)=>{ state.modules.autoNasta.jitterMs = clampNum(e.target.value,0,5000,0); persist(); act("modulesChanged"); });
    el.querySelector("#mDoneEn").addEventListener("change", (e)=>{ state.modules.autoDone.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mDonePaused").addEventListener("change", (e)=>{ state.modules.autoDone.paused = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mDoneDelay").addEventListener("input", (e)=>{ state.modules.autoDone.delayMs = clampNum(e.target.value,0,10000,250); persist(); act("modulesChanged"); });
    el.querySelector("#mDoneJitter").addEventListener("input", (e)=>{ state.modules.autoDone.jitterMs = clampNum(e.target.value,0,5000,0); persist(); act("modulesChanged"); });
    if (!state.modules.autoOmforsok) state.modules.autoOmforsok = { enabled:false, delayMs:250, jitterMs:0, paused:false };
    el.querySelector("#mOmfEn").addEventListener("change", (e)=>{ state.modules.autoOmforsok.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mOmfPaused").addEventListener("change", (e)=>{ state.modules.autoOmforsok.paused = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mOmfDelay").addEventListener("input", (e)=>{ state.modules.autoOmforsok.delayMs = clampNum(e.target.value,0,10000,250); persist(); act("modulesChanged"); });
    el.querySelector("#mOmfJitter").addEventListener("input", (e)=>{ state.modules.autoOmforsok.jitterMs = clampNum(e.target.value,0,5000,0); persist(); act("modulesChanged"); });
    if (!state.modules.clipBuffer) state.modules.clipBuffer = { enabled:false, seconds:30 };
    if (!state.modules.companion) state.modules.companion = { enabled:true, baseUrl:"https://pingpingpp.duckdns.org", rpcEnabled:true };
    el.querySelector("#mClipEn").addEventListener("change", (e)=>{ state.modules.clipBuffer.enabled = !!e.target.checked; persist(); act("modulesChanged"); act("clipBufferToggle"); });
    el.querySelector("#mClipSec").addEventListener("input", (e)=>{ state.modules.clipBuffer.seconds = clampNum(e.target.value,5,120,30); persist(); act("modulesChanged"); });
    el.querySelector("#mClipFps").addEventListener("input", (e)=>{ state.modules.clipBuffer.fps = clampNum(e.target.value,5,30,12); persist(); act("modulesChanged"); });
    el.querySelector("#mClipServer").addEventListener("change", (e)=>{ state.modules.clipBuffer.saveToServer = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mCompEn").addEventListener("change", (e)=>{ state.modules.companion.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mRpcEn").addEventListener("change", (e)=>{ state.modules.companion.rpcEnabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#mCompUrl").addEventListener("input", (e)=>{ state.modules.companion.baseUrl = String(e.target.value||"").trim() || "https://pingpingpp.duckdns.org"; persist(); act("modulesChanged"); });
    if (typeof state.modules.companion.discordToken !== "string") state.modules.companion.discordToken = "";
    const tokenInput = el.querySelector("#mCompToken");
    // Save on change/blur (not every keystroke) so a half-typed token is never sent.
    tokenInput.addEventListener("change", (e)=>{ state.modules.companion.discordToken = String(e.target.value||"").trim(); e.target.value = state.modules.companion.discordToken; persist(); act("modulesChanged"); setStatus(state.modules.companion.discordToken ? "Discord token saved." : "Discord token cleared."); });
    tokenInput.addEventListener("keydown", (e)=>{ if (e.key === "Enter") { e.preventDefault(); tokenInput.blur(); } });
    el.querySelector("#compClearTokenBtn").addEventListener("click", ()=>{ state.modules.companion.discordToken = ""; persist(); renderAll(); act("modulesChanged"); setStatus("Discord token cleared."); });
    el.querySelector("#clipStartBtn").addEventListener("click", ()=> act("clipStart"));
    el.querySelector("#clipStopBtn").addEventListener("click", ()=> act("clipStop"));
    el.querySelector("#clipSaveBtn").addEventListener("click", ()=> act("clipSave"));
    if (!state.modules.speedrun) state.modules.speedrun = { enabled:true, pbMs:null, lastMs:null };
    el.querySelector("#mSrEn").addEventListener("change", (e)=>{ state.modules.speedrun.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#srResetTimer").addEventListener("click", ()=> act("speedrunResetTimer"));
    el.querySelector("#srResetPb").addEventListener("click", ()=> { state.modules.speedrun.pbMs = null; state.modules.speedrun.lastMs = null; persist(); renderAll(); act("modulesChanged"); setStatus("Speedrun PB reset."); });
    el.querySelector("#mTypingGuard").addEventListener("change", (e)=>{ state.modules.typingGuard.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#rescanFramesBtn").addEventListener("click", ()=> act("rescanFrames"));
  }

  function renderKeybinds() {
    const el = q("#tab-keybinds");
    const rules = Array.isArray(state.keybindRules) ? state.keybindRules : [];
    el.innerHTML = `
      <div class="section">
        <h3>Core Keys</h3>
        <div class="row"><div class="label">Hide Menu</div>${comboBtn("hideKey")}</div>
        <div class="row"><div class="label">Show Menu</div>${comboBtn("showKey")}</div>
        <div class="row"><div class="label">Emergency Reset</div>${comboBtn("emergencyResetKey")}</div>
        <div class="row"><div class="label">HUD Toggle</div>${comboBtn("hudToggleKey")}</div>
        <div class="row"><div class="label">Speedrun Toggle</div>${comboBtn("speedrunKey")}</div>
        <div class="row"><div class="label">Speedrun Reset</div>${comboBtn("speedrunResetKey")}</div>
        <div class="row"><div class="label">Save Clip (30s)</div>${comboBtn("clipSaveKey")}</div>
        <div class="muted">Show/Hide/Emergency Reset are checked first (global capture). <span class="kbd">Ctrl+Shift+P</span> always shows.</div>
      </div>
      <div class="section">
        <h3>Key Remap Rules</h3>
        <div class="rules" id="rulesList"></div>
        <div class="btn-row" style="margin-top:8px;">
          <button class="btn primary" id="addRuleBtn">+ Add rule</button>
        </div>
        <div class="muted" style="margin-top:8px;">Key-to-key only. Typing fields ignored. Synthetic events blocked (no loops).</div>
      </div>
    `;
    el.querySelectorAll("[data-cap='hideKey'],[data-cap='showKey'],[data-cap='emergencyResetKey'],[data-cap='hudToggleKey'],[data-cap='speedrunKey'],[data-cap='speedrunResetKey'],[data-cap='clipSaveKey']").forEach((btn) => {
      btn.addEventListener("click", () => { capturing = { type: btn.dataset.cap }; renderKeybinds(); setStatus("Recording keybind..."); });
    });
    const rulesList = el.querySelector("#rulesList");
    rulesList.innerHTML = "";
    for (const ruleRaw of rules) {
      const rule = normalizeRule(ruleRaw);
      const row = document.createElement("div");
      row.className = "rule";
      row.innerHTML = `
        <div class="rule-top">
          <label class="muted" style="display:flex;align-items:center;gap:6px;"><input type="checkbox" data-act="toggleRule" data-id="${rule.id}" ${rule.enabled ? "checked":""}> Enabled</label>
          <button class="btn danger small" data-act="delRule" data-id="${rule.id}">Delete</button>
        </div>
        <div class="rule-grid">
          <div>${comboBtn("ruleFrom", rule.id)}</div>
          <div class="arrow">→</div>
          <div>${comboBtn("ruleTo", rule.id)}</div>
        </div>`;
      row.querySelector("[data-act='toggleRule']").addEventListener("change", (e) => { const r = state.keybindRules.find(x=>x.id===rule.id); if (r) { r.enabled = !!e.target.checked; persist(); act("modulesChanged"); } });
      row.querySelector("[data-act='delRule']").addEventListener("click", () => { state.keybindRules = state.keybindRules.filter(x=>x.id!==rule.id); persist(); renderKeybinds(); act("modulesChanged"); });
      row.querySelectorAll("[data-cap='ruleFrom'],[data-cap='ruleTo']").forEach((btn) => { btn.addEventListener("click", () => { capturing = { type: btn.dataset.cap, ruleId: rule.id }; renderKeybinds(); setStatus("Recording keybind..."); }); });
      rulesList.appendChild(row);
    }
    el.querySelector("#addRuleBtn").addEventListener("click", () => {
      state.keybindRules.push(normalizeRule({ id:createRuleId(), enabled:true, from:{key:"Enter",code:"Enter"}, to:{key:"ArrowDown",code:"ArrowDown"} }));
      persist(); renderKeybinds(); act("modulesChanged");
    });
  }

  function renderHud() {
    const hud = state.modules?.hud || {};
    const el = q("#tab-hud");
    el.innerHTML = `
      <div class="section">
        <h3>Main HUD</h3>
        <div class="row"><div class="label">HUD enabled</div><input type="checkbox" id="hEn" ${hud.enabled ? "checked":""}></div>
        <div class="row"><div class="label">HUD visible</div><input type="checkbox" id="hVis" ${hud.visible ? "checked":""}></div>
        <div class="row"><div class="label">Link to Main Hide Keybind</div><input type="checkbox" id="hLink" ${hud.linkToMainHide ? "checked":""}></div>
        <div class="row"><div class="label">Health (inside HUD)</div><div class="kbd" id="hVal">${Number(hud.health ?? 3)}</div></div>
        <div class="btn-row">
          <button class="btn" id="hToggle">Toggle HUD</button>
          <button class="btn" id="hReset">Reset Health to 3</button>
        </div>
        <div class="muted">Health starts at 3 (2 wrong attempts allowed). Wrong answer: -1. Reveal/forced answer or new question/task: resets to 3. HUD stays visible when menu is hidden unless linked.</div>
      </div>
    `;
    el.querySelector("#hEn").addEventListener("change", (e)=>{ state.modules.hud.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#hVis").addEventListener("change", (e)=>{ state.modules.hud.visible = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#hLink").addEventListener("change", (e)=>{ state.modules.hud.linkToMainHide = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#hToggle").addEventListener("click", ()=> act("toggleHud"));
    el.querySelector("#hReset").addEventListener("click", ()=> act("resetHealth"));
  }

  function renderTheme() {
    const t = state.modules?.discordTheme || {};
    const preset = t.preset || "discord-charcoal";
    const uiStyle = state.ui?.style || "liquid";
    const profiles = state.profiles || { active: "Default", items: { Default: null } };
    const names = Object.keys(profiles.items || { Default: null });
    if (!names.includes("Default")) names.unshift("Default");
    const active = profiles.active || "Default";
    const el = q("#tab-theme");
    el.innerHTML = `
      <div class="section">
        <h3>Client UI Style</h3>
        <div class="row"><div class="label">Glass style</div>
          <select id="uiStyleSel">
            <option value="liquid" ${uiStyle==="liquid"?"selected":""}>Liquid Glass (default, clear/glossy)</option>
            <option value="frosted" ${uiStyle==="frosted"?"selected":""}>Frosted Glass (higher blur/tint)</option>
          </select>
        </div>
        <div class="muted">Default is clear Liquid Glass (low fill + blur/saturate + specular rim). Frosted is the explicit higher-blur / higher-tint option.</div>
      </div>
      <div class="section">
        <h3>Bingel CSS Theme Presets</h3>
        <div class="row"><div class="label">Enabled</div><input type="checkbox" id="tEn" ${t.enabled ? "checked":""}></div>
        <div class="row"><div class="label">Preset</div>
          <select id="tPreset">
            <option value="discord-charcoal" ${preset==="discord-charcoal"?"selected":""}>Discord Charcoal</option>
            <option value="midnight-slate" ${preset==="midnight-slate"?"selected":""}>Midnight Slate</option>
            <option value="deep-obsidian" ${preset==="deep-obsidian"?"selected":""}>Deep Obsidian</option>
          </select>
        </div>
        <div class="row col"><div class="label">Custom CSS (optional override)</div><textarea id="tCss" placeholder="/* Paste extra CSS here */">${escapeHtml(t.customCss || "")}</textarea></div>
        <div class="btn-row"><button class="btn primary" id="applyTheme">Apply Theme</button></div>
        <div class="muted">Applies <span class="kbd">#pingping-theme-css</span> to document + same-origin iframes. Removes immediately when disabled/off. Media (img/svg/canvas/video) excluded.</div>
      </div>
      <div class="section">
        <h3>Config Presets / Export / Import</h3>
        <div class="row"><div class="label">Active profile</div><select id="profileSelect">${names.map(n=>`<option value="${escapeHtml(n)}" ${n===active?"selected":""}>${escapeHtml(n)}</option>`).join("")}</select></div>
        <div class="row"><div class="label">New profile name</div><input type="text" id="profileName" placeholder="My profile" /></div>
        <div class="btn-row">
          <button class="btn primary" id="saveProfileBtn">Save/Update</button>
          <button class="btn" id="loadProfileBtn">Load</button>
          <button class="btn danger" id="deleteProfileBtn">Delete</button>
        </div>
        <div class="btn-row" style="margin-top:8px;">
          <button class="btn" id="exportBtn">Export JSON</button>
          <button class="btn" id="importBtn">Import JSON</button>
          <button class="btn danger" id="resetBtn">Reset Defaults</button>
        </div>
        <div class="row col" style="margin-top:8px;"><div class="label">Config JSON</div><textarea id="configJson" placeholder="Exported config appears here. Paste JSON here to import.">${escapeHtml(configText || "")}</textarea></div>
      </div>
    `;
    el.querySelector("#uiStyleSel").addEventListener("change", (e)=>{ state.ui.style = e.target.value === "frosted" ? "frosted" : "liquid"; applyUiStyle(); persist(); setStatus("UI style: " + state.ui.style); });
    el.querySelector("#tEn").addEventListener("change", (e)=>{ state.modules.discordTheme.enabled = !!e.target.checked; persist(); act("modulesChanged"); });
    el.querySelector("#tPreset").addEventListener("change", (e)=>{ state.modules.discordTheme.preset = e.target.value; persist(); act("modulesChanged"); });
    el.querySelector("#applyTheme").addEventListener("click", ()=>{ state.modules.discordTheme.customCss = el.querySelector("#tCss").value || ""; state.modules.discordTheme.preset = el.querySelector("#tPreset").value; state.modules.discordTheme.enabled = !!el.querySelector("#tEn").checked; persist(); act("modulesChanged"); setStatus("Theme applied."); });
    el.querySelector("#saveProfileBtn").addEventListener("click", ()=> act("saveProfile", { name: el.querySelector("#profileName").value || el.querySelector("#profileSelect").value }));
    el.querySelector("#loadProfileBtn").addEventListener("click", ()=> act("loadProfile", { name: el.querySelector("#profileSelect").value }));
    el.querySelector("#deleteProfileBtn").addEventListener("click", ()=> act("deleteProfile", { name: el.querySelector("#profileSelect").value }));
    el.querySelector("#exportBtn").addEventListener("click", ()=> act("exportConfig"));
    el.querySelector("#importBtn").addEventListener("click", ()=> act("importConfig", { text: el.querySelector("#configJson").value || "" }));
    el.querySelector("#resetBtn").addEventListener("click", ()=> act("resetDefaults"));
  }

  function renderAll() {
    applyUiStyle();
    qa(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.ui.tab));
    q("#tab-modules").style.display = state.ui.tab === "modules" ? "" : "none";
    q("#tab-keybinds").style.display = state.ui.tab === "keybinds" ? "" : "none";
    q("#tab-hud").style.display = state.ui.tab === "hud" ? "" : "none";
    q("#tab-theme").style.display = state.ui.tab === "theme" ? "" : "none";
    renderModules(); renderKeybinds(); renderHud(); renderTheme();
  }

  function handleCaptureKeydown(e) {
    if (!capturing) return false;
    const key = e.key || "";
    const isModifier = key === "Shift" || key === "Control" || key === "Alt" || key === "Meta";
    if (isModifier) { e.preventDefault(); e.stopPropagation(); return true; }
    e.preventDefault(); e.stopPropagation();
    if (e.key === "Escape") { capturing = null; renderAll(); setStatus("Capture cancelled."); return true; }
    const combo = comboFromEvent(e, { includeModifiers: true });
    if (capturing.type === "hideKey") state.hideKey = combo;
    else if (capturing.type === "showKey") state.showKey = combo;
    else if (capturing.type === "emergencyResetKey") state.emergencyResetKey = combo;
    else if (capturing.type === "hudToggleKey") state.hudToggleKey = combo;
    else if (capturing.type === "speedrunKey") state.speedrunKey = combo;
    else if (capturing.type === "speedrunResetKey") state.speedrunResetKey = combo;
    else if (capturing.type === "clipSaveKey") state.clipSaveKey = combo;
    else if (capturing.type === "ruleFrom" || capturing.type === "ruleTo") {
      const rule = state.keybindRules.find(r => r && r.id === capturing.ruleId);
      if (rule) { if (capturing.type === "ruleFrom") rule.from = combo; else rule.to = { key: combo.key, code: combo.code, ctrl: combo.ctrl, shift: combo.shift, alt: combo.alt, meta: combo.meta }; }
    }
    capturing = null; persist(); renderAll(); act("keybindsChanged"); setStatus("Keybind saved: " + comboToString(combo)); return true;
  }

  root.addEventListener("keydown", (e) => { if (handleCaptureKeydown(e)) return; e.stopPropagation(); });
  root.addEventListener("keyup", (e) => { e.stopPropagation(); });
  root.addEventListener("keypress", (e) => { e.stopPropagation(); });
  qa(".tab").forEach((btn) => btn.addEventListener("click", () => setTab(btn.dataset.tab)));
  q("#ppcHideBtn").addEventListener("click", () => act("hideRequested"));

  // Drag
  let dragging = false; let dragOffset = { x: 0, y: 0 };
  const header = q("#ppcHeader");
  header.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const target = e.target; if (target && target.closest && target.closest("button")) return;
    dragging = true; const rect = root.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left; dragOffset.y = e.clientY - rect.top; e.preventDefault();
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const x = Math.max(0, Math.min(window.innerWidth - 80, e.clientX - dragOffset.x));
    const y = Math.max(0, Math.min(window.innerHeight - 60, e.clientY - dragOffset.y));
    root.style.left = x + "px"; root.style.top = y + "px"; state.ui.x = x; state.ui.y = y;
  }, true);
  window.addEventListener("mouseup", () => { if (!dragging) return; dragging = false; persist(); }, true);

  function mount() { (document.documentElement || document.body).appendChild(host); renderAll(); }
  function destroy() { host.remove(); }
  function setVisible(v) { state.ui.visible = !!v; root.classList.toggle("hidden", !v); persist(); }
  function getVisible() { return !!state.ui.visible; }
  function getState() { return structuredClone(state); }
  function updateState(patch) { state = { ...state, ...patch }; renderAll(); persist(); }
  function replaceState(next) { state = structuredClone(next); if (!state.ui) state.ui={}; if(!state.ui.style) state.ui.style='liquid'; renderAll(); }
  function isCapturing() { return !!capturing; }
  function cancelCapture() { if (!capturing) return false; capturing = null; renderAll(); return true; }
  function blurPanelFocus() { try { const ae = shadow.activeElement || root.querySelector(":focus"); if (ae && typeof ae.blur === "function") ae.blur(); } catch {} }
  function containsEventTarget(target) { try { const path = target?.composedPath?.(); return !!(path && path.includes(root)); } catch { return false; } }
  function captureKeyEvent(e) { return handleCaptureKeydown(e); }
  function showConfigText(txt) { configText = String(txt || ""); const ta = q("#configJson"); if (ta) ta.value = configText; }

  return { host, shadow, mount, destroy, setVisible, getVisible, setStatus, getState, updateState, replaceState, isCapturing, cancelCapture, blurPanelFocus, containsEventTarget, renderAll, captureKeyEvent, showConfigText };
}


// ---- modules/auto-nasta.js ----
/**
 * modules/auto-nasta.js
 * Watches for a visible "Nästa" button and clicks it automatically.
 */

NO_TRANSITION = "transition:none !important;";

function normText(s) {
  return String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function isVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  const style = window.getComputedStyle(el);
  if (!style) return false;
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  // on-screen-ish
  if (r.bottom < -50 || r.right < -50 || r.top > (window.innerHeight + 50) || r.left > (window.innerWidth + 50)) return false;
  return true;
}

function isDisabled(el) {
  if (!(el instanceof Element)) return true;
  if (el.hasAttribute("disabled")) return true;
  const aria = (el.getAttribute("aria-disabled") || "").toLowerCase();
  if (aria === "true") return true;
  // common class patterns
  const cls = (el.className && String(el.className)) || "";
  if (/\bdisabled\b/i.test(cls)) return true;
  return false;
}

function textMatchesNasta(text) {
  const t = normText(text);
  if (!t) return false;
  // Accept common variants (Nästa, Nasta, Next-like in Swedish UI)
  if (t === "nästa" || t === "nasta") return true;
  if (t.startsWith("nästa ") || t.startsWith("nasta ")) return true;
  if (t.includes("nästa") || t.includes("nasta")) {
    // avoid false positives in long paragraphs
    return t.length <= 20;
  }
  return false;
}

function findNastaButton(rootDoc = document) {
  const candidates = [];
  const selector = [
    "button",
    "[role='button']",
    "a[role='button']",
    "input[type='button']",
    "input[type='submit']"
  ].join(",");

  const nodes = rootDoc.querySelectorAll(selector);
  for (const el of nodes) {
    let text = "";
    if (el instanceof HTMLInputElement) {
      text = el.value || el.getAttribute("aria-label") || "";
    } else {
      text = el.textContent || el.getAttribute("aria-label") || "";
    }
    if (!textMatchesNasta(text)) continue;
    if (!isVisible(el)) continue;
    if (isDisabled(el)) continue;
    candidates.push(el);
  }

  if (candidates.length === 0) return null;

  // Prefer bottom-most visible candidate (common placement for next controls)
  candidates.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    if (rb.bottom !== ra.bottom) return rb.bottom - ra.bottom;
    return rb.right - ra.right;
  });
  return candidates[0];
}

function clickElement(el) {
  try {
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, button: 0 }));
    if (typeof el.click === "function") el.click();
    return true;
  } catch {
    return false;
  }
}

function createAutoNastaModule({ getSettings, onClick, isTypingBlocked }) {
  let observer = null;
  let clickTimer = null;
  let pollTimer = null;
  let lastClickedSig = "";
  let lastClickedAt = 0;
  let running = false;

  function isEnabled() {
    const s = getSettings?.();
    return !!(s && s.enabled && !s.paused);
  }

  function getDelay() {
    const s = getSettings?.();
    const base = Number(s?.delayMs ?? 250);
    const jitter = Math.max(0, Number(s?.jitterMs ?? 0));
    const extra = jitter > 0 ? Math.floor(Math.random() * (jitter + 1)) : 0;
    if (!Number.isFinite(base) || base < 0) return extra;
    return Math.min(10000, base + extra);
  }

  function signatureFor(el) {
    const r = el.getBoundingClientRect();
    return [
      normText(el instanceof HTMLInputElement ? el.value : el.textContent),
      Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height),
      location.pathname
    ].join("|");
  }

  function attempt() {
    if (!running || !isEnabled()) return;
    if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
    const btn = findNastaButton(document);
    if (!btn) {
      // Button disappeared; allow next appearance to be clicked even if signature matches.
      lastClickedSig = "";
      return;
    }
    const sig = signatureFor(btn);
    const now = Date.now();
    // Prevent rapid re-clicking the same visible button instance/position
    if (sig === lastClickedSig && (now - lastClickedAt) < 400) return;

    const delay = getDelay();
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      // Re-check before clicking
      if (!running || !isEnabled()) return;
      if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
      const btn2 = findNastaButton(document);
      if (!btn2) { lastClickedSig = ""; return; }
      const sig2 = signatureFor(btn2);
      const now2 = Date.now();
      if (sig2 === lastClickedSig && (now2 - lastClickedAt) < 400) return;
      if (!isVisible(btn2) || isDisabled(btn2)) return;
      const ok = clickElement(btn2);
      if (ok) {
        lastClickedSig = sig2;
        lastClickedAt = now2;
        try { onClick?.({ module: "auto-nasta", text: normText(btn2.innerText || btn2.textContent || "") }); } catch {}
      }
    }, delay);
  }

  function start() {
    if (running) return;
    running = true;
    try {
      observer = new MutationObserver(() => { attempt(); });
      observer.observe(document.documentElement || document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true
      });
    } catch {
      observer = null;
    }
    // periodic fallback in case mutation observer misses something
    pollTimer = setInterval(attempt, 800);
    attempt();
  }

  function stop() {
    running = false;
    try { observer?.disconnect(); } catch {}
    observer = null;
    try { clearTimeout(clickTimer); } catch {}
    try { clearInterval(pollTimer); } catch {}
    clickTimer = null;
    pollTimer = null;
  }

  return { start, stop, attempt, isRunning: () => running };
}


// ---- modules/auto-done.js ----
﻿/**
 * modules/auto-done.js
 * Watches for a visible "Färdig" (or equivalent) button and clicks it automatically.
 */

function normText(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); }
function isVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  const style = window.getComputedStyle(el);
  if (!style) return false;
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < -50 || r.right < -50 || r.top > (window.innerHeight + 50) || r.left > (window.innerWidth + 50)) return false;
  return true;
}
function isDisabled(el) {
  if (!(el instanceof Element)) return true;
  if (el.hasAttribute("disabled")) return true;
  const aria = (el.getAttribute("aria-disabled") || "").toLowerCase();
  if (aria === "true") return true;
  const cls = (el.className && String(el.className)) || "";
  if (/\bdisabled\b/i.test(cls)) return true;
  return false;
}
function textMatchesDone(text) {
  const t = normText(text);
  if (!t) return false;
  const exact = ["färdig", "fardig", "klar", "done", "slutför", "slutfor"];
  if (exact.includes(t)) return true;
  // short contains matches
  if ((t.includes("färdig") || t.includes("fardig") || t === "klar" || t.includes("slutför") || t.includes("slutfor")) && t.length <= 24) return true;
  return false;
}
function findDoneButton(rootDoc = document) {
  const candidates = [];
  const selector = ["button","[role='button']","a[role='button']","input[type='button']","input[type='submit']"].join(",");
  const nodes = rootDoc.querySelectorAll(selector);
  for (const el of nodes) {
    let text = "";
    if (el instanceof HTMLInputElement) text = el.value || el.getAttribute("aria-label") || "";
    else text = el.textContent || el.getAttribute("aria-label") || "";
    if (!textMatchesDone(text)) continue;
    if (!isVisible(el) || isDisabled(el)) continue;
    candidates.push(el);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a,b)=>{ const ra=a.getBoundingClientRect(), rb=b.getBoundingClientRect(); if (rb.bottom!==ra.bottom) return rb.bottom-ra.bottom; return rb.right-ra.right; });
  return candidates[0];
}
function clickElement(el) {
  try {
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, button: 0 }));
    if (typeof el.click === "function") el.click();
    return true;
  } catch { return false; }
}

function createAutoDoneModule({ getSettings, onClick, isTypingBlocked }) {
  let observer = null;
  let clickTimer = null;
  let pollTimer = null;
  let lastClickedSig = "";
  let lastClickedAt = 0;
  let running = false;

  function isEnabled() { const s = getSettings?.(); return !!(s && s.enabled && !s.paused); }
  function getDelay() {
    const s = getSettings?.();
    const base = Number(s?.delayMs ?? 250);
    const jitter = Math.max(0, Number(s?.jitterMs ?? 0));
    const extra = jitter > 0 ? Math.floor(Math.random() * (jitter + 1)) : 0;
    if (!Number.isFinite(base) || base < 0) return extra;
    return Math.min(10000, base + extra);
  }
  function signatureFor(el) {
    const r = el.getBoundingClientRect();
    return [normText(el instanceof HTMLInputElement ? el.value : el.textContent), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), location.pathname].join("|");
  }

  function attempt() {
    if (!running || !isEnabled()) return;
    if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
    const btn = findDoneButton(document);
    if (!btn) { lastClickedSig = ""; return; }
    const sig = signatureFor(btn);
    const now = Date.now();
    if (sig === lastClickedSig && (now - lastClickedAt) < 400) return;
    const delay = getDelay();
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (!running || !isEnabled()) return;
      if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
      const btn2 = findDoneButton(document);
      if (!btn2) { lastClickedSig = ""; return; }
      const sig2 = signatureFor(btn2);
      const now2 = Date.now();
      if (sig2 === lastClickedSig && (now2 - lastClickedAt) < 400) return;
      if (!isVisible(btn2) || isDisabled(btn2)) return;
      const ok = clickElement(btn2);
      if (ok) {
        lastClickedSig = sig2;
        lastClickedAt = now2;
        try { onClick?.({ module: "auto-done", text: normText(btn2.innerText || btn2.textContent || "") }); } catch {}
      }
    }, delay);
  }

  function start() {
    if (running) return;
    running = true;
    try {
      observer = new MutationObserver(() => { attempt(); });
      observer.observe(document.documentElement || document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    } catch { observer = null; }
    pollTimer = setInterval(attempt, 800);
    attempt();
  }
  function stop() {
    running = false;
    try { observer?.disconnect(); } catch {}
    observer = null;
    try { clearTimeout(clickTimer); } catch {}
    try { clearInterval(pollTimer); } catch {}
    clickTimer = null; pollTimer = null;
  }
  return { start, stop, attempt, isRunning: () => running };
}


// ---- modules/auto-omforsok.js ----
﻿/**
 * modules/auto-omforsok.js
 * Watches for visible "Försök igen" buttons and clicks them automatically.
 */
function normText(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); }
function isVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  const style = window.getComputedStyle(el);
  if (!style) return false;
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < -50 || r.right < -50 || r.top > (window.innerHeight + 50) || r.left > (window.innerWidth + 50)) return false;
  return true;
}
function isDisabled(el) {
  if (!(el instanceof Element)) return true;
  if (el.hasAttribute("disabled")) return true;
  const aria = (el.getAttribute("aria-disabled") || "").toLowerCase();
  if (aria === "true") return true;
  const cls = (el.className && String(el.className)) || "";
  if (/\bdisabled\b/i.test(cls)) return true;
  return false;
}
function textMatchesOmforsok(text) {
  const t = normText(text);
  if (!t) return false;
  if (t === "försök igen" || t === "forsok igen" || t === "försok igen" || t === "forsök igen!") return true;
  if ((t.includes("försök igen") || t.includes("forsok igen")) && t.length <= 40) return true;
  return false;
}
function findOmforsokButtons(rootDoc = document) {
  const out = [];
  const selector = ["button","[role='button']","a[role='button']","input[type='button']","input[type='submit']"].join(",");
  const nodes = rootDoc.querySelectorAll(selector);
  for (const el of nodes) {
    let text = "";
    if (el instanceof HTMLInputElement) text = el.value || el.getAttribute("aria-label") || "";
    else text = el.textContent || el.getAttribute("aria-label") || "";
    if (!textMatchesOmforsok(text)) continue;
    if (!isVisible(el) || isDisabled(el)) continue;
    out.push(el);
  }
  return out;
}
function clickElement(el) {
  try {
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, button: 0 }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, button: 0 }));
    if (typeof el.click === "function") el.click();
    return true;
  } catch { return false; }
}

function createAutoOmforsokModule({ getSettings, onClick, isTypingBlocked }) {
  let observer = null;
  let clickTimer = null;
  let pollTimer = null;
  let lastClicked = new Map(); // sig -> ts
  let running = false;

  function isEnabled() { const s = getSettings?.(); return !!(s && s.enabled && !s.paused); }
  function getDelay() {
    const s = getSettings?.();
    const base = Number(s?.delayMs ?? 250);
    const jitter = Math.max(0, Number(s?.jitterMs ?? 0));
    const extra = jitter > 0 ? Math.floor(Math.random() * (jitter + 1)) : 0;
    if (!Number.isFinite(base) || base < 0) return extra;
    return Math.min(10000, base + extra);
  }
  function signatureFor(el) {
    const r = el.getBoundingClientRect();
    return [normText(el instanceof HTMLInputElement ? el.value : el.textContent), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), location.pathname].join("|");
  }

  function attempt() {
    if (!running || !isEnabled()) return;
    if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
    const btns = findOmforsokButtons(document);
    if (!btns.length) return;
    const delay = getDelay();
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (!running || !isEnabled()) return;
      if (typeof isTypingBlocked === "function" && isTypingBlocked()) return;
      const btns2 = findOmforsokButtons(document);
      const now = Date.now();
      for (const btn of btns2) {
        const sig = signatureFor(btn);
        const last = lastClicked.get(sig) || 0;
        if ((now - last) < 800) continue;
        if (!isVisible(btn) || isDisabled(btn)) continue;
        const ok = clickElement(btn);
        if (ok) {
          lastClicked.set(sig, now);
          try { onClick?.({ module: "auto-omforsok", text: normText(btn.innerText || btn.textContent || "") }); } catch {}
        }
      }
      // prune old entries
      for (const [k,v] of lastClicked.entries()) { if ((now - v) > 5000) lastClicked.delete(k); }
    }, delay);
  }

  function start() {
    if (running) return;
    running = true;
    try {
      observer = new MutationObserver(() => { attempt(); });
      observer.observe(document.documentElement || document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    } catch { observer = null; }
    pollTimer = setInterval(attempt, 800);
    attempt();
  }
  function stop() {
    running = false;
    try { observer?.disconnect(); } catch {}
    observer = null;
    try { clearTimeout(clickTimer); } catch {}
    try { clearInterval(pollTimer); } catch {}
    clickTimer = null; pollTimer = null;
  }
  return { start, stop, attempt, isRunning: () => running };
}


// ---- modules/hud.js ----
/**
 * modules/hud.js
 * Small HUD panel (Shadow DOM). Shows session timer, completed count, active modules, and Health.
 */
NO_TRANSITION = "transition:none !important; animation:none !important;";

function pad2(n) { return String(n).padStart(2, "0"); }
function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h > 0 ? (h + ":" + pad2(m) + ":" + pad2(sec)) : (m + ":" + pad2(sec)));
}
function clamp(n,min,max,fallback){ const v=Number(n); if(!Number.isFinite(v)) return fallback; return Math.max(min, Math.min(max, v)); }

function createHudModule({ getSnapshot, getPosition, setPosition }) {
  const host = document.createElement("div");
  host.style.cssText = `all:initial !important; position:fixed !important; top:0 !important; left:0 !important; width:0 !important; height:0 !important; z-index:2147483646 !important; ${NO_TRANSITION}`;
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host, * { box-sizing: border-box; ${NO_TRANSITION} }
    .hud {
      position: fixed;
      top: 16px; left: 16px;
      min-width: 230px;
      color: #edf0f4;
      border-radius: 16px;
      padding: 10px 12px;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Arial, sans-serif;
      font-size: 11px;
      line-height: 1.35;
      ${NO_TRANSITION}
      user-select: none;
      cursor: grab;
      overflow: hidden;
    }
    .hud.style-frosted {
      background: rgba(35, 40, 48, 0.62);
      border: 1px solid rgba(255,255,255,0.22);
      box-shadow: 0 10px 24px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.30);
      backdrop-filter: blur(12px) saturate(115%);
      -webkit-backdrop-filter: blur(12px) saturate(115%);
    }
    .hud.style-liquid {
      background:
        radial-gradient(140% 100% at -10% -20%, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0.10) 28%, rgba(255,255,255,0.00) 55%),
        linear-gradient(180deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.06) 40%, rgba(120,170,255,0.05) 100%),
        rgba(22, 28, 38, 0.50);
      border: 1px solid rgba(255,255,255,0.30);
      box-shadow: 0 16px 36px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.72), inset 0 0 0 1px rgba(255,255,255,0.06);
      backdrop-filter: blur(22px) saturate(170%) contrast(105%);
      -webkit-backdrop-filter: blur(22px) saturate(170%) contrast(105%);
    }
    .hud.style-liquid::before {
      content:""; position:absolute; inset:0; pointer-events:none;
      background: linear-gradient(115deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 16%, rgba(255,255,255,0.00) 34%, rgba(255,255,255,0.00) 70%, rgba(255,255,255,0.08) 100%);
      mix-blend-mode: screen;
    }
    .hidden { display: none !important; }
    .row { display:flex; justify-content:space-between; gap:10px; margin:2px 0; position:relative; }
    .k { color:#c7d3e3; }
    .v { color:#f5f7fa; font-weight:600; text-align:right; }
    .mods { margin-top:6px; color:#d7deea; font-size:10px; line-height:1.3; white-space:normal; position:relative; }
    .title { font-weight:700; margin-bottom:4px; color:#fff; font-size:11px; position:relative; text-shadow: 0 1px 8px rgba(0,0,0,0.2); }
    .health-ok { color:#d7ffe2; }
    .health-warn { color:#ffd7a8; }
    .health-bad { color:#ffb3b3; }
    .flash-down { outline: 1px solid rgba(255,120,120,0.5); }
    .flash-reset { outline: 1px solid rgba(120,255,170,0.45); }
  `;

  const el = document.createElement("div");
  el.className = "hud hidden style-liquid";
  el.innerHTML = `
    <div class="title">PingPing HUD</div>
    <div class="row"><span class="k">Session</span><span class="v" id="ppcHudTime">0:00</span></div>
    <div class="row"><span class="k">Completed</span><span class="v" id="ppcHudCompleted">0</span></div>
    <div class="row"><span class="k">Health</span><span class="v health-ok" id="ppcHudHealth">3</span></div>
    <div class="row"><span class="k">Speedrun</span><span class="v" id="ppcHudSpeedrun">0:00.0</span></div>
    <div class="row"><span class="k">PB</span><span class="v" id="ppcHudPB">--</span></div>
    <div class="mods" id="ppcHudMods">No active modules</div>
  `;
  shadow.appendChild(style);
  shadow.appendChild(el);

  let visible = false;
  let timer = null;
  let dragging = false;
  let dragOff = {x:0,y:0};
  let flashTimer = null;

  function setPos(x,y) {
    const xx = clamp(x, 0, Math.max(0, window.innerWidth - 120), 16);
    const yy = clamp(y, 0, Math.max(0, window.innerHeight - 40), 70);
    el.style.left = xx + "px";
    el.style.top = yy + "px";
    try { setPosition?.({ x: xx, y: yy }); } catch {}
  }
  function applyPos() {
    const p = (typeof getPosition === "function" ? getPosition() : null) || {};
    el.style.left = clamp(p.x, 0, 100000, 16) + "px";
    el.style.top = clamp(p.y, 0, 100000, 70) + "px";
  }

  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    const r = el.getBoundingClientRect();
    dragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
    e.preventDefault();
    e.stopPropagation();
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    setPos(e.clientX - dragOff.x, e.clientY - dragOff.y);
  }, true);
  window.addEventListener("mouseup", () => { dragging = false; }, true);

  function fmtMs(ms){
    const total = Math.max(0, Math.floor(Number(ms)||0));
    const m = Math.floor(total/60000);
    const s = Math.floor((total%60000)/1000);
    const t = Math.floor((total%1000)/100);
    return m + ":" + String(s).padStart(2,"0") + "." + t;
  }
  function render() {
    const snap = getSnapshot ? getSnapshot() : {};
    const startedAt = snap.startedAt || Date.now();
    const now = Date.now();
    const completed = Number(snap.completedCount || 0);
    const mods = Array.isArray(snap.activeMods) ? snap.activeMods : [];
    const health = clamp(snap.health, 0, 3, 3);
    el.querySelector("#ppcHudTime").textContent = fmtElapsed(now - startedAt);
    el.querySelector("#ppcHudCompleted").textContent = String(completed);
    const h = el.querySelector("#ppcHudHealth");
    h.textContent = String(health);
    h.className = "v " + (health >= 3 ? "health-ok" : health >= 2 ? "health-warn" : "health-bad");
    const srMs = Number(snap.speedrunMs || 0);
    const pbMs = snap.speedrunPbMs;
    const srRunning = !!snap.speedrunRunning;
    const srEl = el.querySelector("#ppcHudSpeedrun");
    if (srEl) srEl.textContent = fmtMs(srMs) + (srRunning ? "" : "");
    const pbEl = el.querySelector("#ppcHudPB");
    if (pbEl) pbEl.textContent = (pbMs == null ? "--" : fmtMs(pbMs));
    el.querySelector("#ppcHudMods").textContent = mods.length ? ("Active: " + mods.join(", ")) : "No active modules";
  }

  function flash(kind) {
    el.classList.remove("flash-down","flash-reset");
    el.classList.add(kind === "down" ? "flash-down" : "flash-reset");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.classList.remove("flash-down","flash-reset"); }, 180);
  }

  function mount() { (document.documentElement || document.body).appendChild(host); applyPos(); }
  function start() {
    if (timer) return;
    timer = setInterval(() => { if (visible) render(); }, 200);
    render();
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function setStyle(mode) {
    const m = mode === "frosted" ? "frosted" : "liquid";
    el.classList.toggle("style-frosted", m === "frosted");
    el.classList.toggle("style-liquid", m === "liquid");
  }
  function destroy() { stop(); host.remove(); }
  function setVisible(v) {
    visible = !!v;
    el.classList.toggle("hidden", !visible);
    if (visible) render();
  }
  function isVisible() { return visible; }
  function update() { if (visible) render(); }

  return { host, mount, start, stop, destroy, render, update, setVisible, isVisible, flash, applyPos, setStyle };
}


// ---- modules/discord-theme.js ----
﻿/**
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

function createDiscordThemeModule({ getSettings, getCustomCss, listDocuments }) {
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


// ---- modules/companion.js ----
﻿/**
 * modules/companion.js
 * Optional PC-only localhost companion integration (RPC + clip save).
 * Never throws into caller; all network calls are best-effort.
 */

const DEFAULT_BASE = "https://pingpingpp.duckdns.org";

function withTimeout(ms, signal) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error("timeout")), ms);
  const onAbort = () => ctrl.abort(signal?.reason || new Error("aborted"));
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    done() {
      clearTimeout(t);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  };
}

async function safeFetch(url, opts = {}, timeoutMs = 2000) {
  const t = withTimeout(timeoutMs, opts.signal);
  try {
    const res = await fetch(url, { ...opts, signal: t.signal, cache: "no-store", mode: "cors" });
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    let body = null;
    if (ct.includes("application/json")) body = await res.json().catch(() => null);
    else body = await res.text().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, error: String(e?.name === "AbortError" ? "timeout" : (e?.message || e)) };
  } finally {
    t.done();
  }
}

function createCompanion({ getBaseUrl } = {}) {
  function base() {
    const v = String((getBaseUrl && getBaseUrl()) || DEFAULT_BASE).trim().replace(/\/+$/, "");
    return v || DEFAULT_BASE;
  }

  async function health() {
    return await safeFetch(base() + "/__pingping/health", { method: "GET" }, 1500);
  }

  async function rpcUpdate(payload) {
    return await safeFetch(base() + "/__pingping/rpc/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {})
    }, 2500);
  }

  async function rpcClear() {
    return await safeFetch(base() + "/__pingping/rpc/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }, 2500);
  }

  async function saveClip(blob, ext = "webm") {
    const b = base();
    const url = b + "/__pingping/clip/save?ext=" + encodeURIComponent(ext || "webm");
    return await safeFetch(url, {
      method: "POST",
      headers: { "Content-Type": blob?.type || "application/octet-stream" },
      body: blob
    }, 15000);
  }

  return { base, health, rpcUpdate, rpcClear, saveClip };
}


// ---- modules/clip-buffer.js ----
/**
 * modules/clip-buffer.js
 * Rolling screen/tab capture buffer (last N seconds) using getDisplayMedia + MediaRecorder.
 * Saves via companion server when available, else browser download fallback.
 */

function pickMimeType() {
  // Prefer lighter codecs first (vp9 can be too heavy on school laptops)
  const candidates = [
    "video/webm;codecs=vp8",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp9,opus",
    "video/mp4"
  ];
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
  for (const c of candidates) {
    try { if (MediaRecorder.isTypeSupported(c)) return c; } catch {}
  }
  return "";
}

function extFromMime(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.includes("mp4")) return "mp4";
  return "webm";
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  (document.body || document.documentElement).appendChild(a);
  a.click();
  setTimeout(() => { try { a.remove(); } catch {} try { URL.revokeObjectURL(url); } catch {} }, 1500);
}

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function createClipBuffer({ getSeconds, getFps, onStatus } = {}) {
  let stream = null;
  let recorder = null;
  let chunks = []; // {t:number, blob:Blob} current valid segment (includes header as first chunk)
  let segmentStartedAt = 0;
  let stopping = false;
  let lastError = "";
  let mimeType = "";
  let restartTimer = null;

  function statusText() { return lastError ? `Clip buffer error: ${lastError}` : ""; }
  function isActive() { return !!(stream && recorder && recorder.state !== "inactive"); }

  function getMaxSeconds() {
    const n = Number(getSeconds ? getSeconds() : 30);
    if (!Number.isFinite(n)) return 30;
    return Math.max(5, Math.min(120, Math.round(n)));
  }
  function getTargetFps() {
    const n = Number(getFps ? getFps() : 12);
    if (!Number.isFinite(n)) return 12;
    return Math.max(5, Math.min(30, Math.round(n)));
  }

  function prune() {
    // Do NOT drop middle chunks; dropping breaks WebM (missing header/timestamp continuity).
    // We limit size by restarting the recorder on a timer/window.
    const hardMax = getMaxSeconds() + 10;
    if (chunks.length > hardMax) {
      // If somehow too large, keep the whole segment anyway (prefer valid file over strict size).
    }
  }

  function clearChunks() { chunks = []; }

  async function start() {
    lastError = "";
    if (isActive()) return { ok: true, already: true };
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
      lastError = "getDisplayMedia not supported";
      onStatus?.(lastError);
      return { ok: false, error: lastError };
    }
    if (typeof MediaRecorder === "undefined") {
      lastError = "MediaRecorder not supported";
      onStatus?.(lastError);
      return { ok: false, error: lastError };
    }
    try {
      // Low-impact defaults for school laptops / weak hardware
      const fps = getTargetFps();
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: fps, max: fps },
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 }
        },
        audio: false
      });
    } catch (e) {
      lastError = String(e?.message || e);
      onStatus?.("Clip buffer not started: " + lastError);
      return { ok: false, error: lastError };
    }

    mimeType = pickMimeType();
    clearChunks();
    segmentStartedAt = Date.now();

    function makeRecorder() {
      const opts = {};
      if (mimeType) opts.mimeType = mimeType;
      // Low bitrate to reduce lag on weak hardware
      opts.videoBitsPerSecond = 900000; // ~0.9 Mbps
      opts.bitsPerSecond = 900000;
      try {
        return new MediaRecorder(stream, opts);
      } catch (e) {
        return new MediaRecorder(stream);
      }
    }

    function attachRecorder(rec) {
      rec.ondataavailable = (ev) => {
        try {
          const b = ev?.data;
          if (b && b.size > 0) {
            chunks.push({ t: Date.now(), blob: b });
          }
        } catch {}
      };
      rec.onerror = (ev) => {
        lastError = String(ev?.error?.message || ev?.error || "Recorder error");
        onStatus?.("Clip buffer error: " + lastError);
      };
      rec.onstop = () => {
        if (!stopping) {
          // stopped for segment rotation or unexpected stop
        }
      };
    }

    async function startNewSegment() {
      // Start a fresh recorder segment so the file has a valid header and stays near the last N seconds.
      try {
        if (recorder && recorder.state !== "inactive") {
          const old = recorder;
          await new Promise((resolve) => {
            try { old.addEventListener("stop", resolve, { once: true }); old.stop(); } catch { resolve(); }
          });
        }
      } catch {}
      if (!stream) return false;
      chunks = [];
      segmentStartedAt = Date.now();
      try {
        recorder = makeRecorder();
        attachRecorder(recorder);
        recorder.start(1000);
        return true;
      } catch (e) {
        lastError = String(e?.message || e);
        onStatus?.("Clip recorder restart failed: " + lastError);
        return false;
      }
    }

    // Stop buffer if user stops sharing
    try {
      const vTrack = stream.getVideoTracks?.()[0];
      if (vTrack) vTrack.addEventListener("ended", () => {
        lastError = "Screen share ended";
        try { clearInterval(restartTimer); } catch {}
        restartTimer = null;
        try { if (recorder && recorder.state !== "inactive") recorder.stop(); } catch {}
        try { stream?.getTracks?.().forEach(t => t.stop()); } catch {}
        recorder = null; stream = null;
        onStatus?.("Clip buffer stopped (screen share ended).");
      }, { once: true });
    } catch {}

    try {
      recorder = makeRecorder();
      attachRecorder(recorder);
      recorder.start(1000); // 1s chunks
      // Restart segment periodically so saved clip is valid and ~last N seconds
      try { clearInterval(restartTimer); } catch {}
      restartTimer = setInterval(() => {
        if (!stream || !recorder) return;
        // rotate segment to keep file valid and bounded
        startNewSegment().catch(() => {});
      }, getMaxSeconds() * 1000);
      try { restartTimer.unref?.(); } catch {}
      onStatus?.("Clip buffer active (last ~" + getMaxSeconds() + "s, low-impact).");
      return { ok: true, mimeType: recorder.mimeType || mimeType };
    } catch (e) {
      lastError = String(e?.message || e);
      try { stream.getTracks().forEach(t => t.stop()); } catch {}
      stream = null; recorder = null;
      onStatus?.("Clip recorder start failed: " + lastError);
      return { ok: false, error: lastError };
    }
  }

  async function stop() {
    stopping = true;
    try { clearInterval(restartTimer); } catch {}
    restartTimer = null;
    try {
      if (recorder && recorder.state !== "inactive") {
        await new Promise((resolve) => {
          try {
            recorder.addEventListener("stop", resolve, { once: true });
            recorder.stop();
          } catch { resolve(); }
        });
      }
    } catch {}
    try { stream?.getTracks?.().forEach(t => t.stop()); } catch {}
    recorder = null;
    stream = null;
    stopping = false;
    clearChunks();
    onStatus?.("Clip buffer off.");
    return { ok: true };
  }

  function getBufferedBlob() {
    if (!chunks.length) return null;
    const parts = chunks.map(c => c.blob).filter(Boolean);
    if (!parts.length) return null;
    const type = (parts[0] && parts[0].type) || recorder?.mimeType || mimeType || "video/webm";
    try {
      return { blob: new Blob(parts, { type }), mimeType: type, ext: extFromMime(type), seconds: getMaxSeconds(), chunks: parts.length };
    } catch {
      return null;
    }
  }

  async function save({ companion, saveToServer = false } = {}) {
    if (!isActive()) {
      // Allow saving if we somehow still have chunks? usually no.
      lastError = "Clip buffer is not active";
      return { ok: false, error: lastError };
    }
    const built = getBufferedBlob();
    if (!built || !built.blob || built.blob.size === 0) {
      lastError = "No clip data buffered yet";
      return { ok: false, error: lastError };
    }
    const fileName = `pingping-clip-${nowStamp()}.${built.ext}`;
    // Save to companion server folder only when explicitly enabled
    if (saveToServer && companion && typeof companion.saveClip === "function") {
      try {
        const r = await companion.saveClip(built.blob, built.ext);
        if (r && r.ok && r.body && r.body.ok) {
          onStatus?.("Clip saved to server folder: " + (r.body.fileName || fileName));
          return { ok: true, via: "companion", fileName: r.body.fileName || fileName, bytes: built.blob.size, path: r.body.path };
        }
      } catch {}
      // if server save fails, fall back to download
      onStatus?.("Server save failed, downloading instead...");
    }

    // Default: browser download
    try {
      downloadBlob(built.blob, fileName);
      onStatus?.("Clip downloaded: " + fileName);
      return { ok: true, via: "download", fileName, bytes: built.blob.size };
    } catch (e) {
      lastError = String(e?.message || e);
      return { ok: false, error: lastError };
    }
  }

  function getState() {
    return {
      active: isActive(),
      mimeType: recorder?.mimeType || mimeType || "",
      chunks: chunks.length,
      bufferedSecondsApprox: Math.min(getMaxSeconds(), chunks.length),
      lastError
    };
  }

  return { start, stop, save, getBufferedBlob, getState, isActive };
}


// ---- client.js ----










/**
 * PingPing Client (injected module)
 * - Stealth: UI in closed Shadow DOM, no Bingel DOM attributes, no window globals
 * - Zero CSS transitions
 */










(function main() {
  const HOST_ID = "ppc-host-root";
  // NOTE: If an old version is already injected, reload the page before pasting the new snippet.
  if (document.getElementById(HOST_ID)) return;

  let state = loadState();
  const startedAt = Date.now();
  let completedCount = 0;
  let speedrunRunning = false;
  let speedrunStartedAt = 0;
  let speedrunElapsedMs = 0;
  function getSpeedrunMs(){ return speedrunRunning ? (Date.now() - speedrunStartedAt) : speedrunElapsedMs; }
  function toggleSpeedrun(){
    if (!state.modules?.speedrun?.enabled) { ui.setStatus("Speedrun is disabled (enable in Modules)."); return; }
    if (!speedrunRunning) {
      speedrunRunning = true;
      speedrunStartedAt = Date.now() - (speedrunElapsedMs || 0);
      ui.setStatus("Speedrun started.");
    } else {
      speedrunElapsedMs = Math.max(0, Date.now() - speedrunStartedAt);
      speedrunRunning = false;
      state.modules.speedrun.lastMs = speedrunElapsedMs;
      const pb = state.modules.speedrun.pbMs;
      if (pb == null || speedrunElapsedMs < pb) {
        state.modules.speedrun.pbMs = speedrunElapsedMs;
        ui.setStatus("Speedrun stopped. New PB!");
      } else {
        ui.setStatus("Speedrun stopped.");
      }
      persist();
    }
    hud.update();
  }
  function resetSpeedrun(){
    speedrunRunning = false;
    speedrunStartedAt = 0;
    speedrunElapsedMs = 0;
    ui.setStatus("Speedrun reset.");
    hud.update();
  }

  // Root host for main panel (hidden by main hide key)
  const rootHost = document.createElement("div");
  rootHost.id = HOST_ID;
  rootHost.style.cssText = "all:initial !important; position:fixed !important; top:0 !important; left:0 !important; width:0 !important; height:0 !important; z-index:2147483647 !important; display:block !important; transition:none !important; animation:none !important;";
  const rootShadow = rootHost.attachShadow({ mode: "closed" });
  const mountPoint = document.createElement("div");
  mountPoint.style.cssText = "all:initial !important; transition:none !important; animation:none !important;";
  rootShadow.appendChild(mountPoint);
  (document.documentElement || document.body).appendChild(rootHost);

  function persist() { saveState(state); }
  function clampHealth(v) { v = Number(v); if (!Number.isFinite(v)) return 3; return Math.max(0, Math.min(3, Math.round(v))); }
  function getHealth() { return clampHealth(state.modules?.hud?.health ?? 3); }
  function setHealth(v, reason) {
    const next = clampHealth(v);
    const prev = getHealth();
    if (!state.modules.hud) state.modules.hud = {};
    state.modules.hud.health = next;
    persist();
    hud.update();
    if (next < prev) hud.flash("down");
    else if (next > prev) hud.flash("reset");
    return next;
  }
  function resetHealth(reason) { if (getHealth() !== 3) setHealth(3, reason); else hud.update(); }

  function getActiveMods() {
    const mods = [];
    if (state.modules?.autoNasta?.enabled) mods.push("Auto-Nästa" + (state.modules.autoNasta.paused ? " (paused)" : ""));
    if (state.modules?.autoDone?.enabled) mods.push("Auto-Done" + (state.modules.autoDone.paused ? " (paused)" : ""));
    if (state.modules?.autoOmforsok?.enabled) mods.push("Auto-Omförsök" + (state.modules.autoOmforsok.paused ? " (paused)" : ""));
    if (state.modules?.speedrun?.enabled) mods.push("Speedrun");
    if (state.modules?.typingGuard?.enabled) mods.push("TypingGuard");
    if (state.modules?.discordTheme?.enabled) mods.push("Theme:" + (state.modules.discordTheme.preset || "custom"));
    return mods;
  }


  // --- Optional companion server (Termux phone, HTTPS; default termux address) ---
  // Base URL resolution: an explicitly configured non-default URL in the UI
  // always wins. Otherwise (empty or either built-in default) use the origin
  // the bundle itself was loaded from — i.e. wherever snippet.js SERVER pointed
  // (Termux phone HTTPS when away, localhost when testing on the PC). This avoids
  // stale saved values in ppc_v7 storage silently breaking RPC/clips, and keeps
  // calls same-origin with the bundle so Chrome's mixed-content rules pass.
  function getCompanionBaseUrl() {
    const configured = String(state.modules?.companion?.baseUrl || "").trim();
    const isBuiltinDefault = (u) => u === "http://localhost:9975" || u === "https://83.252.185.164:9975" || u === "https://pingpingpp.duckdns.org";
    if (configured && !isBuiltinDefault(configured)) return configured;
    try {
      const scripts = Array.from(document.querySelectorAll('script[src*="/__pingping/pingping.bundle.js"]'));
      const src = scripts.length ? scripts[scripts.length - 1].src : "";
      if (src) return new URL(src).origin;
    } catch {}
    return configured || "https://pingpingpp.duckdns.org";
  }
  const companion = createCompanion({ getBaseUrl: getCompanionBaseUrl });
  let companionOnline = false;
  let lastRpcPushAt = 0;
  let lastRpcPayloadJson = "";
  let toastTimer = null;
  let toastEl = null;
  function ensureToast() {
    if (toastEl) return toastEl;
    const h = document.createElement("div");
    h.style.cssText = "all:initial !important; position:fixed !important; right:16px !important; bottom:16px !important; z-index:2147483647 !important; pointer-events:none !important;";
    const sh = h.attachShadow({mode:"closed"});
    const st = document.createElement("style");
    st.textContent = ":host,*{box-sizing:border-box;} .t{display:none;font:12px/1.3 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif;color:#fff;background:rgba(20,26,36,0.72);border:1px solid rgba(255,255,255,0.28);border-radius:14px;padding:10px 12px;box-shadow:0 10px 24px rgba(0,0,0,.35);backdrop-filter:blur(18px) saturate(160%);-webkit-backdrop-filter:blur(18px) saturate(160%);max-width:320px;} .t.show{display:block;}";
    const d = document.createElement("div"); d.className="t"; d.textContent="";
    sh.appendChild(st); sh.appendChild(d);
    (document.documentElement||document.body).appendChild(h);
    toastEl = { host:h, shadow:sh, el:d };
    return toastEl;
  }
  function showToast(msg) {
    try {
      const t = ensureToast();
      t.el.textContent = String(msg || "");
      t.el.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(()=>{ try{ t.el.classList.remove("show"); }catch{} }, 2200);
    } catch {}
    try { ui?.setStatus?.(String(msg || "")); } catch {}
  }

  const clipBuffer = createClipBuffer({
    getSeconds: () => state.modules?.clipBuffer?.seconds ?? 30,
    getFps: () => state.modules?.clipBuffer?.fps ?? 12,
    onStatus: (msg) => { try { showToast(msg); } catch {} }
  });

  async function saveClipNow() {
    try {
      if (!state.modules?.clipBuffer?.enabled) {
        showToast("Clip buffer is off (enable it in Modules).");
        return;
      }
      if (!clipBuffer.isActive()) {
        showToast("Starting clip buffer...");
        const started = await clipBuffer.start();
        if (!started.ok) { showToast("Clip buffer unavailable: " + (started.error || "error")); return; }
        showToast("Clip buffer started. Press Ctrl+Shift+S again in a moment to save.");
        return;
      }
      showToast("Saving clip...");
      const res = await clipBuffer.save({ companion: (state.modules?.companion?.enabled ? companion : null), saveToServer: !!state.modules?.clipBuffer?.saveToServer });
      if (!res.ok) showToast("Clip save failed: " + (res.error || "unknown"));
    } catch (e) {
      showToast("Clip save failed: " + (e?.message || e));
    }
  }

  function getCurrentTaskLabel() {
    try {
      const pick = (el) => {
        if (!el) return "";
        const t = String(el.textContent || "").replace(/\s+/g, " ").trim();
        return t;
      };
      const isVisible = (el) => {
        if (!el || !(el instanceof Element)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        const st = window.getComputedStyle(el);
        if (!st || st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
        return true;
      };
      const selectors = [
        '[data-testid*="exercise-title" i]',
        '[data-testid*="task-title" i]',
        '[class*="exerciseTitle" i]',
        '[class*="taskTitle" i]',
        '[class*="assignmentTitle" i]',
        'header h1', 'header h2',
        'main h1', 'main h2',
        'h1', 'h2'
      ];
      for (const sel of selectors) {
        const els = Array.from(document.querySelectorAll(sel));
        for (const el of els) {
          if (!isVisible(el)) continue;
          const t = pick(el);
          if (!t) continue;
          if (t.length < 2 || t.length > 120) continue;
          // avoid generic UI labels
          if (/^(bingel|menu|home|nästa|klar|tillbaka|logga ut)$/i.test(t)) continue;
          return t;
        }
      }
      // breadcrumb-ish fallback
      const crumbs = Array.from(document.querySelectorAll('[aria-label*="breadcrumb" i] li, nav li, [class*="breadcrumb" i] li'))
        .map(pick).filter(t => t && t.length < 80);
      if (crumbs.length) return crumbs[crumbs.length - 1];
      const title = String(document.title || "").replace(/\s+/g, " ").trim();
      const cleaned = title.replace(/^bingel\s*[-|:]?\s*/i, "").trim();
      return cleaned || title || "Bingel";
    } catch {
      return (document.title || "Bingel").trim();
    }
  }

  // --- In-uppgift detection + presence gating ---
  // Presence is shown ONLY while actually in a task. Signals, strongest first:
  //  1. Bingel exercise/task title elements (data-testid / task classes)
  //  2. header/main heading, but only with a task-ish URL or a visible answer
  //     input (not a search box) — avoids idle presence on overview pages.
  // Generic navigation labels and the old "Bingel" title fallback mean
  // "not in a task" and produce NO presence (and a clear when leaving one).
  let rpcTaskKey = "";
  let rpcTaskStartedAt = 0;
  let rpcPresenceActive = false;
  let rpcEmptyPolls = 0;
  function getInTaskLabel() {
    try {
      const pickT = (el) => {
        if (!el) return "";
        return String(el.textContent || "").replace(/\s+/g, " ").trim();
      };
      const isVisibleT = (el) => {
        if (!el || !(el instanceof Element)) return false;
        if (rootHost.contains(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        const st = window.getComputedStyle(el);
        if (!st || st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
        return true;
      };
      const generic = /^(bingel|menu|meny|home|hem|nästa|next|klar|done|tillbaka|back|logga ut|log out|översikt|overview|uppgifter|uppgift|ämnen|subjects|dashboard|start|profil|profile)$/i;
      const usable = (t) => !!t && t.length >= 2 && t.length <= 120 && !generic.test(t);
      const strongSelectors = [
        '[data-testid*="exercise-title" i]',
        '[data-testid*="task-title" i]',
        '[class*="exerciseTitle" i]',
        '[class*="taskTitle" i]',
        '[class*="assignmentTitle" i]'
      ];
      for (const sel of strongSelectors) {
        for (const el of Array.from(document.querySelectorAll(sel))) {
          if (!isVisibleT(el)) continue;
          const t = pickT(el);
          if (usable(t)) return t;
        }
      }
      // Weak tier: heading + task-ish context
      const urlPath = String(location.pathname || "");
      const taskUrl = /\/(exercise|exercises|uppgift|uppgifter|assignment|assignments|task|tasks|question|questions|ovning|övning)(\/|$)/i.test(urlPath);
      let hasAnswerInput = false;
      if (!taskUrl) {
        const fields = Array.from(document.querySelectorAll('main input, main textarea, main [contenteditable="true"], input:not([type="search"]), textarea'));
        for (const el of fields) {
          if (!isVisibleT(el)) continue;
          if (el.closest && el.closest("header, nav")) continue;
          if (String(el.getAttribute("type") || "").toLowerCase() === "search") continue;
          hasAnswerInput = true; break;
        }
      }
      if (taskUrl || hasAnswerInput) {
        for (const sel of ['header h1', 'header h2', 'main h1', 'main h2']) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            if (!isVisibleT(el)) continue;
            const t = pickT(el);
            if (usable(t)) return t;
          }
        }
      }
      return "";
    } catch {
      return "";
    }
  }

  async function syncCompanionRpc(force=false) {
    try {
      const now = Date.now();
      const rpcAllowed = !!(state.modules?.companion?.enabled && state.modules?.companion?.rpcEnabled);
      const task = rpcAllowed ? getInTaskLabel() : "";
      if (!task) {
        // Not in an uppgift (or RPC toggled off): send nothing. Clear once,
        // after 2 consecutive empty polls (~15-30s), so a momentary DOM
        // re-render does not flap the presence. The server/bridge also
        // auto-clears after ~60s without an update as a backstop.
        rpcEmptyPolls++;
        if (rpcPresenceActive && rpcEmptyPolls >= 2) {
          rpcPresenceActive = false;
          rpcTaskKey = "";
          rpcTaskStartedAt = 0;
          lastRpcPayloadJson = "";
          try { await companion.rpcClear(); } catch {}
        } else if (!rpcPresenceActive) {
          rpcTaskKey = "";
          rpcTaskStartedAt = 0;
        }
        return;
      }
      rpcEmptyPolls = 0;
      // lightweight health probe occasionally
      if (!companionOnline || (now - lastRpcPushAt) > 30000) {
        const h = await companion.health();
        companionOnline = !!(h && h.ok);
        if (!companionOnline) return;
      }
      if (task !== rpcTaskKey) { rpcTaskKey = task; rpcTaskStartedAt = now; }
      const elapsed = getSpeedrunMs();
      const mins = Math.floor(elapsed/60000);
      const secs = Math.floor((elapsed%60000)/1000);
      const timer = mins + ":" + String(secs).padStart(2,"0");
      const payload = {
        details: task.slice(0, 100),
        state: `Health: ${Number(state.modules?.hud?.health ?? 3)} | Speedrun: ${timer}${speedrunRunning ? " (running)" : ""}`,
        startTimestamp: Math.floor((rpcTaskStartedAt || startedAt) / 1000),
        force: !!force,
        discordToken: String(state.modules?.companion?.discordToken || "").trim()
      };
      const json = JSON.stringify(payload);
      if (!force && json === lastRpcPayloadJson && (now - lastRpcPushAt) < 15000) return;
      const r = await companion.rpcUpdate(payload);
      if (r && r.ok) { companionOnline = true; lastRpcPushAt = now; lastRpcPayloadJson = json; rpcPresenceActive = true; }
      else if (r && r.status === 0) { companionOnline = false; }
    } catch {}
  }

  // Session HUD (includes Health field) - separate host so it can stay visible when menu hidden (unless linked)
  const hud = createHudModule({
    getSnapshot: () => ({ completedCount, startedAt, activeMods: getActiveMods(), health: getHealth(), speedrunMs: getSpeedrunMs(), speedrunPbMs: state.modules?.speedrun?.pbMs ?? null, speedrunRunning }),
    getPosition: () => ({ x: state.modules?.hud?.x ?? 16, y: state.modules?.hud?.y ?? 70 }),
    setPosition: ({ x, y }) => { if (!state.modules.hud) state.modules.hud = {}; state.modules.hud.x = x; state.modules.hud.y = y; persist(); }
  });
  hud.mount();
  hud.start();
  hud.setStyle(state.ui?.style || "liquid");

  // Discord-style CSS theme + custom CSS (applies to page docs/iframes)
  const discordTheme = createDiscordThemeModule({
    getSettings: () => state.modules.discordTheme,
    getCustomCss: () => (state.modules?.discordTheme?.customCss || ""),
    listDocuments: () => getSameOriginDocuments()
  });

  function isTypingBlocked() {
    try { if (!state.modules?.typingGuard?.enabled) return false; return isTypingContext(document.activeElement, document); } catch { return false; }
  }

  const autoNasta = createAutoNastaModule({ getSettings: () => state.modules.autoNasta, isTypingBlocked, onClick: () => { completedCount += 1; hud.update(); ui.setStatus(`Auto-Nästa clicked. Completed: ${completedCount}`); } });
  const autoDone = createAutoDoneModule({ getSettings: () => state.modules.autoDone, isTypingBlocked, onClick: () => { completedCount += 1; hud.update(); ui.setStatus(`Auto-Done clicked. Completed: ${completedCount}`); } });
  const autoOmforsok = createAutoOmforsokModule({ getSettings: () => state.modules.autoOmforsok, isTypingBlocked, onClick: () => { ui.setStatus("Auto-Omförsök clicked \"Försök igen\"."); } });
  autoNasta.start(); autoDone.start(); autoOmforsok.start();

  const engine = createKeybindEngine({
    getRules: () => state.keybindRules || [],
    shouldIgnoreEvent: (e) => {
      try { const path = typeof e.composedPath === "function" ? e.composedPath() : []; if (path && path.includes(rootHost)) return true; } catch {}
      if (ui.isCapturing && ui.isCapturing()) return true;
      if (state.modules?.typingGuard?.enabled) { const doc = (e.view && e.view.document) || document; if (isTypingContext(e.target, doc)) return true; }
      return false;
    },
    onRuleTriggered: () => {}
  });
  engine.install();

  function getSameOriginFrameWindows() {
    const wins = [];
    const iframes = Array.from(document.querySelectorAll("iframe"));
    for (const fr of iframes) { try { const w = fr.contentWindow; const d = fr.contentDocument; if (w && d) wins.push(w); } catch {} }
    return wins;
  }
  function getSameOriginDocuments() {
    const docs = [document];
    for (const w of getSameOriginFrameWindows()) { try { if (w.document && !docs.includes(w.document)) docs.push(w.document); } catch {} }
    return docs;
  }

  function attachGlobalListenersToWindow(win) {
    if (!win) return;
    try { win.addEventListener("keydown", onGlobalKeydown, true); } catch {}
    try { engine.attachToWindow(win); } catch {}
  }
  function detachGlobalListenersFromWindow(win) {
    if (!win) return;
    try { win.removeEventListener("keydown", onGlobalKeydown, true); } catch {}
    try { engine.detachFromWindow(win); } catch {}
  }

  const attachedWins = new Set();
  function rescanFrames() {
    const wins = [window, ...getSameOriginFrameWindows()];
    for (const w of wins) { if (attachedWins.has(w)) continue; attachGlobalListenersToWindow(w); attachedWins.add(w); }
    for (const w of Array.from(attachedWins)) {
      let dead = false;
      try { if (w !== window && (!w.document || !w.document.defaultView)) dead = true; } catch { dead = true; }
      if (dead) { detachGlobalListenersFromWindow(w); attachedWins.delete(w); }
    }
    discordTheme.apply();
    return wins.length;
  }

  function blurUiFocusIfNeeded() {
    try { if (ui && typeof ui.blurPanelFocus === "function") ui.blurPanelFocus(); } catch {}
    try { const ae = document.activeElement; if (ae && (ae === rootHost || rootHost.contains(ae))) { if (typeof ae.blur === "function") ae.blur(); } } catch {}
    try { const ae = rootShadow.activeElement; if (ae && typeof ae.blur === "function") ae.blur(); } catch {}
  }

  function isClientVisible() { return rootHost.style.display !== "none"; }
  function isHudVisible() { return !!(state.modules?.hud?.enabled && state.modules?.hud?.visible); }
  function applyHudVisibility() {
    const show = isHudVisible();
    hud.setVisible(show);
    hud.update();
  }
  function syncHudVisibility() { applyHudVisibility(); }

  function hideClient() {
    if (!isClientVisible()) {
      // still hide linked HUD even if menu already hidden
    } else {
      try { if (ui && typeof ui.cancelCapture === "function") ui.cancelCapture(); } catch {}
      try { engine.reset(); } catch {}
      try { blurUiFocusIfNeeded(); } catch {}
      rootHost.style.setProperty("display", "none", "important");
    }
    if (state.modules?.hud?.linkToMainHide) { state.modules.hud.visible = false; persist(); }
    applyHudVisibility();
  // Companion RPC telemetry (best-effort, no-op when server/discord not available)
  setInterval(() => { syncCompanionRpc(false).catch(() => {}); }, 15000);
  setTimeout(() => { syncCompanionRpc(true).catch(() => {}); }, 2000);
  }
  function showClient() {
    rootHost.style.setProperty("display", "block", "important");
    applyHudVisibility();
  }
  function emergencyReset() {
    try { if (ui && typeof ui.cancelCapture === "function") ui.cancelCapture(); } catch {}
    try { engine.reset(); } catch {}
    try { blurUiFocusIfNeeded(); } catch {}
    rootHost.style.setProperty("display", "block", "important");
    applyHudVisibility();
    rescanFrames();
    ui.setStatus("Emergency reset: capture cleared, listeners re-scanned, menu shown.");
  }

  function uiSafeRender() { try { ui.renderAll(); } catch {} }

  const ui = createUI({
    initialState: state,
    getHealth,
    onStateChange: (next) => { Object.assign(state, next); persist(); discordTheme.apply(); applyHudVisibility(); hud.setStyle(state.ui?.style || "liquid"); },
    onAction: (name, payload) => {
      if (name === "hideRequested") hideClient();
      if (name === "rescanFrames") { const n = rescanFrames(); ui.setStatus(`Re-scanned frames. Attached windows: ${n}`); }
      if (name === "exportConfig") { const txt = exportState(state); ui.showConfigText(txt); ui.setStatus("Config exported (JSON shown below)."); }
      if (name === "importConfig") {
        const res = importState(String(payload?.text || ""));
        if (!res.ok) { ui.setStatus("Import failed: " + res.error); return; }
        state = res.state; persist(); ui.replaceState(state); discordTheme.apply(); applyHudVisibility(); hud.setStyle(state.ui?.style || "liquid"); ui.setStatus("Config imported.");
      }
      if (name === "resetDefaults") { state = defaults(); persist(); ui.replaceState(state); discordTheme.apply(); applyHudVisibility(); hud.setStyle(state.ui?.style || "liquid"); ui.setStatus("Reset to defaults."); }
      if (name === "saveProfile") {
        const nameP = String(payload?.name || "").trim() || "Default";
        if (!state.profiles) state.profiles = { active: nameP, items: {} };
        if (!state.profiles.items) state.profiles.items = {};
        state.profiles.items[nameP] = JSON.parse(JSON.stringify(state));
        state.profiles.active = nameP; persist(); ui.replaceState(state); ui.setStatus(`Profile saved: ${nameP}`);
      }
      if (name === "loadProfile") {
        const nameP = String(payload?.name || "").trim();
        const p = state.profiles?.items?.[nameP];
        if (!p) { ui.setStatus("Profile not found."); return; }
        state = JSON.parse(JSON.stringify(p)); if (!state.profiles) state.profiles = defaults().profiles; state.profiles.active = nameP;
        persist(); ui.replaceState(state); discordTheme.apply(); applyHudVisibility(); hud.setStyle(state.ui?.style || "liquid"); ui.setStatus(`Profile loaded: ${nameP}`);
      }
      if (name === "deleteProfile") {
        const nameP = String(payload?.name || "").trim();
        if (!nameP || nameP === "Default") { ui.setStatus("Cannot delete Default profile."); return; }
        if (state.profiles?.items?.[nameP]) { delete state.profiles.items[nameP]; state.profiles.active = "Default"; persist(); ui.replaceState(state); ui.setStatus(`Profile deleted: ${nameP}`); }
      }
      if (name === "resetHealth") { resetHealth("manual"); ui.setStatus("Health reset to 3."); uiSafeRender(); }
      if (name === "toggleHud") { state.modules.hud.visible = !state.modules.hud.visible; persist(); applyHudVisibility(); ui.setStatus(state.modules.hud.visible ? "HUD shown." : "HUD hidden."); uiSafeRender(); }
      if (name === "speedrunResetTimer") { resetSpeedrun(); uiSafeRender(); }
      if (name === "clipBufferToggle") {
        if (state.modules?.clipBuffer?.enabled) { clipBuffer.start().then(r=>{ if(!r.ok) showToast("Clip buffer start failed: " + (r.error||"unknown")); }); }
        else { clipBuffer.stop().catch(()=>{}); }
      }
      if (name === "clipStart") { clipBuffer.start().then(r=>{ if(!r.ok) showToast("Clip buffer start failed: " + (r.error||"unknown")); else showToast("Clip buffer started."); }); }
      if (name === "clipStop") { clipBuffer.stop().then(()=>showToast("Clip buffer stopped.")).catch(()=>{}); }
      if (name === "clipSave") { saveClipNow(); }
      if (name === "modulesChanged" || name === "keybindsChanged") { persist(); discordTheme.apply(); applyHudVisibility(); syncCompanionRpc(false).catch(()=>{}); }
    }
  });
  mountPoint.appendChild(ui.host);
  ui.renderAll();

  // Initial visibility
  if (state.ui && state.ui.visible === false) { rootHost.style.setProperty("display", "none", "important"); }
  else { rootHost.style.setProperty("display", "block", "important"); }
  applyHudVisibility();

  function onGlobalKeydown(e) {
    try {
      if (!e || isSyntheticEvent(e)) return;
      if (e.isComposing) return;

      const emergency = eventMatchesCombo(e, state.emergencyResetKey);
      const hardUnbrickShow = (e.code === "KeyP" && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey);
      if (emergency || hardUnbrickShow) { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); emergencyReset(); return; }

      const capturing = !!(ui.isCapturing && ui.isCapturing());
      const showKey = state.showKey;
      const hideKey = state.hideKey;
      const hudToggleKey = state.hudToggleKey;
      const speedrunKey = state.speedrunKey;
      const speedrunResetKey = state.speedrunResetKey;
      const clipSaveKey = state.clipSaveKey;

      if (!capturing && eventMatchesCombo(e, hudToggleKey)) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        state.modules.hud.visible = !state.modules.hud.visible; persist(); applyHudVisibility(); uiSafeRender();
        ui.setStatus(state.modules.hud.visible ? "HUD shown." : "HUD hidden.");
        return;
      }
      if (!capturing && speedrunKey && eventMatchesCombo(e, speedrunKey)) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        toggleSpeedrun();
        return;
      }
      if (!capturing && speedrunResetKey && eventMatchesCombo(e, speedrunResetKey)) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        resetSpeedrun();
        return;
      }
      if (!capturing && clipSaveKey && eventMatchesCombo(e, clipSaveKey)) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        saveClipNow();
        return;
      }
      if (!capturing && eventMatchesCombo(e, showKey)) { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); showClient(); return; }
      if (!capturing && eventMatchesCombo(e, hideKey)) {
        e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
        if (isClientVisible() || (state.modules?.hud?.linkToMainHide && state.modules?.hud?.visible)) hideClient();
        return;
      }

      if (capturing) { try { if (ui.captureKeyEvent && ui.captureKeyEvent(e)) { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); } } catch {} return; }
    } catch {}
  }

  rescanFrames();
  try { const iframeObserver = new MutationObserver(() => { rescanFrames(); }); iframeObserver.observe(document.documentElement || document, { childList: true, subtree: true }); } catch {}
  setInterval(() => { try { rescanFrames(); } catch {} }, 2000);

  // --- Health heuristic (Bingel) ---
  let lastWrongAt = 0, lastResetAt = 0, lastTaskKey = "";
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function getTaskKey() {
    const url = location.href;
    const h = document.querySelector("h1, h2, [data-testid*='question'], [class*='question'], [class*='exercise']");
    const t = norm(h?.textContent || "").slice(0, 60);
    return url + "::" + t;
  }
  function scanForHealthSignals() {
    try {
      const key = getTaskKey();
      if (key && key !== lastTaskKey) { lastTaskKey = key; lastResetAt = Date.now(); resetHealth("task-change"); }
      const nodes = document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [class*="feedback"], [class*="result"], [class*="answer"], [class*="response"], [class*="message"]');
      let sawWrong = false, sawReveal = false;
      for (const el of nodes) {
        if (!(el instanceof Element)) continue;
        if (rootHost.contains(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const txt = norm(el.textContent || "");
        if (!txt || txt.length > 220) continue;
        if (txt.includes("fel") || txt.includes("försök igen") || txt.includes("forsok igen") || txt.includes("inte rätt") || txt.includes("inte ratt") || txt.includes("tyvärr") || txt.includes("tyvarr") || txt.includes("prova igen")) sawWrong = true;
        if (txt.includes("rätt svar") || txt.includes("ratt svar") || txt.includes("korrekt svar") || txt.includes("det rätta svaret") || txt.includes("det ratta svaret") || (txt.includes("rätt") && txt.includes("svar")) || txt.includes("correct answer")) sawReveal = true;
      }
      if (sawReveal) { const now = Date.now(); if (now - lastResetAt > 600) { lastResetAt = now; resetHealth("reveal"); } }
      else if (sawWrong) { const now = Date.now(); if (now - lastWrongAt > 900) { lastWrongAt = now; const h = getHealth(); if (h > 0) setHealth(h - 1, "wrong"); } }
    } catch {}
  }
  try { const healthObs = new MutationObserver(() => { scanForHealthSignals(); }); healthObs.observe(document.documentElement || document.body, { subtree: true, childList: true, characterData: true, attributes: true }); } catch {}
  setInterval(scanForHealthSignals, 700);

  function ensureMounted() {
    try { if (!rootHost.isConnected) (document.documentElement || document.body).appendChild(rootHost); } catch {}
    try { if (!hud.host.isConnected) (document.documentElement || document.body).appendChild(hud.host); } catch {}
  }
  setInterval(() => { try { ensureMounted(); discordTheme.apply(); applyHudVisibility(); } catch {} }, 1000);
  try { const mo = new MutationObserver(() => { ensureMounted(); }); mo.observe(document.documentElement || document, { childList: true, subtree: true }); } catch {}

  try { Object.defineProperty(rootHost, "__ppc", { value: { version: "1.3.0", getState: () => structuredClone(state), rescanFrames, emergencyReset }, configurable: true }); } catch {}
})();


})();
