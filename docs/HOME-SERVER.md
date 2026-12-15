# PingPing — Home Server Handoff Documentation

Audience: the agent setting up PingPing on the owner's home server.
Read this first, then read the source files named below yourself. Do not ask
the owner to explain or paste the codebase.

Status: **implemented and deployed 2026-12-12** on the owner's home server —
the SM-A057G phone (Termux), via UPnP port forwarding (public IP, port 9975;
no Tailscale/LAN address in `snippet.js`). Bingel is HTTPS, so the snippet
must be HTTPS (mixed content otherwise): Caddy on the phone terminates TLS
with a real Let's Encrypt IP certificate (`issuer acme { profile shortlived }`,
6-day certs, auto-renews via inbound 443; `default_sni` set for bare-IP
clients) and reverse-proxies 9975 -> node on loopback 9917. `start-phone.sh`
does a one-shot root sysctl so Termux can bind 443, then runs Caddy
(unprivileged, supervised) + node + the Python bridge. `rpc_bridge.py` (websockets-only
Gateway bridge, loopback 9981), the loopback `discord-rpc.js`, and the
uppgift-only client gating (§5 fix) are built, bundle-rebuilt, and tested
(PC + phone, fail-soft paths verified). **One owner step remains:** put your
own account token in `pingping-client/.env` on the phone (`DISCORD_TOKEN=`)
— until then presence stays off cleanly and everything else works.
Boot: `~/.termux/boot/02-pingping` -> `~/pingping-client/start-phone.sh`.
Everything in §2–§6 describes the original (pre-bridge) working code.

---

## 1. TL;DR — the goal

1. Run PingPing's existing Node companion server (`server.js`, port 9975) on
   the owner's home server, reachable from the owner's school laptop,
   starting on boot.
2. Make Discord Rich Presence work **without the Discord desktop app running
   anywhere**, by adding a tiny Python script on the home server that
   replicates a Discord client over the Discord Gateway websocket and sets
   the owner's presence directly. Near-zero RAM: lazy connect, disconnect
   when idle, no Discord Electron/browser.
3. Presence is shown **only while the owner is in a current uppgift**
   (school task) on Bingel. When not in a task: no activity at all —
   no idle/default presence — presence cleared and the Python script
   disconnected.
4. Do not break anything else: the browser client, clip saving (Chrome
   download by default, server folder when toggled on), HUD, keybinds and
   automation modules must keep working, with or without the Python script.

## 2. What PingPing is and how it loads

- PingPing is the owner's own client layered over Bingel (bingel.se), a
  school homework site. It is **not** a Bingel proxy/iframe and stores no
  Bingel assets: it is a JS bundle injected into the real Bingel page.
- Loading workflow (snippet.js, one line):
  1. Owner opens Bingel in Chrome on the school laptop.
  2. Owner pastes the snippet from `snippet.js` into the browser console.
  3. The snippet loads `SERVER + "/__pingping/pingping.bundle.js?t=<ts>"`
     from the server, where `SERVER` currently defaults to
     `https://pingpingpp.duckdns.org`.
- For the home server, `SERVER` must point at the home server address
  (LAN IP, Tailscale IP, or hostname — owner's setup decides), e.g.
  `http://<home-server>:9975`.
- An already-injected PingPing instance cannot be hot-swapped: after bundle
  or server changes, reload the Bingel page and paste the snippet again.
- The injected client is stealth-conscious (closed Shadow DOM on a neutral
  host element, no globals on `window`, no Bingel DOM attribute pollution)
  and has **zero CSS transitions/animations** on hide/show/state changes.
  Default UI style is clear/glossy "Liquid Glass"; "Frosted Glass" is an
  explicit higher-blur toggle. Don't regress either.
- Core keybinds are checked first, globally (capture phase), incl. in
  same-origin iframes, and must keep working:
  - Hide menu `F8`, Show menu `F9`,
    Emergency Reset `Ctrl+Shift+Backspace`,
    hard unbrick show `Ctrl+Shift+P` (always works)
  - HUD toggle `Alt+Shift+H`, Speedrun toggle `R`, Speedrun reset `F`,
    Save clip `Ctrl+Shift+S` (defaults in `client/storage.js`; all rebindable)
- Client features (context, don't break): main HUD with Health (starts 3,
  −1 per wrong answer, resets to 3 on reveal/new task), session timer,
  completed count, speedrun timer + PB, automation modules
  (`Auto-Nästa`, `Auto-Done`, `Auto-Omförsök`, typing guard), clip buffer
  (rolling last-N-seconds screen recording, default 30s @ 12fps, low-impact
  settings for weak school laptops), Bingel theme presets. Storage key is
  `ppc_v7` with `ppc_v8` fallback read + deep-merged defaults, so adding
  fields must not wipe existing settings.

## 3. File map (project root: `pingping-client/`)

| Path | What it is |
|---|---|
| `server.js` | Express companion server (the thing to host on the home server). |
| `discord-rpc.js` | Current Discord presence client used by `server.js`. Windows IPC named-pipe client — see §6. This is the piece to rework. |
| `snippet.js` | One-line console snippet; `SERVER` is currently `https://pingpingpp.duckdns.org`. |
| `start-server.bat` | Windows launcher: sets `PORT=9975`, `BIND_HOST=127.0.0.1`, empty `DISCORD_CLIENT_ID=`, runs `node server.js`. |
| `package.json` | `"type": "module"`, `main: server.js`, start script `node server.js`; deps: `express`, `http-proxy-middleware` (latter unused by current server). |
| `bundle.mjs` | Builds `client/pingping.bundle.js` by concatenating client modules in a fixed order. Run `node bundle.mjs` after any `client/` change. |
| `client/client.js` | Browser bootstrap: keybind lifecycle, HUD/health/speedrun state, companion RPC push (see §5), task-label detection. |
| `client/ui.js` | Closed Shadow DOM UI (Modules/Keybinds/HUD/Theme tabs), Liquid/Frosted styles, companion URL + toggles including "Save to server folder". |
| `client/storage.js` | Defaults + `ppc_v7`/`ppc_v8` storage, deep merge. Default keybinds live here. |
| `client/keybinds.js` | Keybind combo helpers/normalisation. |
| `client/modules/companion.js` | Browser-side HTTP client for the companion server (§4). Best-effort, never throws to caller. |
| `client/modules/clip-buffer.js` | Rolling screen-capture buffer (`getDisplayMedia` + `MediaRecorder`, 1s chunks). Save = server upload if `saveToServer` toggle on, else Chrome download. |
| `client/modules/hud.js` | Main HUD rendering/drag; follows the UI glass style. |
| `client/modules/auto-nasta.js`, `auto-done.js`, `auto-omforsok.js` | Auto-click modules (visible Bingel buttons), with delay/jitter/pause. |
| `client/modules/discord-theme.js` | Bingel-page CSS themes (injected as `#pingping-theme-css`, removed when disabled; never applied inside Shadow DOM/media). |
| `client/modules/health-hud.js`, `client/modules/theme.js` | Present in the folder but **not** in the `bundle.mjs` order — not part of the shipped bundle. |
| `client/pingping.bundle.js` | Built single-file bundle actually served at `/__pingping/pingping.bundle.js`. |
| `clips/` | Created by `server.js` next to itself if missing; server-saved clips land here with timestamped names. |

Note: there is a stray file named `f` in the project root. It is unrelated
leftover content; ignore it (do not treat it as source).

## 4. Server contract (`server.js`) — must be preserved

Express app. Env: `PORT` (default `9975`), `BIND_HOST` (default `127.0.0.1`),
`DISCORD_CLIENT_ID` (or `PINGPING_DISCORD_CLIENT_ID`). On the home server bind
to the LAN/VPN interface only (e.g. `0.0.0.0` behind a firewall/Tailscale) —
do not expose it to the public internet unauthenticated.

Static files: `client/` is served under `/__pingping/*`
(`Cache-Control: no-store`, `application/javascript` for `.js`, CORS `*`,
`Access-Control-Allow-Private-Network: true`).

All `/__pingping/*` responses carry CORS headers
(`Allow-Origin: *`, `Allow-Methods: GET,POST,OPTIONS`,
`Allow-Headers: Content-Type, X-PingPing-Clip-Ext, X-PingPing-Clip-Name`,
`Access-Control-Allow-Private-Network: true`, `Max-Age: 600`);
`OPTIONS` → `204`.

Endpoints:

| Endpoint | Behavior |
|---|---|
| `GET /__pingping/health` | JSON `{ok:true, name, mode:"static-wrapper-companion", port, companion:true, rpc:{...status}, clipSave:true}`. The browser client only checks `ok`. |
| `POST /__pingping/rpc/update` | JSON body ≤64kb: `{details, state, startTimestamp, largeImageKey, largeImageText, smallImageKey, smallImageText, force, discordToken}`. Currently forwards to `rpc.setActivity(...)`, replies `{ok:true, result}` (500 + `{ok:false,error}` only on exception). Never log `discordToken`. |
| `POST /__pingping/rpc/clear` | JSON body ≤8kb (ignored). Currently forwards to `rpc.clearActivity()`, replies `{ok:true, result}`. |
| `POST /__pingping/clip/save?ext=webm\|mp4\|mkv` | Raw binary body (≤120mb), `Content-Type` video/* or octet-stream. Extension from `?ext=` or `X-PingPing-Clip-Ext` header, else content type. Writes `clips/pingping-clip-<YYYY-MM-DD_HH-MM-SS>-<rand>.<ext>`, replies `{ok:true, saved:true, fileName, path, bytes, clipsDir}`. Empty body → `400 {ok:false, error:"Empty clip body"}`. |
| `GET /` | Small HTML landing page listing the URLs above. |

Browser-side caller (`client/modules/companion.js`): base URL from UI
settings, default `https://pingpingpp.duckdns.org`; `health()` GET 1.5s timeout,
`rpcUpdate(payload)` POST JSON 2.5s, `rpcClear()` POST `{}` 2.5s,
`saveClip(blob, ext)` POST raw blob to `/__pingping/clip/save?ext=...` 15s.
All failures are swallowed by callers — the overlay works with the server
down (except that the initial bundle load needs the server up).

## 5. How presence is currently pushed (critical known quirk)

- `client/client.js::syncCompanionRpc()` runs immediately at load, then
  every 15s, and on `modulesChanged`/`keybindsChanged`. It first probes
  `/health` at most every 30s.
- Payload sent:
  - `details`: current task label from Bingel DOM
    (`getCurrentTaskLabel()`, breadcrumb/title fallbacks), sliced to 100
    chars; **falls back to the literal string `"Bingel"` when no task label
    is found**.
  - `state`: `` `Health: ${health} | Speedrun: ${timer}${running ? " (running)" : ""}` ``
  - `startTimestamp`: `Math.floor(startedAt/1000)` (unix seconds)
  - `largeImageText`: `"PingPing Client"`, `force`: boolean
  - `discordToken`: string from the UI field **Modules → Clip Buffer →
    Discord token (RPC)** (`modules.companion.discordToken`, default `""`,
    password input, saved on change/blur only). Stored only in this
    browser's localStorage (`ppc_v7`), stripped from config exports by
    `exportState()`. Sent only inside in-task `rpc/update` payloads to the
    configured Server URL. Empty string means "no token" — the RPC layer
    should treat it as clear/no presence. The token must never be logged
    (client, server, or bridge), echoed in status/health responses, or
    persisted to disk by the server/bridge (memory only).
- **Known limitation:** the client pushes this *unconditionally* while the
  Bingel page is open, and **never calls `/rpc/clear`** (`rpcClear` exists
  in `companion.js` but is unused). So today presence would show even when
  not in a task. Fixing the "only in an uppgift" gating is part of this
  task — either properly in `client.js` (detect "actually in a task" vs.
  fallback label, call clear otherwise) and/or defensively server-side
  (treat empty/`"Bingel"` details as no-task, auto-expire after ~60s
  without an update). Prefer the client fix; keep the server-side guard.
- Old `discord-rpc.js::buildActivity()` defaults: `details` falls back to
  `"PingPing Client"`, `large_image` defaults to asset key `"bingel"`.
  A home-server implementation must not fake assets: only send image
  assets if a real Discord application ID with uploaded assets is
  configured, otherwise omit them.

## 6. Current `discord-rpc.js` and why it cannot just move to the home server

- Interface used by `server.js` (ESM):
  `createDiscordRpc({clientId, log})` →
  `{connect(), setActivity(input), clearActivity(), status(), destroy()}`;
  `status()` → `{enabled, connected, ready, lastError, lastSentAt, clientIdSet}`;
  `setActivity` input fields as in §4; returns `{ok, ...status()}` /
  `{ok:false, queued:true, ...status()}`; 15s rate-limit/dedupe with an
  internal queue.
- Implementation: connects to Discord's **local IPC named pipes**
  `\\?\pipe\discord-ipc-0..9` (8-byte op/length header + JSON frames,
  handshake `{v:1, client_id}`, `SET_ACTIVITY` frames), reconnect timers,
  etc. It is a *client of a locally running Discord desktop app*.
- Per Discord's official RPC docs, the Discord desktop client must be
  running on the same machine for IPC Rich Presence. Therefore:
  - `pypresence`-style Python IPC clients have the same requirement — they
    do **not** solve "no Discord app".
  - Moving current `server.js` + `discord-rpc.js` to the home server alone
    changes nothing: the home server has no Discord IPC pipe unless the
    desktop app runs there (which is exactly what we want to avoid).

## 7. Target design for the home server

```
School laptop Chrome (Bingel + snippet, SERVER=<home-server>:9975)
        │  GET /__pingping/pingping.bundle.js
        │  POST /__pingping/rpc/update | /rpc/clear   (only in uppgift)
        │  POST /__pingping/clip/save  (only if saveToServer toggle on)
        ▼
Home server: Node server.js on the Termux phone (backend port 9917;
Caddy fronts it on 443 HTTPS for pingpingpp.duckdns.org (primary; DuckDNS
auto-updater loop on the phone keeps it pointed at the current public IP —
token in phone .env as DUCKDNS_TOKEN/DUCKDNS_DOMAIN) and on 9975 HTTPS with
a Let's Encrypt IP cert for <YOUR_PUBLIC_IP> (fallback). HTTPS is required
because Bingel is HTTPS and
Chrome blocks http:// subresources from non-localhost origins as mixed
content; verified live: /__pingping/health + bundle return 200)
        │  loopback HTTP only (127.0.0.1, suggested port 9981)
        ▼
Home server: rpc_bridge.py (Python, websockets-only/minimal deps)
        │  Discord Gateway websocket, token from rpc/update payload
        ▼
Discord cloud  →  presence on owner's profile
```

New Python bridge requirements:

- Token source: the `discordToken` field in each `rpc/update` payload
  (entered by the owner in the PingPing UI — see §5). Use it in memory
  only for the Gateway session; if it changes, reconnect with the new
  token; if it is empty, send no presence and disconnect. An optional
  env override (e.g. `DISCORD_TOKEN` in a home-server `.env`) may be
  supported as a fallback, but the UI-entered token is the primary path.
  Never write the token to disk, never serve it under `/__pingping/*`,
  never log it (also not in Node/server logs).
- Loopback-only control API, e.g. `POST /update` (same payload fields as
  §4/§5), `POST /clear`, `GET /health` on `127.0.0.1:<port>`.
- Lazy lifecycle: connect to the Gateway only on the first real
  (in-uppgift) update; on clear, on empty/`"Bingel"` details, or after
  ~60s with no update: send a presence update with no activities, then
  disconnect. No reconnect loop while idle. While active, reconnect with
  backoff only.
- Presence payload: type Playing (0), `name`/details = task name
  (≤128 chars), state from payload, `timestamps.start` from
  `startTimestamp`, assets only if a configured application ID/assets
  exist. Throttle ≥15s between sends, skip unchanged payloads (`force`
  may override).
- Near-zero RAM when idle: no Discord Electron/web client, no heavy
  frameworks/caches, no polling. A raw `websockets` implementation in the
  style of `deeeeone/customrpc` is preferred over a full selfbot framework
  (`discord.py-self` works but is heavier).
- Fail soft: if the bridge is down or login fails, Node endpoints still
  answer (no 500 spam, no crash) and PingPing core/clip features are
  unaffected.

Node-side changes:

- Keep every endpoint/contract in §4 byte-compatible from the browser's
  point of view. Cleanest approach: replace the internals of
  `discord-rpc.js` with an interface-preserving version whose
  `setActivity`/`clearActivity` POST to the Python bridge on loopback
  (no IPC sockets, no reconnect timers), keeping the same
  `createDiscordRpc({clientId, log})` signature and `status()` shape so
  `server.js` needs little or no change. The `clientId` constructor arg
  may be forwarded as an optional application ID or ignored.
- Add/adjust the launch setup so both processes start on boot on the home
  server (the owner's existing service mechanism there — systemd,
  scheduled task, container, etc.), with `PORT`/`BIND_HOST` and the bridge
  env pointing at the right place. Replace/supplement `start-server.bat`
  as appropriate for that OS.
- Update the snippet's `SERVER` (in `snippet.js` and wherever the owner
  pastes it) to the home-server address. Rebuild the bundle
  (`node bundle.mjs`) if any `client/` code changes (e.g. the §5 gating fix).

Optional alternative considered: `OpenAsar/arRPC` re-implements Discord's
local RPC servers and bridges to Discord Web/Vencord — but it still needs
a logged-in Discord Web/custom-client session somewhere, so it is not the
lowest-RAM option here. Only use it if the Gateway-bridge route turns out
to be impractical, and say so explicitly.

## 8. Verification checklist (agent: run through this, report results)

1. `GET http://<home-server>:9975/__pingping/health` → `ok:true`;
   `/__pingping/pingping.bundle.js` loads in the browser console snippet.
2. With the Discord desktop app **closed everywhere**: open Bingel, paste
   snippet, enter an uppgift → Discord profile shows Playing + task name +
   elapsed timer (allow ~15s throttle).
3. Leave the uppgift / close Bingel → presence fully gone (nothing
   displayed, no idle "PingPing Client" card) within ~60s; Python process
   disconnected and idle RAM near zero.
4. Kill the Python bridge → PingPing overlay/HUD/keybinds still work,
   clip save still works (Chrome download by default; toggle on →
   file appears in home-server `clips/`), no error spam in console.
5. `Ctrl+Shift+S` clip with server toggle on/off behaves as in §4.
6. Reboot/start-on-boot path exercised or at least the service definition
   verified; report final start/stop/restart commands and the exact
   snippet line the owner should paste on the school laptop.

## 9. Open items the agent may need from the owner

- Home-server OS + how to install services there (use whatever this chat's
  existing home-server setup already uses if known).
- Reachable address for the school laptop: LAN IP, Tailscale IP, or
  hostname. Do not default to exposing port 9975 to the public internet.
- Discord token is entered by the owner in the PingPing UI itself
  (Modules → Clip Buffer → Discord token (RPC)); the agent should never
  ask the owner to paste the token into chat. An optional Discord
  application ID for presence assets may still come from the home-server
  env if the owner wants images.
- Whether a Discord application with uploaded image assets exists; if not,
  ship presence without images.

## 10. References

- Discord RPC / IPC (desktop client must be running for IPC):
  https://docs.discord.com/developers/topics/rpc
- arRPC (local RPC server re-implementation, needs a Discord Web session):
  https://github.com/OpenAsar/arRPC
- Lightweight Python Gateway presence examples:
  https://github.com/deeeeone/customrpc ,
  https://github.com/dolfies/discord.py-self (heavier)
- IPC-pipe Python clients (still require the desktop app — not sufficient
  alone): https://github.com/qwertyquerty/pypresence
