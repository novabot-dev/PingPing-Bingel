/**
 * ui.js - PingPing Client UI (closed Shadow DOM). Glossy "liquid glass" style, zero transitions.
 * Tabs: Modules, Keybinds, HUD, Theme
 */
import { comboToString, comboFromEvent, createRuleId, normalizeRule } from "./keybinds.js";

const NO_TRANSITION = "transition:none !important; animation:none !important;";

export function createUI({ initialState, onStateChange, onAction }) {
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
