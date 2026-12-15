/**
 * keybinds.js - key combo utilities and custom key remap rule engine.
 */
const SYNTHETIC_FLAG = "__ppcSynthetic";
const SYNTHETIC_EVENTS = new WeakSet();

export function markSyntheticEvent(e) {
  if (!e) return;
  try { SYNTHETIC_EVENTS.add(e); } catch {}
  try { Object.defineProperty(e, SYNTHETIC_FLAG, { value: true, configurable: true }); } catch {}
}

export function isSyntheticEvent(e) {
  if (!e) return false;
  try { if (SYNTHETIC_EVENTS.has(e)) return true; } catch {}
  try { if (e[SYNTHETIC_FLAG]) return true; } catch {}
  // Synthetic KeyboardEvents dispatched via constructor are usually not trusted.
  if (typeof e.isTrusted === "boolean" && e.isTrusted === false) return true;
  return false;
}

export function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = (target.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  const role = (target.getAttribute("role") || "").toLowerCase();
  if (role === "textbox" || role === "searchbox" || role === "combobox") return true;
  return false;
}

export function isTypingContext(target, doc) {
  try {
    if (isEditableTarget(target)) return true;
    const ae = (doc && doc.activeElement) || (target && target.ownerDocument && target.ownerDocument.activeElement) || null;
    if (isEditableTarget(ae)) return true;
  } catch {}
  return false;
}

export function normalizeKeyEvent(e) {
  return { key: e.key || "", code: e.code || "", ctrl: !!e.ctrlKey, shift: !!e.shiftKey, alt: !!e.altKey, meta: !!e.metaKey };
}

export function comboToString(combo) {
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

export function eventMatchesCombo(e, combo) {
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

export function comboFromEvent(e, { includeModifiers = true } = {}) {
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

export function createRuleId() {
  return "rule_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

export function normalizeRule(rule) {
  return {
    id: rule?.id || createRuleId(),
    enabled: !!rule?.enabled,
    from: { key: rule?.from?.key || "", code: rule?.from?.code || "", ctrl: !!rule?.from?.ctrl, shift: !!rule?.from?.shift, alt: !!rule?.from?.alt, meta: !!rule?.from?.meta },
    to:   { key: rule?.to?.key || "", code: rule?.to?.code || "", ctrl: !!rule?.to?.ctrl, shift: !!rule?.to?.shift, alt: !!rule?.to?.alt, meta: !!rule?.to?.meta }
  };
}

export function createKeybindEngine({ getRules, onRuleTriggered, shouldIgnoreEvent } = {}) {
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
