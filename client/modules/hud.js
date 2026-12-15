/**
 * modules/hud.js
 * Small HUD panel (Shadow DOM). Shows session timer, completed count, active modules, and Health.
 */
const NO_TRANSITION = "transition:none !important; animation:none !important;";

function pad2(n) { return String(n).padStart(2, "0"); }
function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h > 0 ? (h + ":" + pad2(m) + ":" + pad2(sec)) : (m + ":" + pad2(sec)));
}
function clamp(n,min,max,fallback){ const v=Number(n); if(!Number.isFinite(v)) return fallback; return Math.max(min, Math.min(max, v)); }

export function createHudModule({ getSnapshot, getPosition, setPosition }) {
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
