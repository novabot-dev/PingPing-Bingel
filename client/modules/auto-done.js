/**
 * modules/auto-done.js
 * Watches for a visible "Färdig" (or equivalent) button and clicks it automatically.
 */
import { isTypingContext } from "../keybinds.js";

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

export function createAutoDoneModule({ getSettings, onClick, isTypingBlocked }) {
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
