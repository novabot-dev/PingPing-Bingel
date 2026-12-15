import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createDiscordRpc } from "./discord-rpc.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || "9975", 10);
const BIND_HOST = process.env.BIND_HOST || "127.0.0.1";
// Optional Discord application ID (env only). Only used to attach real rich
// presence image assets; presence works without it (no images). The Discord
// The UI-entered token arrives per-request (body.discordToken) and is
// forwarded to the bridge; the bridge may fall back to its env/.env
// token when the field is absent. Never log the token.
const DISCORD_CLIENT_ID = String(process.env.DISCORD_CLIENT_ID || process.env.PINGPING_DISCORD_CLIENT_ID || "").trim();

const app = express();
app.disable("x-powered-by");

const clipsDir = path.join(__dirname, "clips");
try { fs.mkdirSync(clipsDir, { recursive: true }); } catch {}

// Discord RPC goes through discord-rpc.js, which forwards over loopback
// HTTP to the Python Gateway bridge (rpc_bridge.py, 127.0.0.1:9981).
// If the bridge is down or Discord login fails, endpoints fail soft
// ({ok:true, result:{ok:false,...}}) — no 500 spam, no crash, and all
// PingPing core/clip features keep working.
const rpc = createDiscordRpc({ clientId: DISCORD_CLIENT_ID, log: console });

// ── CORS middleware for /__pingping/* ---
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-PingPing-Clip-Ext, X-PingPing-Clip-Name");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "600");
}

app.use((req, res, next) => {
  if (String(req.path || "").startsWith("/__pingping")) setCors(res);
  if (req.method === "OPTIONS" && String(req.path || "").startsWith("/__pingping")) {
    return res.status(204).end();
  }
  next();
});

// --- Health endpoint ---
app.get("/__pingping/health", (_req, res) => {
  res.json({
    ok: true,
    name: "PingPing Client local server",
    mode: "static-wrapper-companion",
    port: PORT,
    companion: true,
    rpc: rpc.status(),
    clipSave: true,
  });
});

// --- Discord RPC endpoints (forwarded to Python bridge; fail-soft) ---
app.post("/__pingping/rpc/update", express.json({ limit: "64kb" }), async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const result = await rpc.setActivity({
      details: body.details,
      state: body.state,
      startTimestamp: body.startTimestamp,
      largeImageKey: body.largeImageKey,
      largeImageText: body.largeImageText,
      smallImageKey: body.smallImageKey,
      smallImageText: body.smallImageText,
      force: !!body.force,
      discordToken: body.discordToken,
    });
    res.json({ ok: true, result });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

app.post("/__pingping/rpc/clear", express.json({ limit: "8kb" }), async (_req, res) => {
  try {
    const result = await rpc.clearActivity();
    res.json({ ok: true, result });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

// --- Clip save endpoint (unchanged) ---
app.post("/__pingping/clip/save", express.raw({ type: ["video/webm", "video/mp4", "application/octet-stream", "video/*"], limit: "120mb" }), async (req, res) => {
  try {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
    if (!buf || !buf.length) return res.status(400).json({ ok: false, error: "Empty clip body" });

    const ct = String(req.headers["content-type"] || "video/webm").toLowerCase();
    let ext = "webm";
    const hinted = String(req.query.ext || req.headers["x-pingping-clip-ext"] || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (hinted === "mp4" || hinted === "webm" || hinted === "mkv") ext = hinted;
    else if (ct.includes("mp4")) ext = "mp4";
    else if (ct.includes("webm")) ext = "webm";

    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const rand = Math.random().toString(16).slice(2, 8);
    const base = `pingping-clip-${stamp}-${rand}`;
    const fileName = `${base}.${ext}`;
    const full = path.join(clipsDir, fileName);
    await fs.promises.writeFile(full, buf);

    res.json({ ok: true, saved: true, fileName, path: full, bytes: buf.length, clipsDir });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

// --- Serve PingPing client files ---
// --- Short loader alias: GET /w.js (for the tiny console command
// import('<origin>/w.js') and the bookmarklet on the landing page) ---
app.get("/w.js", (_req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Cache-Control", "no-store");
  res.type("application/javascript; charset=utf-8");
  res.sendFile(path.join(__dirname, "client", "wrapper.js"));
});

app.use("/__pingping", express.static(path.join(__dirname, "client"), {
  etag: true,
  maxAge: 0,
  setHeaders(res, filePath) {
    if (filePath.endsWith(".js")) res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
}));

// --- Simple landing page ---
app.get("/", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PingPing Client Launcher</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; background:#11141a; color:#e8eaee; margin:0; padding:24px; }
    .card { max-width:760px; margin:0 auto; background:#181c24; border:1px solid #2a3140; border-radius:12px; padding:20px; }
    h1 { margin:0 0 8px 0; font-size:22px; }
    p { color:#b8c2d1; line-height:1.5; }
    code { background:#0f1218; padding:2px 6px; border-radius:6px; }
    a.btn { display:inline-block; margin-top:10px; margin-right:10px; background:#2a67ff; color:white; text-decoration:none; padding:10px 14px; border-radius:8px; font-weight:600; }
    a.btn.secondary { background:#2a3140; color:#e8eaee; }
    ul { color:#c8d2e2; }
  </style>
</head>
<body>
  <div class="card">
    <h1>PingPing Client (local companion)</h1>
    <p>This server hosts PingPing client files and optional PC-only companion features (Discord RPC + clip saving). Bingel overlay still works without this server.</p>
    <ul>
      <li>Client files: <code>/__pingping/pingping.bundle.js</code></li>
      <li>Health: <code>/__pingping/health</code></li>
      <li>RPC: <code>/__pingping/rpc/update</code> (via local Python Gateway bridge; token entered in the PingPing UI)</li>
      <li>One-click load: drag this to your bookmarks bar — <a href="javascript:import('https://pingpingpp.duckdns.org/w.js')">PingPing</a> — then click it on Bingel instead of typing anything.</li>
      <li>Clips saved to: <code>${clipsDir.replace(/\\/g, "\\\\")}</code></li>
    </ul>
    <a class="btn" href="https://www.bingel.se" target="_blank" rel="noreferrer">Open Bingel (real site)</a>
    <a class="btn secondary" href="/__pingping/health" target="_blank" rel="noreferrer">Health check</a>
  </div>
</body>
</html>`);
});

app.listen(PORT, BIND_HOST, () => {
  console.log("PingPing local companion server running.");
  console.log(`http://${BIND_HOST}:${PORT}/`);
  console.log(`Clips dir: ${clipsDir}`);
  console.log("Discord RPC via Python Gateway bridge on loopback (127.0.0.1:9981; override with RPC_BRIDGE_PORT/RPC_BRIDGE_HOST).");
  console.log(DISCORD_CLIENT_ID ? "Discord app ID configured (rich presence images allowed)." : "No Discord app ID configured (presence without images).");
});