/**
 * discord-rpc.js — Discord Rich Presence via the local Python Gateway bridge.
 *
 * Replaces the old Windows IPC named-pipe client (which required the heavy
 * Discord desktop app running on the same machine). Same public interface
 * as before: createDiscordRpc({clientId, log}) ->
 *   {connect(), setActivity(input), clearActivity(), status(), destroy()}
 *   status() -> {enabled, connected, ready, lastError, lastSentAt, clientIdSet}
 *
 * Internally this just does loopback HTTP to rpc_bridge.py
 * (127.0.0.1:9981 by default; env RPC_BRIDGE_HOST / RPC_BRIDGE_PORT).
 * The UI-entered token (per-request discordToken) is forwarded to the
 * bridge in memory only — never logged or persisted; the bridge may
 * also fall back to its env/.env token when the field is absent.
 *
 * Best-effort only: if the bridge is down, calls return {ok:false, ...}
 * and never throw to the caller, so PingPing core features are unaffected.
 */

const BRIDGE_HOST = String(process.env.RPC_BRIDGE_HOST || "127.0.0.1");
const BRIDGE_PORT = Number.parseInt(process.env.RPC_BRIDGE_PORT || "9981", 10);

const GENERIC_LABELS = /^(bingel|pingping client|menu|meny|home|hem|nästa|next|klar|done|tillbaka|back|logga ut|log out)$/i;

export function createDiscordRpc({ clientId, log = console } = {}) {
  let lastError = "";
  let lastSentAt = 0;
  let lastActivityJson = "";
  let connected = false; // bridge reachable at last check
  let ready = false;     // bridge reports a live Discord session
  let destroyed = false;

  function status() {
    return {
      enabled: true, // bridge mode; actual Discord login state is in connected/ready
      connected,
      ready,
      lastError,
      lastSentAt,
      clientIdSet: !!clientId,
    };
  }

  async function bridgeCall(pathname, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error("timeout")), 2500);
    try {
      const res = await fetch(`http://${BRIDGE_HOST}:${BRIDGE_PORT}${pathname}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body || {}),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      connected = true;
      ready = !!(data && data.ready);
      if (data && data.last_error) lastError = String(data.last_error);
      else if (res.ok) lastError = lastError && !ready ? lastError : "";
      return { httpOk: res.ok, data: data || {} };
    } catch (e) {
      connected = false;
      ready = false;
      lastError = String(e?.name === "AbortError" ? "RPC bridge timeout/down" : (e?.message || e));
      // Bridge down is expected sometimes (e.g. not started yet) — keep it quiet.
      try { log?.debug?.("[rpc] bridge unreachable (fail-soft):", lastError); } catch {}
      return { httpOk: false, data: { ok: false, error: lastError } };
    } finally {
      clearTimeout(timer);
    }
  }

  async function connect() {
    if (destroyed) return status();
    const r = await bridgeCall("/health");
    return { ...status(), bridge: r.data };
  }

  function normalizeInput(input = {}) {
    const details = String(input.details || "").trim();
    const state = String(input.state || "").slice(0, 128);
    const startTimestamp = Number.isFinite(Number(input.startTimestamp)) && Number(input.startTimestamp) > 0
      ? Math.floor(Number(input.startTimestamp)) : undefined;
    const out = { details: details.slice(0, 128), state, force: !!input.force };
    out.discordToken = String(input.discordToken || "").trim().slice(0, 512);
    if (startTimestamp) out.startTimestamp = startTimestamp;
    // Image assets only when a real app/client id is configured — never fake them.
    if (clientId) {
      if (input.largeImageKey) out.largeImageKey = String(input.largeImageKey).slice(0, 128);
      if (input.largeImageText) out.largeImageText = String(input.largeImageText).slice(0, 128);
      if (input.smallImageKey) out.smallImageKey = String(input.smallImageKey).slice(0, 128);
      if (input.smallImageText) out.smallImageText = String(input.smallImageText).slice(0, 128);
    }
    return out;
  }

  async function setActivity(input = {}) {
    if (destroyed) return { ok: false, ...status() };
    const payload = normalizeInput(input);
    // Server-side guard (defense in depth; client is the primary gate):
    // empty / generic details = not in an uppgift -> clear, never idle-presence.
    if (!payload.details || GENERIC_LABELS.test(payload.details)) {
      return clearActivity();
    }
    const now = Date.now();
    const json = JSON.stringify(payload);
    if (!payload.force && json === lastActivityJson && (now - lastSentAt) < 60000) {
      return { ok: true, skipped: "unchanged", ...status() };
    }
    const r = await bridgeCall("/update", payload);
    const bridgeOk = !!(r.data && r.data.ok);
    if (bridgeOk) {
      lastSentAt = now;
      lastActivityJson = json;
      lastError = r.data.last_error ? String(r.data.last_error) : "";
      return { ok: true, bridge: r.data, ...status() };
    }
    // Bridge down / Discord login failed: fail soft, PingPing keeps working.
    return { ok: false, bridge: r.data, ...status() };
  }

  async function clearActivity() {
    lastActivityJson = "";
    if (destroyed) return { ok: false, ...status() };
    const r = await bridgeCall("/clear", {});
    if (r.data && r.data.ok) lastSentAt = Date.now();
    return { ok: !!(r.data && r.data.ok), bridge: r.data, ...status() };
  }

  function destroy() {
    destroyed = true;
  }

  return { connect, setActivity, clearActivity, status, destroy };
}
