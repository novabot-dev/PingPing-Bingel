# PingPing-Bingel

A lightweight client that adds a menu overlay, HUD, automation helpers, a
speedrun timer, and a clip saver on top of [Bingel](https://bingel.se) —
loaded into the real Bingel page from your own companion server. No Bingel
proxy, no iframe, no Bingel assets stored locally: the page stays 100% the
real site, PingPing is a single JS bundle injected into it.

The reference deployment runs on a cheap Android phone (Galaxy A05s) in
Termux, served over HTTPS via Caddy + a DuckDNS hostname, with Discord Rich
Presence handled by a tiny Python Gateway bridge (no Discord desktop app
anywhere). It also runs fine on any PC.

## Install — the bookmarklet (recommended)

The server hosts a tiny loader at `/w.js`. The easiest way to run PingPing
is a **bookmarklet**: a bookmark that executes the loader when clicked.

1. Open the server landing page once — in the reference deployment that's
   `https://pingpingpp.duckdns.org/` — and show your bookmarks bar
   (`Ctrl+Shift+B` in Chrome).
2. Drag the **PingPing** link from that page onto the bookmarks bar.
3. In class: open Bingel, click the **PingPing** bookmark. No typing, no
   console, nothing to remember.

Equivalent bookmarklet URL (e.g. for Bookmark Manager → Add new bookmark):

```
javascript:import('https://pingpingpp.duckdns.org/w.js')
```

### Console fallback

Paste this into the Bingel page's developer console instead:

```js
import('https://pingpingpp.duckdns.org/w.js')
```

The wrapper resolves the real bundle from its own origin and injects it as
a classic script — identical execution path to the old long snippet. After
running it once, Chrome console history (**↑** key) recalls the command.

> Reload the Bingel page and click/paste again after any bundle update —
> already-injected instances can't be hot-swapped.

## Features

- **Overlay UI** in a closed Shadow DOM (no globals, no DOM pollution on
  the Bingel page), zero CSS transitions/animations on hide/show/state
  changes, default clear **Liquid Glass** style with an explicit
  higher-blur **Frosted Glass** toggle.
- **Keybinds everywhere** (capture-phase, incl. same-origin iframes,
  Swedish/non-US keyboard friendly via `code` + `key`, synthetic-event
  loop guard, typing guard):
  - Hide `F8` · Show `F9` · Emergency Reset `Ctrl+Shift+Backspace`
  - Unbrick `Ctrl+Shift+P` (always shows the menu)
  - HUD toggle `Alt+Shift+H` · Speedrun `R` (start/stop) · Speedrun reset `F`
  - Save clip `Ctrl+Shift+S` — all rebindable in the UI
- **Main HUD**: session timer, completed count, active modules, and
  **Health** (starts at 3, −1 per wrong answer, resets on reveal / new
  task), speedrun timer + personal best. HUD can stay visible while the
  menu is hidden unless linked to the hide key.
- **Automation QoL**: `Auto-Nästa`, `Auto-Done`, `Auto-Omförsök` (clicks
  visible “Försök igen” buttons) — each with delay/jitter/pause and a
  typing guard that pauses automation while you're typing.
- **Clip buffer**: rolling last-N-seconds screen recording
  (`getDisplayMedia` + `MediaRecorder`, low-impact defaults for weak
  hardware: 12 fps, 720p, ~0.9 Mbps, no audio). Save downloads in Chrome by
  default; optionally saves into the companion server's `clips/` folder.
- **Discord RPC (optional)**: presence shows **only while you're in a
  current uppgift (task)** — task name + elapsed timer; nothing (no idle
  card) when you're not. Works without the Discord desktop app via the
  Python Gateway bridge (below). Your Discord token is entered in the UI
  (Modules → Discord RPC), stored only in your browser, sent only to your
  own companion server, never logged, and stripped from config exports.
- **Bingel theme presets** (Discord Charcoal / Midnight Slate / Deep
  Obsidian) + optional custom CSS, applied to the Bingel page only
  (never inside the PingPing shadow UI or media elements).
- **Config profiles**: multiple profiles, export/import JSON, reset to
  defaults. Settings live in `localStorage` (`ppc_v7`, deep-merged so new
  fields never wipe existing settings).

## How it works

```
Bingel tab (school laptop, HTTPS)
  │  bookmarklet/console: import('https://<your-host>/w.js')
  ▼
Caddy HTTPS  ──►  Node companion server (loopback only)
  │                  ├─ serves /__pingping/pingping.bundle.js (the client)
  │                  ├─ POST /__pingping/rpc/update|clear  ──► Python bridge
  │                  └─ POST /__pingping/clip/save  ──►  clips/ folder
  ▼
Python Gateway bridge (loopback only, websockets)
  └─ Discord Gateway websocket → presence on your profile
```

- The client is **optional-companion by design**: if the server/Python
  bridge is down, the overlay, HUD, keybinds and automation keep working
  (only bundle loading needs the server up at paste/click time).
- Presence gating is done in the client (only sends while a real task
  label is detected; clears once after leaving), with server-side guards
  as backstops (generic/empty labels never produce presence; ~60s
  no-update auto-clear + Gateway disconnect on the bridge).
- Discord RPC over the normal IPC pipe would require the heavy Discord
  desktop app running on the same machine — that's why presence goes
  through the raw Gateway instead: the Python script logs in over
  `wss://gateway.discord.gg` with a user token, lazily connects only
  while a task is active, throttles to Discord's ~15s limit, and
  disconnects when idle (near-zero RAM).

### Endpoints (companion server)

| Endpoint | Purpose |
|---|---|
| `GET /w.js` | Tiny loader wrapper (CORS-enabled for `import()`) |
| `GET /__pingping/pingping.bundle.js` | The client bundle |
| `GET /__pingping/health` | `{ok, companion, clipSave, rpc:{...}}` |
| `POST /__pingping/rpc/update` | JSON `{details, state, startTimestamp, force, discordToken}` → bridge |
| `POST /__pingping/rpc/clear` | Clears presence |
| `POST /__pingping/clip/save?ext=webm` | Raw clip blob → `clips/` with timestamped name |

CORS + `Access-Control-Allow-Private-Network: true` are set on
`/__pingping/*`. HTTPS is **required** in practice: Bingel is HTTPS, and
Chrome refuses `http://` subresources from non-localhost origins as mixed
content — hence Caddy + a real certificate in front of the loopback
backend.

## Self-hosting

### Prerequisites

- Node.js ≥ 18 and Python ≥ 3.10 with `websockets` (`pip install websockets`)
- A way to serve the backend over HTTPS: a domain/DuckDNS name pointed at
  your host's public IP + Caddy (see `Caddyfile`) terminating TLS and
  reverse-proxying to the loopback backend, or any equivalent HTTPS proxy
  on your own trusted network/VPN.

### Quick start

```sh
cp .env.example .env   # fill in values on the server only — never commit .env
npm install
node bundle.mjs        # builds client/pingping.bundle.js
PORT=9917 BIND_HOST=127.0.0.1 node server.js &      # companion backend
python3 rpc_bridge.py &                              # Discord Gateway bridge
# put Caddy (or your HTTPS proxy) in front on 443 -> 127.0.0.1:9917
```

Then create the bookmarklet from your own host (same recipe as above,
with your hostname) and enter your Discord token in the client's
**Modules → Discord RPC** section. The bridge can also take a fallback
token from its `.env` (`DISCORD_TOKEN`) for direct/non-PingPing calls.

### Reference deployment: Termux phone (Galaxy A05s)

The bundled `start-phone.sh` is the exact launcher used on the phone:
wake-lock, UPnP port mappings, then detached `setsid nohup` starts of
`duckdns-loop.sh`, `rpc_bridge.py`, `node server.js` (9917, loopback),
and the Caddy supervisor (HTTPS 9975 by IP cert as fallback + 443 by
hostname). Replace the `<PHONE_LAN_IP>` placeholder in `start-phone.sh`
and the `<YOUR_PUBLIC_IP>` placeholder in `Caddyfile` with your values.
`duckdns-update.sh` keeps the DuckDNS name pointed at your current
public IP (token from `.env`: `DUCKDNS_TOKEN`, `DUCKDNS_DOMAIN`).

See `docs/HOME-SERVER.md` for the full handoff document (architecture,
contracts, quirks, verification checklist).

## Development

```
client/            browser client sources (bundle inputs)
  client.js        bootstrap: keybind lifecycle, HUD/health/speedrun, RPC push + task gating
  ui.js            closed Shadow DOM UI (Liquid/Frosted, modules/keybinds/HUD/theme)
  storage.js       defaults + ppc_v7 storage (deep merge; keybind defaults)
  keybinds.js      combo helpers
  wrapper.js       the /w.js loader (injects the bundle)
  modules/         auto-nasta, auto-done, auto-omforsok, hud, discord-theme,
                   companion (HTTP client), clip-buffer
server.js          Express companion (static bundle, RPC forward, clip save, /w.js)
discord-rpc.js     loopback-HTTP client for the Python bridge (same interface server.js expects)
rpc_bridge.py      Discord Gateway presence bridge (loopback API on 127.0.0.1:9981)
bundle.mjs         concatenates client/* into client/pingping.bundle.js (no deps)
```

After changing anything under `client/`, rebuild and redeploy the bundle:

```sh
node bundle.mjs
```

## Security notes

- **No secrets in this repo.** Tokens live only in the server's `.env`
  (gitignored) and, for Discord, in your browser's local storage when you
  type it into the UI. Exports strip it; servers/bridge never log it.
- The backend and bridge bind **loopback only**; Caddy is the only public
  listener. Clip-save and RPC endpoints are unauthenticated by design for
  the owner's own deployment — don't expose the proxy beyond your
  trusted network/hostname without adding auth.
- User-token Gateway automation is against Discord's ToS (self-botting);
  the bridge uses it solely to set your own presence. Use your own
  account/host at your own risk.

## Troubleshooting

- **Nothing loads / console blocked it:** the page is HTTPS, so the
  bundle must come from an HTTPS origin the browser trusts (Caddy +
  Let's Encrypt in the reference setup). Plain `http://<ip>` will be
  blocked as mixed content.
- **Clicked the bookmark, nothing happened:** CSP can block bookmarklets
  on some sites — use the console fallback (`Ctrl+Shift+J`, paste the
  `import(...)` line; after the first run, **↑** recalls it).
- **Presence doesn't show:** check **Modules → Discord RPC** (companion
  on, RPC push on, Server URL = your server, token pasted), that you're
  actually in a task page, and `GET /__pingping/health` on your server.
- **Old UI after an update:** reload the Bingel page and click the
  bookmark again (the wrapper cache-busts the bundle with `?t=`).
