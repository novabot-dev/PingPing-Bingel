import { loadState, saveState, defaults, exportState, importState } from "./storage.js";
import { eventMatchesCombo, createKeybindEngine, isSyntheticEvent, isTypingContext } from "./keybinds.js";
import { createUI } from "./ui.js";
import { createAutoNastaModule } from "./modules/auto-nasta.js";
import { createAutoDoneModule } from "./modules/auto-done.js";
import { createAutoOmforsokModule } from "./modules/auto-omforsok.js";
import { createHudModule } from "./modules/hud.js";
import { createDiscordThemeModule } from "./modules/discord-theme.js";
import { createCompanion } from "./modules/companion.js";
import { createClipBuffer } from "./modules/clip-buffer.js";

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
