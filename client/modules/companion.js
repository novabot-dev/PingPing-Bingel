/**
 * modules/companion.js
 * Optional PC-only localhost companion integration (RPC + clip save).
 * Never throws into caller; all network calls are best-effort.
 */

const DEFAULT_BASE = "https://pingpingpp.duckdns.org";

function withTimeout(ms, signal) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error("timeout")), ms);
  const onAbort = () => ctrl.abort(signal?.reason || new Error("aborted"));
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    done() {
      clearTimeout(t);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  };
}

async function safeFetch(url, opts = {}, timeoutMs = 2000) {
  const t = withTimeout(timeoutMs, opts.signal);
  try {
    const res = await fetch(url, { ...opts, signal: t.signal, cache: "no-store", mode: "cors" });
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    let body = null;
    if (ct.includes("application/json")) body = await res.json().catch(() => null);
    else body = await res.text().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, error: String(e?.name === "AbortError" ? "timeout" : (e?.message || e)) };
  } finally {
    t.done();
  }
}

export function createCompanion({ getBaseUrl } = {}) {
  function base() {
    const v = String((getBaseUrl && getBaseUrl()) || DEFAULT_BASE).trim().replace(/\/+$/, "");
    return v || DEFAULT_BASE;
  }

  async function health() {
    return await safeFetch(base() + "/__pingping/health", { method: "GET" }, 1500);
  }

  async function rpcUpdate(payload) {
    return await safeFetch(base() + "/__pingping/rpc/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {})
    }, 2500);
  }

  async function rpcClear() {
    return await safeFetch(base() + "/__pingping/rpc/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }, 2500);
  }

  async function saveClip(blob, ext = "webm") {
    const b = base();
    const url = b + "/__pingping/clip/save?ext=" + encodeURIComponent(ext || "webm");
    return await safeFetch(url, {
      method: "POST",
      headers: { "Content-Type": blob?.type || "application/octet-stream" },
      body: blob
    }, 15000);
  }

  return { base, health, rpcUpdate, rpcClear, saveClip };
}
