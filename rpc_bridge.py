"""
rpc_bridge.py — PingPing Discord Gateway presence bridge.

Runs on the home server (the SM-A057G phone in Termux). Near-zero RAM when
idle: the Discord Gateway websocket is connected lazily (only while a task
is active) and disconnected on clear / after ~60s without an update.

Control API is loopback-only (127.0.0.1:9981) for server.js -> discord-rpc.js:
    GET  /health     -> {ok, token_set, connected, ready, last_error, ...}
    POST /update     {details, state, startTimestamp, largeImageKey, ...}
    POST /clear      {}

The Discord token lives ONLY in a .env file next to this script (or the
DISCORD_TOKEN env var). It is never served, never in JS, and never logged.

Deps: stdlib + `websockets` only. No Discord desktop app anywhere: this
script itself speaks the Discord Gateway websocket protocol (Hello ->
Identify -> heartbeat -> Presence Update) as the owner's account, style
of deeeeone/customrpc. Fail-soft: any Discord/login failure just makes
/update return ok:false; PingPing core features are unaffected.
"""

import asyncio
import json
import logging
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

try:
    from websockets.asyncio.client import connect as ws_connect
except ImportError:  # older websockets versions
    from websockets import connect as ws_connect  # type: ignore

# --------------------------------------------------------------------------
# Config (env / .env file next to this script; .env is re-read if the token
# is missing, so filling it in later works without restarting the bridge)
# --------------------------------------------------------------------------

SCRIPT_DIR = Path(__file__).resolve().parent


def _load_dotenv():
    """Minimal .env loader: KEY=value lines, # comments, optional quotes."""
    env_path = SCRIPT_DIR / ".env"
    try:
        lines = env_path.read_text(encoding="utf-8").splitlines()
    except Exception:
        return
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and (key not in os.environ or not str(os.environ.get(key, "")).strip()):
            os.environ[key] = value


_load_dotenv()
BRIDGE_PORT = int(os.getenv("RPC_BRIDGE_API_PORT", "9981"))
THROTTLE_SECONDS = float(os.getenv("RPC_THROTTLE_SECONDS", "15"))
IDLE_TIMEOUT_SECONDS = float(os.getenv("RPC_IDLE_TIMEOUT", "60"))
APP_ID = (os.getenv("DISCORD_CLIENT_ID") or "").strip() or None

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [rpc_bridge] %(levelname)s: %(message)s",
)
log = logging.getLogger()

GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json"
GENERIC_LABELS = {
    "bingel", "pingping client", "menu", "meny", "home", "hem", "nasta",
    "next", "klar", "done", "tillbaka", "back", "logga ut", "log out",
    "oversikt", "overview", "uppgifter", "uppgift",
}


def _os_name():
    if "com.termux" in sys.prefix or os.environ.get("TERMUX_VERSION"):
        return "Android"
    if sys.platform.startswith("win"):
        return "Windows"
    if sys.platform == "darwin":
        return "macOS"
    return "Linux"


def _token():
    tok = (os.getenv("DISCORD_TOKEN") or "").strip()
    if not tok:
        _load_dotenv()
        tok = (os.getenv("DISCORD_TOKEN") or "").strip()
    return tok or None


def _build_activity(payload):
    """Build a Gateway presence activity from a /update payload, or None
    if the payload means 'not in a task' (empty/generic details)."""
    details = str(payload.get("details") or "").strip()
    if not details or details.lower() in GENERIC_LABELS:
        return None
    activity = {
        "name": details[:128],
        "type": 0,  # Playing
        "details": details[:128],
    }
    state = str(payload.get("state") or "").strip()
    if state:
        activity["state"] = state[:128]
    try:
        start = int(payload.get("startTimestamp") or 0)
    except (TypeError, ValueError):
        start = 0
    # Gateway activity timestamps are MILLISECOND epoch (the /update payload
    # carries seconds). Sending seconds makes Discord reject/wedge the
    # activity — mirror orbisRPC: seconds < 1e11 get multiplied by 1000.
    if 0 < start < 100_000_000_000:
        start *= 1000
    if start > 0:
        activity["timestamps"] = {"start": start}
    # Rich presence image assets ONLY with a configured application ID.
    large_key = str(payload.get("largeImageKey") or "").strip()
    if APP_ID and large_key:
        activity["application_id"] = APP_ID
        assets = {"large_image": large_key[:128]}
        large_text = str(payload.get("largeImageText") or "").strip()
        if large_text:
            assets["large_text"] = large_text[:128]
        small_key = str(payload.get("smallImageKey") or "").strip()
        if small_key:
            assets["small_image"] = small_key[:128]
            small_text = str(payload.get("smallImageText") or "").strip()
            if small_text:
                assets["small_text"] = small_text[:128]
        activity["assets"] = assets
    return activity


class GatewayBridge:
    def __init__(self):
        self._lock = asyncio.Lock()
        self._ws = None
        self._task = None            # gateway connection task (lazy)
        self._desired = None         # activity dict we want shown, or None
        self._ready = False
        self._seq = None
        self._last_sent_json = None
        self._last_sent_at = 0.0     # monotonic
        self._last_error = ""
        self._payload_token = None     # UI-entered token (memory only, never logged)
        self._payload_token_set = False  # True once a payload supplied the field
        self._fatal_until = 0.0      # monotonic; auth failures back off
        self._idle_task = None
        self._throttle_task = None
        self.loop = None

    # -- status ------------------------------------------------------------
    def status(self):
        return {
            "ok": bool(self._current_token()) and self._ready and not self._last_error,
            "token_set": bool(self._current_token()),
            "connected": self._ws is not None,
            "ready": self._ready,
            "active": self._desired is not None,
            "last_error": self._last_error,
            "last_sent_at": int(self._last_sent_at) if self._last_sent_at else 0,
            "client_id_set": bool(APP_ID),
        }

    # -- public operations (run on the asyncio loop) -----------------------
    def _current_token(self):
        if self._payload_token_set:
            return self._payload_token
        return _token()

    async def set_activity(self, payload):
        # UI-entered token is authoritative when the field is present
        # (even when empty); otherwise fall back to env/.env token.
        # The token is kept in memory only and never logged.
        token_changed = False
        if "discordToken" in payload:
            incoming = str(payload.get("discordToken") or "").strip()[:512] or None
            token_changed = incoming != self._payload_token
            self._payload_token = incoming
            self._payload_token_set = True
            if not incoming:
                self._last_error = "token_missing"
                return await self.clear()
        elif not _token():
            self._last_error = "token_missing"
            return {"ok": False, "error": "token_missing"}
        activity = _build_activity(payload)
        if activity is None:
            return await self.clear()
        force = bool(payload.get("force"))
        async with self._lock:
            self._desired = activity
            self._reset_idle_timer_locked()
            if token_changed and self._task is not None and not self._task.done():
                # Token changed: tear down the old gateway session (this
                # clears _desired, so restore it) and let _ensure_task
                # below reconnect with the new token.
                await self._clear_locked(send_empty=True)
                self._desired = activity
                self._reset_idle_timer_locked()
            now = time.monotonic()
            act_json = json.dumps(activity, sort_keys=True)
            if not force and act_json == self._last_sent_json and self._ready:
                return {"ok": True, "skipped": "unchanged"}
            if time.monotonic() < self._fatal_until:
                return {"ok": False, "error": self._last_error or "auth_backoff"}
            self._ensure_task_locked()
            if self._ready and self._ws is not None:
                if not force and self._last_sent_json is not None and (now - self._last_sent_at) < THROTTLE_SECONDS:
                    self._schedule_throttled_send_locked()
                    return {"ok": True, "skipped": "throttled"}
                await self._send_presence_locked()
                return {"ok": True}
            return {"ok": True, "queued": True, "connected": False}

    async def clear(self):
        async with self._lock:
            return await self._clear_locked(send_empty=True)

    async def _clear_locked(self, send_empty=True):
        self._desired = None
        self._last_sent_json = None
        if self._idle_task:
            self._idle_task.cancel()
            self._idle_task = None
        if self._throttle_task:
            self._throttle_task.cancel()
            self._throttle_task = None
        if send_empty and self._ready and self._ws is not None:
            try:
                await self._ws.send(json.dumps({
                    "op": 3,
                    "d": {"since": None, "activities": [], "status": "online", "afk": False},
                }))
            except Exception:
                pass
        task = self._task
        self._task = None
        self._ready = False
        ws = self._ws
        self._ws = None
        if task is not None:
            task.cancel()
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass
        if task is not None:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        return {"ok": True, "cleared": True, "connected": False}

    # -- internal helpers (called with lock held unless noted) -------------
    def _ensure_task_locked(self):
        if self._task is None or self._task.done():
            self._task = asyncio.ensure_future(self._gateway_loop())

    def _reset_idle_timer_locked(self):
        if self._idle_task:
            self._idle_task.cancel()
        self._idle_task = asyncio.ensure_future(self._idle_watchdog())

    async def _idle_watchdog(self):
        try:
            await asyncio.sleep(IDLE_TIMEOUT_SECONDS)
            log.info("no update for %ss — clearing presence and disconnecting", int(IDLE_TIMEOUT_SECONDS))
            async with self._lock:
                if self._desired is not None:
                    await self._clear_locked(send_empty=True)
        except asyncio.CancelledError:
            pass

    def _schedule_throttled_send_locked(self):
        if self._throttle_task and not self._throttle_task.done():
            return

        async def _later():
            try:
                remaining = THROTTLE_SECONDS - (time.monotonic() - self._last_sent_at)
                if remaining > 0:
                    await asyncio.sleep(remaining)
                async with self._lock:
                    if self._desired is not None and self._ready and self._ws is not None:
                        await self._send_presence_locked()
            except asyncio.CancelledError:
                pass

        self._throttle_task = asyncio.ensure_future(_later())

    async def _send_presence_locked(self):
        if self._ws is None or not self._ready:
            return False
        activities = [self._desired] if self._desired is not None else []
        try:
            await self._ws.send(json.dumps({
                "op": 3,
                "d": {"since": None, "activities": activities, "status": "online", "afk": False},
            }))
        except Exception as e:
            self._last_error = f"send_failed: {e}"
            return False
        self._last_sent_json = json.dumps(self._desired, sort_keys=True) if self._desired else None
        self._last_sent_at = time.monotonic()
        self._last_error = ""
        return True

    # -- gateway connection -------------------------------------------------
    async def _gateway_loop(self):
        attempt = 0
        try:
            while True:
                token = self._current_token()
                if not token:
                    self._last_error = "token_missing"
                    return
                async with self._lock:
                    if self._desired is None:
                        return
                try:
                    await self._session(token)
                    attempt = 0
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    code = None
                    reason = ""
                    try:
                        for _attr in ("rcvd", "sent"):
                            _close = getattr(e, _attr, None)
                            if _close is not None and getattr(_close, "code", None) is not None:
                                code = _close.code
                                reason = str(getattr(_close, "reason", "") or "")
                                break
                    except Exception:
                        pass
                    if code == 4004:  # authentication failed
                        self._last_error = "discord_auth_failed"
                        self._fatal_until = time.monotonic() + 60
                        log.warning("Discord rejected the token (4004) — backing off 60s, no retry spam")
                        return
                    self._last_error = f"gateway_error {code}: {type(e).__name__}".strip(": ")
                    log.warning("gateway session ended (%s code=%s reason=%r), reconnecting with backoff", type(e).__name__, code, reason[:120])
                async with self._lock:
                    if self._desired is None:
                        return
                    self._ready = False
                    self._ws = None
                attempt += 1
                await asyncio.sleep(min(2 ** attempt, 30))
        except asyncio.CancelledError:
            pass
        finally:
            self._ready = False
            self._ws = None

    async def _session(self, token):
        self._seq = None
        async with ws_connect(GATEWAY_URL, ping_interval=None, open_timeout=20) as ws:
            heartbeat_task = None
            try:
                async with self._lock:
                    self._ws = ws
                async for raw in ws:
                    try:
                        msg = json.loads(raw)
                    except Exception:
                        continue
                    if isinstance(msg.get("s"), int):
                        self._seq = msg["s"]
                    op = msg.get("op")
                    if op == 10:  # Hello
                        interval = float((msg.get("d") or {}).get("heartbeat_interval") or 45000) / 1000.0
                        heartbeat_task = asyncio.ensure_future(self._heartbeat(interval))

                        async with self._lock:
                            self._last_sent_json = None
                        # IDENTIFY mirrors orbisRPC (SirHumza/orbisRPC, verified on
                        # hardware): no intents/compress fields, plain property
                        # keys, EMPTY presence with since=null at identify time.
                        # The real activity is sent as op 3 after READY.
                        await ws.send(json.dumps({
                            "op": 2,
                            "d": {
                                "token": token,
                                "properties": {
                                    "os": "windows",
                                    "browser": "Discord Client",
                                    "device": "",
                                },
                                "presence": {
                                    "status": "online",
                                    "activities": [],
                                    "afk": False,
                                    "since": None,
                                },
                            },
                        }))
                        log.info("gateway identify sent")
                    elif op == 1:  # heartbeat request
                        await ws.send(json.dumps(self._heartbeat_payload()))
                    elif op == 0:  # dispatch
                        event = msg.get("t")
                        if event in ("READY", "RESUMED"):
                            self._ready = True
                            self._last_error = ""
                            log.info("gateway %s — presence live", event)
                            async with self._lock:
                                if self._desired is not None:
                                    # identify already carried presence; re-send
                                    # op3 once on READY is harmless and covers
                                    # reconnect/resume edge cases.
                                    await self._send_presence_locked()
                    elif op == 9:  # invalid session — drop and reconnect fresh
                        log.warning("gateway invalid session, reconnecting")
                        return
            finally:
                if heartbeat_task:
                    heartbeat_task.cancel()
                async with self._lock:
                    if self._ws is ws:
                        self._ws = None
                    self._ready = False

    def _heartbeat_payload(self):
        # Gateway v10 heartbeat: d is an OBJECT {seq, qos} (orbisRPC format),
        # not the v9 bare-integer seq. seq<=0/None is sent as null.
        seq = self._seq if isinstance(self._seq, int) and self._seq > 0 else None
        return {"op": 1, "d": {"seq": seq, "qos": {"active": True, "reasons": []}}}

    async def _heartbeat(self, interval):
        try:
            while True:
                await asyncio.sleep(interval * 0.9)
                if self._ws is not None:
                    await self._ws.send(json.dumps(self._heartbeat_payload()))
        except asyncio.CancelledError:
            pass
        except Exception:
            pass


bridge = GatewayBridge()

# --------------------------------------------------------------------------
# Loopback HTTP control API (127.0.0.1 only)
# --------------------------------------------------------------------------


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # quiet
        pass

    def _json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/health", "/__pingping/rpc/bridge/health"):
            self._json(200, bridge.status())
        else:
            self._json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(min(length, 262144)) if length > 0 else b""
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else {}
            if not isinstance(payload, dict):
                payload = {}
        except Exception:
            payload = {}
        try:
            if path in ("/update", "/__pingping/rpc/bridge/update"):
                fut = asyncio.run_coroutine_threadsafe(bridge.set_activity(payload), bridge.loop)
                result = fut.result(timeout=5)
            elif path in ("/clear", "/__pingping/rpc/bridge/clear"):
                fut = asyncio.run_coroutine_threadsafe(bridge.clear(), bridge.loop)
                result = fut.result(timeout=5)
            else:
                self._json(404, {"ok": False, "error": "not_found"})
                return
        except Exception as e:  # fail soft, never crash the HTTP thread
            log.warning("bridge call failed: %s", type(e).__name__)
            result = {"ok": False, "error": type(e).__name__}
        merged = dict(result)
        merged["status"] = bridge.status()
        self._json(200, merged)


def main():
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    bridge.loop = loop

    server = ThreadingHTTPServer(("127.0.0.1", BRIDGE_PORT), Handler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    log.info("rpc bridge API on 127.0.0.1:%d (loopback only), token_set=%s, gateway=lazy",
             BRIDGE_PORT, bool(_token()))

    async def _serve_forever():
        await asyncio.Event().wait()

    try:
        loop.run_until_complete(_serve_forever())
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        loop.run_until_complete(asyncio.sleep(0.1))


if __name__ == "__main__":
    main()
