/**
 * modules/clip-buffer.js
 * Rolling screen/tab capture buffer (last N seconds) using getDisplayMedia + MediaRecorder.
 * Saves via companion server when available, else browser download fallback.
 */

function pickMimeType() {
  // Prefer lighter codecs first (vp9 can be too heavy on school laptops)
  const candidates = [
    "video/webm;codecs=vp8",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp9,opus",
    "video/mp4"
  ];
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
  for (const c of candidates) {
    try { if (MediaRecorder.isTypeSupported(c)) return c; } catch {}
  }
  return "";
}

function extFromMime(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.includes("mp4")) return "mp4";
  return "webm";
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  (document.body || document.documentElement).appendChild(a);
  a.click();
  setTimeout(() => { try { a.remove(); } catch {} try { URL.revokeObjectURL(url); } catch {} }, 1500);
}

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

export function createClipBuffer({ getSeconds, getFps, onStatus } = {}) {
  let stream = null;
  let recorder = null;
  let chunks = []; // {t:number, blob:Blob} current valid segment (includes header as first chunk)
  let segmentStartedAt = 0;
  let stopping = false;
  let lastError = "";
  let mimeType = "";
  let restartTimer = null;

  function statusText() { return lastError ? `Clip buffer error: ${lastError}` : ""; }
  function isActive() { return !!(stream && recorder && recorder.state !== "inactive"); }

  function getMaxSeconds() {
    const n = Number(getSeconds ? getSeconds() : 30);
    if (!Number.isFinite(n)) return 30;
    return Math.max(5, Math.min(120, Math.round(n)));
  }
  function getTargetFps() {
    const n = Number(getFps ? getFps() : 12);
    if (!Number.isFinite(n)) return 12;
    return Math.max(5, Math.min(30, Math.round(n)));
  }

  function prune() {
    // Do NOT drop middle chunks; dropping breaks WebM (missing header/timestamp continuity).
    // We limit size by restarting the recorder on a timer/window.
    const hardMax = getMaxSeconds() + 10;
    if (chunks.length > hardMax) {
      // If somehow too large, keep the whole segment anyway (prefer valid file over strict size).
    }
  }

  function clearChunks() { chunks = []; }

  async function start() {
    lastError = "";
    if (isActive()) return { ok: true, already: true };
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
      lastError = "getDisplayMedia not supported";
      onStatus?.(lastError);
      return { ok: false, error: lastError };
    }
    if (typeof MediaRecorder === "undefined") {
      lastError = "MediaRecorder not supported";
      onStatus?.(lastError);
      return { ok: false, error: lastError };
    }
    try {
      // Low-impact defaults for school laptops / weak hardware
      const fps = getTargetFps();
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: fps, max: fps },
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 }
        },
        audio: false
      });
    } catch (e) {
      lastError = String(e?.message || e);
      onStatus?.("Clip buffer not started: " + lastError);
      return { ok: false, error: lastError };
    }

    mimeType = pickMimeType();
    clearChunks();
    segmentStartedAt = Date.now();

    function makeRecorder() {
      const opts = {};
      if (mimeType) opts.mimeType = mimeType;
      // Low bitrate to reduce lag on weak hardware
      opts.videoBitsPerSecond = 900000; // ~0.9 Mbps
      opts.bitsPerSecond = 900000;
      try {
        return new MediaRecorder(stream, opts);
      } catch (e) {
        return new MediaRecorder(stream);
      }
    }

    function attachRecorder(rec) {
      rec.ondataavailable = (ev) => {
        try {
          const b = ev?.data;
          if (b && b.size > 0) {
            chunks.push({ t: Date.now(), blob: b });
          }
        } catch {}
      };
      rec.onerror = (ev) => {
        lastError = String(ev?.error?.message || ev?.error || "Recorder error");
        onStatus?.("Clip buffer error: " + lastError);
      };
      rec.onstop = () => {
        if (!stopping) {
          // stopped for segment rotation or unexpected stop
        }
      };
    }

    async function startNewSegment() {
      // Start a fresh recorder segment so the file has a valid header and stays near the last N seconds.
      try {
        if (recorder && recorder.state !== "inactive") {
          const old = recorder;
          await new Promise((resolve) => {
            try { old.addEventListener("stop", resolve, { once: true }); old.stop(); } catch { resolve(); }
          });
        }
      } catch {}
      if (!stream) return false;
      chunks = [];
      segmentStartedAt = Date.now();
      try {
        recorder = makeRecorder();
        attachRecorder(recorder);
        recorder.start(1000);
        return true;
      } catch (e) {
        lastError = String(e?.message || e);
        onStatus?.("Clip recorder restart failed: " + lastError);
        return false;
      }
    }

    // Stop buffer if user stops sharing
    try {
      const vTrack = stream.getVideoTracks?.()[0];
      if (vTrack) vTrack.addEventListener("ended", () => {
        lastError = "Screen share ended";
        try { clearInterval(restartTimer); } catch {}
        restartTimer = null;
        try { if (recorder && recorder.state !== "inactive") recorder.stop(); } catch {}
        try { stream?.getTracks?.().forEach(t => t.stop()); } catch {}
        recorder = null; stream = null;
        onStatus?.("Clip buffer stopped (screen share ended).");
      }, { once: true });
    } catch {}

    try {
      recorder = makeRecorder();
      attachRecorder(recorder);
      recorder.start(1000); // 1s chunks
      // Restart segment periodically so saved clip is valid and ~last N seconds
      try { clearInterval(restartTimer); } catch {}
      restartTimer = setInterval(() => {
        if (!stream || !recorder) return;
        // rotate segment to keep file valid and bounded
        startNewSegment().catch(() => {});
      }, getMaxSeconds() * 1000);
      try { restartTimer.unref?.(); } catch {}
      onStatus?.("Clip buffer active (last ~" + getMaxSeconds() + "s, low-impact).");
      return { ok: true, mimeType: recorder.mimeType || mimeType };
    } catch (e) {
      lastError = String(e?.message || e);
      try { stream.getTracks().forEach(t => t.stop()); } catch {}
      stream = null; recorder = null;
      onStatus?.("Clip recorder start failed: " + lastError);
      return { ok: false, error: lastError };
    }
  }

  async function stop() {
    stopping = true;
    try { clearInterval(restartTimer); } catch {}
    restartTimer = null;
    try {
      if (recorder && recorder.state !== "inactive") {
        await new Promise((resolve) => {
          try {
            recorder.addEventListener("stop", resolve, { once: true });
            recorder.stop();
          } catch { resolve(); }
        });
      }
    } catch {}
    try { stream?.getTracks?.().forEach(t => t.stop()); } catch {}
    recorder = null;
    stream = null;
    stopping = false;
    clearChunks();
    onStatus?.("Clip buffer off.");
    return { ok: true };
  }

  function getBufferedBlob() {
    if (!chunks.length) return null;
    const parts = chunks.map(c => c.blob).filter(Boolean);
    if (!parts.length) return null;
    const type = (parts[0] && parts[0].type) || recorder?.mimeType || mimeType || "video/webm";
    try {
      return { blob: new Blob(parts, { type }), mimeType: type, ext: extFromMime(type), seconds: getMaxSeconds(), chunks: parts.length };
    } catch {
      return null;
    }
  }

  async function save({ companion, saveToServer = false } = {}) {
    if (!isActive()) {
      // Allow saving if we somehow still have chunks? usually no.
      lastError = "Clip buffer is not active";
      return { ok: false, error: lastError };
    }
    const built = getBufferedBlob();
    if (!built || !built.blob || built.blob.size === 0) {
      lastError = "No clip data buffered yet";
      return { ok: false, error: lastError };
    }
    const fileName = `pingping-clip-${nowStamp()}.${built.ext}`;
    // Save to companion server folder only when explicitly enabled
    if (saveToServer && companion && typeof companion.saveClip === "function") {
      try {
        const r = await companion.saveClip(built.blob, built.ext);
        if (r && r.ok && r.body && r.body.ok) {
          onStatus?.("Clip saved to server folder: " + (r.body.fileName || fileName));
          return { ok: true, via: "companion", fileName: r.body.fileName || fileName, bytes: built.blob.size, path: r.body.path };
        }
      } catch {}
      // if server save fails, fall back to download
      onStatus?.("Server save failed, downloading instead...");
    }

    // Default: browser download
    try {
      downloadBlob(built.blob, fileName);
      onStatus?.("Clip downloaded: " + fileName);
      return { ok: true, via: "download", fileName, bytes: built.blob.size };
    } catch (e) {
      lastError = String(e?.message || e);
      return { ok: false, error: lastError };
    }
  }

  function getState() {
    return {
      active: isActive(),
      mimeType: recorder?.mimeType || mimeType || "",
      chunks: chunks.length,
      bufferedSecondsApprox: Math.min(getMaxSeconds(), chunks.length),
      lastError
    };
  }

  return { start, stop, save, getBufferedBlob, getState, isActive };
}
