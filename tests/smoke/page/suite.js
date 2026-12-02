/* Browser side of the smoke test. run.mjs calls window.runSuite(cfg) through
 * Playwright; everything goes through the public @ffmpeg/ffmpeg API exactly
 * like a web page would use it. */
(function () {
  "use strict";

  const status = (s) => {
    const el = document.getElementById("status");
    if (el) el.textContent = s;
  };

  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("failed to load " + src));
      document.head.appendChild(s);
    });

  const toBase64 = (u8) => {
    let s = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(s);
  };

  const errText = (e) => (e && (e.stack || e.message)) || String(e);

  async function loadLibraries(cfg) {
    if (cfg.flavor === "umd") {
      await loadScript(cfg.ffmpegBase + "/umd/ffmpeg.js");
      await loadScript(cfg.utilBase + "/umd/index.js");
      return { FFmpeg: window.FFmpegWASM.FFmpeg, util: window.FFmpegUtil };
    }
    const ffmpegMod = await import(cfg.ffmpegBase + "/esm/index.js");
    const utilMod = await import(cfg.utilBase + "/esm/index.js");
    return { FFmpeg: ffmpegMod.FFmpeg, util: utilMod };
  }

  async function buildLoadConfig(cfg, util) {
    const abs = (p) => new URL(p, location.href).href;
    const out = {};
    const entries = [
      ["coreURL", cfg.coreURL, "text/javascript"],
      ["wasmURL", cfg.wasmURL, "application/wasm"],
      ["workerURL", cfg.workerURL, "text/javascript"],
    ];
    for (const [key, url, mime] of entries) {
      if (!url) continue;
      out[key] = cfg.blobURLs ? await util.toBlobURL(abs(url), mime) : abs(url);
    }
    return out;
  }

  window.runSuite = async function runSuite(cfg) {
    const result = {
      env: {
        userAgent: navigator.userAgent,
        crossOriginIsolated: self.crossOriginIsolated === true,
        sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
      },
      load: null,
      tests: [],
      info: {},
    };

    let logs = [];
    let progress = [];
    let ffmpeg;
    try {
      status("loading libraries");
      const { FFmpeg, util } = await loadLibraries(cfg);
      ffmpeg = new FFmpeg();
      ffmpeg.on("log", ({ type, message }) => logs.push({ type, message }));
      ffmpeg.on("progress", (p) => progress.push({ progress: p.progress, time: p.time }));

      const loadConfig = await buildLoadConfig(cfg, util);
      status("loading core");
      const t0 = performance.now();
      await ffmpeg.load(loadConfig);
      result.load = {
        ok: true,
        ms: Math.round(performance.now() - t0),
        config: Object.fromEntries(
          Object.entries(loadConfig).map(([k, v]) => [k, v.startsWith("blob:") ? "blob:(" + k + ")" : v])
        ),
      };

      status("writing inputs");
      for (const name of cfg.inputs) {
        await ffmpeg.writeFile(name, await util.fetchFile("/inputs/" + name));
      }

      for (const t of cfg.tests) {
        status("running " + t.id);
        logs = [];
        progress = [];
        const r = { id: t.id, rc: null, ok: false };
        const started = performance.now();
        try {
          const kind = t.kind || "exec";
          if (kind === "mount") {
            const blob = await (await fetch("/inputs/" + t.mount.input)).blob();
            const file = new File([blob], t.mount.as);
            await ffmpeg.createDir(t.mount.dir);
            await ffmpeg.mount("WORKERFS", { files: [file] }, t.mount.dir);
            try {
              r.listing = (await ffmpeg.listDir(t.mount.dir)).map((n) => n.name);
              r.rc = await ffmpeg.exec(t.args, cfg.timeoutMs);
            } finally {
              await ffmpeg.unmount(t.mount.dir);
              await ffmpeg.deleteDir(t.mount.dir);
            }
          } else if (kind === "ffprobe") {
            r.rc = await ffmpeg.ffprobe(t.args, cfg.timeoutMs);
          } else {
            r.rc = await ffmpeg.exec(t.args, cfg.timeoutMs);
          }
          if (t.output) {
            const data = await ffmpeg.readFile(t.output);
            r.size = data.length;
            r.data = toBase64(data);
            await ffmpeg.deleteFile(t.output);
          }
          if (t.textOutput) {
            r.text = await ffmpeg.readFile(t.textOutput, "utf8");
            await ffmpeg.deleteFile(t.textOutput);
          }
          r.ok = r.rc === 0;
        } catch (e) {
          r.error = errText(e);
        }
        r.ms = Math.round(performance.now() - started);
        r.logs = logs.map((l) => "[" + l.type + "] " + l.message);
        r.progress = progress.slice();
        result.tests.push(r);
      }

      if (cfg.info) {
        for (const [key, args] of Object.entries(cfg.info)) {
          status("info " + key);
          logs = [];
          let rc = null;
          let error;
          try {
            rc = await ffmpeg.exec(args, cfg.timeoutMs);
          } catch (e) {
            error = errText(e);
          }
          result.info[key] = {
            rc,
            error,
            stdout: logs.filter((l) => l.type === "stdout").map((l) => l.message).join("\n"),
            stderr: logs.filter((l) => l.type !== "stdout").map((l) => l.message).join("\n"),
          };
        }
      }
    } catch (e) {
      if (!result.load || !result.load.ok) {
        result.load = { ok: false, error: errText(e), logs: logs.map((l) => "[" + l.type + "] " + l.message) };
      } else {
        result.fatal = errText(e);
      }
    } finally {
      try {
        if (ffmpeg && ffmpeg.loaded) ffmpeg.terminate();
      } catch (e) {
        /* ignore */
      }
    }
    status("done");
    return result;
  };
})();
