/**
 * modules/auto-nasta.js
 * Watches for a visible "Nästa" button and clicks it automatically.
 */
import { isTypingContext } from "../keybinds.js";

const NO_TRANSITION = "transition:none !important;";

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

export function createAutoNastaModule({ getSettings, onClick, isTypingBlocked }) {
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
