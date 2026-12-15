/**
 * storage.js - small namespaced localStorage wrapper for PingPing Client.
 */
const PREFIX = "ppc_v7:";
const PREFIX_FALLBACK = "ppc_v8:";

function safeParse(json, fallback) { try { return JSON.parse(json); } catch { return fallback; } }
export function load(key, fallback = null) { try { const raw = localStorage.getItem(PREFIX + key); if (raw == null) return fallback; return safeParse(raw, fallback); } catch { return fallback; } }
export function save(key, value) { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { return false; } }
export function remove(key) { try { localStorage.removeItem(PREFIX + key); return true; } catch { return false; } }

export function defaults() {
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

export function loadState() {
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
export function saveState(state) { return save("state", state); }
export function exportState(state) {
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
export function importState(jsonText) {
  const obj = safeParse(jsonText, null);
  if (!obj || typeof obj !== "object") return { ok: false, error: "Invalid JSON" };
  const state = obj.state && typeof obj.state === "object" ? obj.state : obj;
  if (!state || typeof state !== "object") return { ok: false, error: "Missing state object" };
  return { ok: true, state: deepMerge(defaults(), state) };
}
