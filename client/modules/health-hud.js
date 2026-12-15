/**
 * modules/health-hud.js
 * Mini Health HUD: "Health: 3" with draggable box and heuristic Bingel wrong/reveal detection.
 */
const NO_TRANSITION = "transition:none !important; animation:none !important;";

function clamp(n,min,max,fallback){ const v=Number(n); if(!Number.isFinite(v)) return fallback; return Math.max(min, Math.min(max, v)); }
function norm(s){ return String(s||"").replace(/\s+/g," ").trim().toLowerCase(); }

export function createHealthHudModule({ getSettings, setSettings, onChange }) {
  const host = document.createElement("div");
  host.style.cssText = `all:initial !important; position:fixed !important; top:0 !important; left:0 !important; width:0 !important; height:0 !important; z-index:2147483646 !important; ${NO_TRANSITION}`;
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host, * { box-sizing:border-box; ${NO_TRANSITION} }
    .hud {
      position: fixed;
      top: 18px; left: 18px;
      min-width: 110px;
      padding: 8px 10px;
      background: #1a1d22;
      color: #f2f4f7;
      border: 1px solid #3a3f48;
      border-top: 2px solid #ff6b6b;
      border-radius: 8px;
      font: 700 13px/1.2 ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
      box-shadow: 0 6px 18px rgba(0,0,0,0.35);
      user-select: none;
      cursor: grab;
      ${NO_TRANSITION}
    }
    .hud.hidden { display:none !important; }
    .hud.click-through { pointer-events:none !important; cursor: default !important; }
    .row { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .label { color:#d7dbe2; font-size:11px; font-weight:600; letter-spacing:.2px; }
    .value { font-size:18px; font-weight:800; color:#ffffff; }
    .hud.flash-down { background:#3a1d1d !important; border-color:#b44 !important; }
    .hud.flash-reset { background:#1d3323 !important; border-color:#4a8 !important; }
    .hint { margin-top:4px; font-size:10px; color:#aeb4bf; font-weight:500; }
  `;
  const hud = document.createElement("div");
  hud.className = "hud";
  hud.innerHTML = `
    <div class="row"><div class="label">Health</div><div class="value" id="val">3</div></div>
    <div class="hint" id="hint">2 wrong attempts left</div>
  `;
  shadow.appendChild(style);
  shadow.appendChild(hud);

  let mounted = false;
  let visible = true;
  let dragging = false;
  let dragOff = {x:0,y:0};
  let flashTimer = null;
  let lastWrongAt = 0;
  let lastResetAt = 0;
  let lastTaskKey = "";
  let observer = null;
  let pollTimer = null;

  function s() { return getSettings?.() || {}; }
  function val() { return clamp(s().value, 0, 3, 3); }
  function savePatch(patch) { try { setSettings?.(patch); } catch {} try { onChange?.(); } catch {} }

  function setPos(x,y) {
    const xx = clamp(x, 0, Math.max(0, window.innerWidth - 120), 18);
    const yy = clamp(y, 0, Math.max(0, window.innerHeight - 50), 18);
    hud.style.left = xx + "px";
    hud.style.top = yy + "px";
    savePatch({ x: xx, y: yy });
  }
  function applyPosFromSettings() {
    const st = s();
    hud.style.left = clamp(st.x, 0, 100000, 18) + "px";
    hud.style.top = clamp(st.y, 0, 100000, 18) + "px";
  }

  function render() {
    const st = s();
    const v = clamp(st.value, 0, 3, 3);
    shadow.getElementById("val").textContent = String(v);
    const left = Math.max(0, v - 1); // 3=>2,2=>1,1=>0,0=>0
    shadow.getElementById("hint").textContent = v <= 0 ? "forced answer next" : (left + " wrong attempt" + (left === 1 ? "" : "s") + " left");
    hud.classList.toggle("click-through", !!st.clickThrough);
  }

  function flash(cls) {
    hud.classList.remove("flash-down","flash-reset");
    // force no-transition instant; class toggles are enough
    hud.classList.add(cls);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { hud.classList.remove("flash-down","flash-reset"); }, 180);
  }

  function setValue(n, reason) {
    const next = clamp(n, 0, 3, 3);
    const prev = val();
    if (next === prev) return;
    savePatch({ value: next });
    render();
    if (next < prev) flash("flash-down"); else flash("flash-reset");
  }

  function reset(reason) {
    const now = Date.now();
    if (now - lastResetAt < 500) return;
    lastResetAt = now;
    if (val() !== 3) { savePatch({ value: 3 }); render(); flash("flash-reset"); }
    else { render(); }
  }

  function decrement(reason) {
    const now = Date.now();
    if (now - lastWrongAt < 900) return; // debounce duplicate wrong detections
    lastWrongAt = now;
    const v = val();
    if (v > 0) setValue(v - 1, reason);
  }

  function mount() {
    if (mounted) return;
    (document.documentElement || document.body).appendChild(host);
    mounted = true;
    applyPosFromSettings();
    render();
  }
  function destroy() {
    try { observer?.disconnect(); } catch {}
    observer = null;
    try { clearInterval(pollTimer); } catch {}
    pollTimer = null;
    host.remove(); mounted = false;
  }

  function setVisible(v) {
    visible = !!v;
    hud.classList.toggle("hidden", !visible);
    host.style.setProperty("display", visible ? "block" : "none", "important");
  }
  function isVisibleHud() { return !!visible; }
  function toggleVisible() { setVisible(!visible); return visible; }

  // Drag
  hud.addEventListener("mousedown", (e) => {
    if (s().clickThrough) return;
    if (e.button !== 0) return;
    dragging = true;
    const r = hud.getBoundingClientRect();
    dragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
    e.preventDefault();
    e.stopPropagation();
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    setPos(e.clientX - dragOff.x, e.clientY - dragOff.y);
  }, true);
  window.addEventListener("mouseup", () => { dragging = false; }, true);

  // --- Heuristic detection on Bingel page ---
  function getTaskKey() {
    // URL is the primary task identity; include a small text hint when available.
    const url = location.href;
    const h = document.querySelector("h1, h2, [data-testid*='question'], [class*='question'], [class*='exercise']");
    const t = norm(h?.textContent || "").slice(0, 60);
    return url + "::" + t;
  }

  function scanForSignals() {
    const st = s();
    if (!st.enabled) return;
    const key = getTaskKey();
    if (key && key !== lastTaskKey) {
      lastTaskKey = key;
      reset("task-change");
    }

    // collect visible feedback texts from likely feedback nodes
    const nodes = document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [class*="feedback"], [class*="result"], [class*="answer"], [class*="response"], [class*="message"]');
    let sawWrong = false;
    let sawReveal = false;
    for (const el of nodes) {
      if (!(el instanceof Element)) continue;
      // skip our own host if any
      if (host.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const txt = norm(el.textContent || "");
      if (!txt || txt.length > 220) continue;

      // wrong / try again signals
      if (
        txt.includes("fel") ||
        txt.includes("försök igen") || txt.includes("forsok igen") ||
        txt.includes("inte rätt") || txt.includes("inte ratt") ||
        txt.includes("tyvärr") || txt.includes("tyvarr") ||
        txt.includes("prova igen")
      ) sawWrong = true;

      // forced/reveal/correct signals
      if (
        txt.includes("rätt svar") || txt.includes("ratt svar") ||
        txt.includes("rätt svar är") || txt.includes("ratt svar ar") ||
        txt.includes("korrekt svar") ||
        txt.includes("det rätta svaret") || txt.includes("det ratta svaret") ||
        (txt.includes("rätt") && txt.includes("svar")) ||
        txt.includes("correct answer") ||
        txt.includes("solution")
      ) sawReveal = true;
    }

    // also inspect buttons that may indicate reveal state ("nästa" after forced?) not reliable
    if (sawReveal) reset("reveal");
    else if (sawWrong) decrement("wrong");
  }

  function start() {
    mount();
    try {
      observer = new MutationObserver(() => { scanForSignals(); });
      observer.observe(document.documentElement || document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    } catch { observer = null; }
    pollTimer = setInterval(scanForSignals, 700);
    scanForSignals();
  }

  function applySettings() {
    const st = s();
    host.style.setProperty("display", (st.enabled && visible) ? "block" : "none", "important");
    hud.classList.toggle("click-through", !!st.clickThrough);
    applyPosFromSettings();
    render();
  }

  return { host, mount, destroy, start, setVisible, isVisible: isVisibleHud, toggleVisible, reset, decrement, applySettings, render };
}
