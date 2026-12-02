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

  // A crash inside a pthread of the multi-thread core can leave a call
  // pending forever; treat that as a failure (the core is then reloaded).
  const withTimeout = (promise, ms, what) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(what + " did not finish within " + ms + " ms")), ms);
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        }
      );
    });

  async function loadLibraries(cfg) {
    // @ffmpeg/util is always taken from its ESM build: the UMD build of
    // @ffmpeg/util 0.12.2 throws "exports is not defined" in browsers.
    const utilMod = await import(cfg.utilBase + "/esm/index.js");
    if (cfg.flavor === "umd") {
      await loadScript(cfg.ffmpegBase + "/umd/ffmpeg.js");
      return { FFmpeg: window.FFmpegWASM.FFmpeg, util: utilMod };
    }
    const ffmpegMod = await import(cfg.ffmpegBase + "/esm/index.js");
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
    let FFmpegClass;
    let util;
    let loadConfig;

    // Create, load and fill a fresh FFmpeg instance. Called once, and again
    // after a test crashed the wasm instance (so one crash does not hide the
    // results of the remaining tests).
    async function start() {
      ffmpeg = new FFmpegClass();
      ffmpeg.on("log", ({ type, message }) => logs.push({ type, message }));
      ffmpeg.on("progress", (p) => progress.push({ progress: p.progress, time: p.time }));
      const t0 = performance.now();
      await withTimeout(ffmpeg.load(loadConfig), 120000, "load");
      const ms = Math.round(performance.now() - t0);
      for (const name of cfg.inputs) {
        await ffmpeg.writeFile(name, await util.fetchFile("/inputs/" + name));
      }
      return ms;
    }

    try {
      status("loading libraries");
      const libs = await loadLibraries(cfg);
      FFmpegClass = libs.FFmpeg;
      util = libs.util;
      loadConfig = await buildLoadConfig(cfg, util);

      status("loading core");
      const ms = await start();
      result.load = {
        ok: true,
        ms,
        config: Object.fromEntries(
          Object.entries(loadConfig).map(([k, v]) => [k, v.startsWith("blob:") ? "blob:(" + k + ")" : v])
        ),
      };
      result.restarts = 0;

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
              r.rc = await withTimeout(ffmpeg.exec(t.args, cfg.timeoutMs), cfg.timeoutMs + 15000, "exec");
            } finally {
              await ffmpeg.unmount(t.mount.dir);
              await ffmpeg.deleteDir(t.mount.dir);
            }
          } else if (kind === "ffprobe") {
            r.rc = await withTimeout(ffmpeg.ffprobe(t.args, cfg.timeoutMs), cfg.timeoutMs + 15000, "ffprobe");
          } else {
            r.rc = await withTimeout(ffmpeg.exec(t.args, cfg.timeoutMs), cfg.timeoutMs + 15000, "exec");
          }
          if (t.output && r.rc === 0) {
            const data = await ffmpeg.readFile(t.output);
            r.size = data.length;
            r.data = toBase64(data);
            await ffmpeg.deleteFile(t.output);
          }
          if (t.textOutput && r.rc === 0) {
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
        if (r.error) {
          status("restarting after crash in " + t.id);
          try {
            ffmpeg.terminate();
          } catch (e) {
            /* ignore */
          }
          result.restarts++;
          await start();
        }
      }

      if (cfg.info) {
        for (const [key, args] of Object.entries(cfg.info)) {
          status("info " + key);
          logs = [];
          let rc = null;
          let error;
          try {
            rc = await withTimeout(ffmpeg.exec(args, cfg.timeoutMs), cfg.timeoutMs + 15000, "exec");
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
