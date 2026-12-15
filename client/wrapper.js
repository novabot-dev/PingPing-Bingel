// PingPing loader wrapper — loaded via: import('<origin>/w.js')
// Injects the real bundle as a classic script (same execution path as the
// old long snippet), resolving the bundle from this file's own origin so
// it works over the Termux HTTPS endpoint or localhost dev alike.
const origin = new URL(import.meta.url).origin;
const s = document.createElement("script");
s.src = origin + "/__pingping/pingping.bundle.js?t=" + Date.now();
s.onload = () => console.log("[PingPing] Loaded bundle from " + s.src);
s.onerror = (e) => console.error("[PingPing] Failed to load bundle", e);
(document.documentElement || document.head).appendChild(s);
