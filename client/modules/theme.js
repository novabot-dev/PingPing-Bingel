/**
 * modules/theme.js
 * Visual themes (no Bingel asset changes). Adds only our own overlay/style elements.
 * Modes: off, low-glare, dark, blue, sunset
 */
const NO_TRANSITION = "transition:none !important; animation:none !important;";
const STYLE_ID = "ppc-theme-style";

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function createThemeModule({ getSettings }) {
  const host = document.createElement("div");
  host.style.cssText = `all:initial !important; position:fixed !important; inset:0 !important; z-index:2147483645 !important; pointer-events:none !important; display:none !important; ${NO_TRANSITION}`;
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host, * { box-sizing:border-box; ${NO_TRANSITION} }
    .overlay {
      position: fixed;
      inset: 0;
      pointer-events: none;
      ${NO_TRANSITION}
      background: rgba(0,0,0,0);
      mix-blend-mode: normal;
    }
  `;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  shadow.appendChild(style);
  shadow.appendChild(overlay);

  let mounted = false;
  let active = false;
  let pageStyleEl = null;

  function mount() {
    if (mounted) return;
    (document.documentElement || document.body).appendChild(host);
    mounted = true;
  }

  function ensurePageStyle() {
    if (pageStyleEl && pageStyleEl.isConnected) return pageStyleEl;
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      el.setAttribute("data-ppc", "1");
      (document.head || document.documentElement || document.body).appendChild(el);
    }
    pageStyleEl = el;
    return el;
  }

  function clearPageStyle() {
    try {
      const el = document.getElementById(STYLE_ID);
      if (el) el.remove();
    } catch {}
    pageStyleEl = null;
  }

  function apply() {
    const s = getSettings?.() || {};
    const enabled = !!s.enabled;
    const mode = String(s.mode || "low-glare");
    // For non-low-glare modes: lower intensity = more visible black overlay (darker).
    const intensity = clamp(s.intensity, 0, 1, 0.35);
    const dimLevel = clamp(s.dimLevel, 0, 0.8, 0.18);
    const contrast = clamp(s.contrast, 0.5, 1.2, 0.95);

    active = enabled && mode !== "off";
    host.style.setProperty("display", active ? "block" : "none", "important");

    // reset overlay defaults
    overlay.style.background = "rgba(0,0,0,0)";
    overlay.style.backgroundImage = "none";
    overlay.style.backgroundColor = "transparent";
    overlay.style.backdropFilter = "none";
    overlay.style.webkitBackdropFilter = "none";
    overlay.style.mixBlendMode = "normal";
    clearPageStyle();

    if (!active) return;

    // Lower intensity => darker (more black)
    const darken = 1 - intensity; // 0..1
    const brightness = 0.35 + intensity * 0.65; // 0.35..1.0

    if (mode === "low-glare") {
      overlay.style.background = `rgba(0,0,0,${dimLevel})`;
      overlay.style.backdropFilter = `contrast(${contrast})`;
      overlay.style.webkitBackdropFilter = `contrast(${contrast})`;
      return;
    }

    if (mode === "dark") {
      // Make white/light UI dark. Counter-invert PingPing UI so it stays readable.
      const el = ensurePageStyle();
      el.textContent = `
        html {
          filter: invert(1) hue-rotate(180deg) !important;
          background: #0f1115 !important;
        }
        img, video, picture, canvas, svg, iframe, [style*="background-image"] {
          filter: invert(1) hue-rotate(180deg) !important;
        }
        /* Keep PingPing UI readable (counter-invert) */
        #ppc-host-root, #ppc-host-root-v4 {
          filter: invert(1) hue-rotate(180deg) !important;
        }
      `;
      // Intensity controls darkness (lower = darker)
      overlay.style.background = `rgba(0,0,0,${0.05 + darken * 0.55})`;
      overlay.style.mixBlendMode = "normal";
      return;
    }

    if (mode === "blue") {
      // Tint white areas blue. Multiply makes white -> tint color.
      const el = ensurePageStyle();
      el.textContent = `
        html, body { background: #dcedff !important; }
        #ppc-host-root, #ppc-host-root-v4 { filter: none !important; }
      `;
      overlay.style.backgroundColor = `rgba(175, 215, 255, 0.62)`;
      overlay.style.backgroundImage = "none";
      overlay.style.mixBlendMode = "multiply";
      overlay.style.backdropFilter = `brightness(${brightness}) saturate(${0.9 + intensity * 0.15})`;
      overlay.style.webkitBackdropFilter = overlay.style.backdropFilter;
      return;
    }

    if (mode === "sunset") {
      // Replace white with sunset gradient tint.
      const el = ensurePageStyle();
      el.textContent = `
        html, body { background: #fff2df !important; }
        #ppc-host-root, #ppc-host-root-v4 { filter: none !important; }
      `;
      overlay.style.backgroundImage = `linear-gradient(180deg,
        rgba(255, 122, 89, 0.42) 0%,
        rgba(255, 186, 102, 0.34) 45%,
        rgba(175, 130, 255, 0.28) 100%)`;
      overlay.style.backgroundColor = `rgba(255, 170, 110, 0.20)`;
      overlay.style.mixBlendMode = "multiply";
      overlay.style.backdropFilter = `brightness(${brightness}) saturate(${1.0 + intensity * 0.2})`;
      overlay.style.webkitBackdropFilter = overlay.style.backdropFilter;
      return;
    }

    // Fallback
    overlay.style.background = `rgba(0,0,0,${dimLevel})`;
  }

  function start() {
    mount();
    apply();
  }

  function stop() {
    active = false;
    host.style.setProperty("display", "none", "important");
    clearPageStyle();
  }

  function destroy() {
    stop();
    host.remove();
    mounted = false;
  }

  return { start, stop, destroy, apply, isActive: () => active, host };
}
