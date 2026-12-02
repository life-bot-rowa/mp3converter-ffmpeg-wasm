#!/usr/bin/env node
// Browser smoke test for the built cores.
//
//   node tests/smoke/run.mjs --core-dir release --inputs tests/smoke/inputs --out results [--only st-umd,mt-umd]
//
// Serves the release-named core files together with @ffmpeg/ffmpeg and
// @ffmpeg/util from node_modules, opens a page in headless Chromium
// (Playwright) and runs the cases from tests.mjs through the public
// @ffmpeg/ffmpeg API. Multi-thread runs use a server that sends
// COOP: same-origin + COEP: require-corp, so the page is crossOriginIsolated.
// Every produced file is checked with the host's native ffprobe.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./server.mjs";
import { INPUTS, TESTS, INFO_COMMANDS } from "./tests.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NODE_MODULES = path.join(HERE, "node_modules");

// ---------------------------------------------------------------------------
// arguments
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const CORE_DIR = path.resolve(arg("--core-dir", "release"));
const INPUT_DIR = path.resolve(arg("--inputs", path.join(HERE, "inputs")));
const OUT_DIR = path.resolve(arg("--out", "results"));
const ONLY = arg("--only", "") ? arg("--only").split(",") : null;
const RUN_TIMEOUT_MS = 20 * 60 * 1000;
const EXEC_TIMEOUT_MS = Number(arg("--exec-timeout", 180 * 1000));

const pkgVersion = (dir) => JSON.parse(fs.readFileSync(path.join(NODE_MODULES, dir, "package.json"), "utf8")).version;
const VERSIONS = {
  ffmpeg: pkgVersion("@ffmpeg/ffmpeg"),
  ffmpegOld: pkgVersion("ffmpeg-0.12.10"),
  util: pkgVersion("@ffmpeg/util"),
  playwright: pkgVersion("playwright"),
};
const has = (f) => fs.existsSync(path.join(CORE_DIR, f));
const pick = (...files) => files.find(has);

// ---------------------------------------------------------------------------
// runs
// ---------------------------------------------------------------------------
const RUNS = [
  {
    name: "st-umd",
    desc: `single-thread core (ffmpeg-core.js, UMD) + @ffmpeg/ffmpeg ${VERSIONS.ffmpeg} UMD (classic worker); only coreURL given, wasm URL derived; page NOT cross-origin isolated`,
    isolated: false, flavor: "umd", pkg: "ffmpeg", suite: "full", info: true,
    coreURL: "/core/ffmpeg-core.js",
    needs: ["ffmpeg-core.js", "ffmpeg-core.wasm"],
  },
  {
    name: "mt-umd",
    desc: `multi-thread core (ffmpeg-core-mt.js, UMD) + @ffmpeg/ffmpeg ${VERSIONS.ffmpeg} UMD; blob URLs via @ffmpeg/util toBlobURL; page crossOriginIsolated (COOP/COEP)`,
    isolated: true, mt: true, flavor: "umd", pkg: "ffmpeg", suite: "full", blobURLs: true,
    coreURL: "/core/ffmpeg-core-mt.js",
    wasmURL: "/core/ffmpeg-core-mt.wasm",
    workerURL: "/core/ffmpeg-core-mt.worker.js",
    needs: ["ffmpeg-core-mt.js", "ffmpeg-core-mt.wasm", "ffmpeg-core-mt.worker.js"],
  },
  {
    name: "st-esm",
    desc: `single-thread core (ffmpeg-core.esm.js, ES module) + @ffmpeg/ffmpeg ${VERSIONS.ffmpeg} ESM (module worker); direct URLs; page NOT cross-origin isolated`,
    isolated: false, flavor: "esm", pkg: "ffmpeg", suite: "full",
    coreURL: "/core/ffmpeg-core.esm.js",
    wasmURL: "/core/" + (pick("ffmpeg-core.esm.wasm", "ffmpeg-core.wasm") || "ffmpeg-core.wasm"),
    needs: ["ffmpeg-core.esm.js"],
  },
  {
    name: "mt-esm",
    desc: `multi-thread core (ffmpeg-core-mt.esm.js, ES module) + @ffmpeg/ffmpeg ${VERSIONS.ffmpeg} ESM; direct URLs; page crossOriginIsolated (COOP/COEP)`,
    isolated: true, mt: true, flavor: "esm", pkg: "ffmpeg", suite: "full",
    coreURL: "/core/ffmpeg-core-mt.esm.js",
    wasmURL: "/core/" + (pick("ffmpeg-core-mt.esm.wasm", "ffmpeg-core-mt.wasm") || "ffmpeg-core-mt.wasm"),
    workerURL: "/core/" + (pick("ffmpeg-core-mt.esm.worker.js", "ffmpeg-core-mt.worker.js") || "ffmpeg-core-mt.worker.js"),
    needs: ["ffmpeg-core-mt.esm.js"],
  },
  {
    name: "st-umd-ffmpeg-0.12.10",
    desc: `single-thread core (UMD) + @ffmpeg/ffmpeg ${VERSIONS.ffmpegOld} UMD (oldest 0.12.10 API, no ffprobe()); basic subset`,
    isolated: false, flavor: "umd", pkg: "ffmpeg-0.12.10", suite: "basic",
    coreURL: "/core/ffmpeg-core.js",
    needs: ["ffmpeg-core.js", "ffmpeg-core.wasm"],
  },
];

// ---------------------------------------------------------------------------
// verification with native ffprobe
// ---------------------------------------------------------------------------
function nativeProbe(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file], {
    encoding: "utf8",
  });
  return JSON.parse(out);
}

function checkStream(kind, streams, want, problems) {
  const s = streams.find((x) => x.codec_type === kind);
  if (!s) {
    problems.push(`no ${kind} stream`);
    return null;
  }
  for (const [k, v] of Object.entries(want)) {
    const got = k.split(".").reduce((o, p) => (o == null ? undefined : o[p]), s); // "disposition.attached_pic"
    if (String(got) !== String(v)) problems.push(`${kind}.${k}=${got} (want ${v})`);
  }
  return s;
}

function verify(test, r, runDir) {
  const problems = [];
  const facts = {};
  if (r.error) problems.push(`exception: ${r.error.split("\n")[0]}`);
  if (r.rc !== 0) problems.push(`exit code ${r.rc}`);

  if (test.output) {
    if (!r.data) {
      problems.push("no output file");
    } else {
      const file = path.join(runDir, `${test.id}${path.extname(test.output)}`);
      fs.writeFileSync(file, Buffer.from(r.data, "base64"));
      facts.bytes = r.size;
      try {
        const probe = nativeProbe(file);
        const fmt = probe.format || {};
        const streams = probe.streams || [];
        facts.format = fmt.format_name;
        facts.duration = fmt.duration;
        const e = test.expect || {};
        if (e.format && !String(fmt.format_name || "").split(",").includes(e.format)) {
          problems.push(`format_name=${fmt.format_name} (want ${e.format})`);
        }
        let a = null;
        if (e.audio) a = checkStream("audio", streams, e.audio, problems);
        if (a) {
          facts.audio = `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch${a.bit_rate ? " " + a.bit_rate + "bps" : ""}`;
        }
        if (e.video) {
          const v = checkStream("video", streams, e.video, problems);
          if (v) facts.video = `${v.codec_name} ${v.width}x${v.height}${v.disposition && v.disposition.attached_pic ? " attached_pic" : ""}`;
        }
        if (e.bitrate) {
          const br = Number((a && a.bit_rate) || fmt.bit_rate);
          if (!(br >= e.bitrate[0] && br <= e.bitrate[1])) problems.push(`bit_rate=${br} (want ${e.bitrate.join("..")})`);
        }
        if (e.brand) {
          const b = String((fmt.tags && fmt.tags.major_brand) || "").trim();
          if (b !== e.brand) problems.push(`major_brand=${b} (want ${e.brand})`);
        }
        if (e.minDuration && !(Number(fmt.duration) >= e.minDuration)) {
          problems.push(`duration=${fmt.duration} (want >= ${e.minDuration})`);
        }
      } catch (err) {
        problems.push(`native ffprobe failed: ${String(err.message).split("\n")[0]}`);
      }
    }
  }

  if (test.textOutput) {
    if (typeof r.text !== "string") {
      problems.push("no text output");
    } else {
      fs.writeFileSync(path.join(runDir, `${test.id}.json`), r.text);
      try {
        const j = JSON.parse(r.text);
        const streams = j.streams || [];
        const want = test.expectJson || {};
        const a = streams.find((s) => s.codec_type === "audio");
        const v = streams.find((s) => s.codec_type === "video");
        facts.ffprobe = `format=${j.format && j.format.format_name} streams=${streams
          .map((s) => s.codec_type + ":" + s.codec_name + (s.width ? ` ${s.width}x${s.height}` : "") + (s.disposition && s.disposition.attached_pic ? " attached_pic" : ""))
          .join(",")}`;
        if (want.audioCodec && (!a || a.codec_name !== want.audioCodec)) problems.push(`audio codec ${a && a.codec_name} (want ${want.audioCodec})`);
        if (want.videoCodec && (!v || v.codec_name !== want.videoCodec)) problems.push(`video codec ${v && v.codec_name} (want ${want.videoCodec})`);
        if (want.videoWidth && !(v && v.width === want.videoWidth && v.height === want.videoHeight)) {
          problems.push(`video size ${v && v.width}x${v && v.height} (want ${want.videoWidth}x${want.videoHeight})`);
        }
        if (want.attachedPic && !(v && v.disposition && v.disposition.attached_pic === 1)) problems.push("video stream is not attached_pic");
        if (want.formatName && !(j.format && String(j.format.format_name).split(",").includes(want.formatName))) {
          problems.push(`format ${j.format && j.format.format_name} (want ${want.formatName})`);
        }
      } catch (err) {
        problems.push(`ffprobe output is not valid JSON: ${err.message}`);
      }
    }
  }

  if (test.log) {
    const text = (r.logs || []).join("\n");
    for (const needle of test.log) if (!text.includes(needle)) problems.push(`log lacks ${JSON.stringify(needle)}`);
  }

  if (test.progress) {
    const p = r.progress || [];
    facts.progressEvents = p.length;
    const last = p.length ? p[p.length - 1].progress : null;
    facts.lastProgress = last;
    if (p.length < 1) problems.push("no progress events");
    else if (!(last >= 0.95)) problems.push(`last progress ${last} (want >= 0.95)`);
  }

  return { pass: problems.length === 0, problems, facts };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const f of INPUTS) {
    if (!fs.existsSync(path.join(INPUT_DIR, f))) throw new Error(`missing input ${f} in ${INPUT_DIR}`);
  }

  const mounts = {
    "/": path.join(HERE, "page"),
    "/core/": CORE_DIR,
    "/inputs/": INPUT_DIR,
    "/vendor/ffmpeg/": path.join(NODE_MODULES, "@ffmpeg/ffmpeg/dist"),
    "/vendor/ffmpeg-0.12.10/": path.join(NODE_MODULES, "ffmpeg-0.12.10/dist"),
    "/vendor/util/": path.join(NODE_MODULES, "@ffmpeg/util/dist"),
  };
  const plain = await startServer({ mounts, isolated: false });
  const isolated = await startServer({ mounts, isolated: true });
  // PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's Chromium (local runs)
  const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });

  const summary = { versions: VERSIONS, chromium: browser.version(), runs: [] };
  let failures = 0;

  try {
    for (const run of RUNS) {
      if (ONLY && !ONLY.includes(run.name)) continue;
      const missing = run.needs.filter((f) => !has(f));
      if (missing.length) {
        console.log(`\n### ${run.name}: SKIPPED (missing ${missing.join(", ")})`);
        summary.runs.push({ name: run.name, desc: run.desc, skipped: `missing ${missing.join(", ")}` });
        continue;
      }
      console.log(`\n### ${run.name}: ${run.desc}`);
      const runDir = path.join(OUT_DIR, run.name);
      fs.mkdirSync(runDir, { recursive: true });

      const tests = TESTS.filter((t) => t.suites.includes(run.suite));
      const cfg = {
        flavor: run.flavor,
        ffmpegBase: `/vendor/${run.pkg}`,
        utilBase: "/vendor/util",
        coreURL: run.coreURL,
        wasmURL: run.wasmURL,
        workerURL: run.workerURL,
        blobURLs: !!run.blobURLs,
        inputs: [...new Set(tests.flatMap((t) => t.args.filter((a) => INPUTS.includes(a))).concat(["in.wav"]))],
        tests: tests.map(({ id, kind, args, output, textOutput, mount }) => ({ id, kind, args, output, textOutput, mount })),
        info: run.info ? INFO_COMMANDS : null,
        timeoutMs: EXEC_TIMEOUT_MS,
      };

      const context = await browser.newContext();
      const page = await context.newPage();
      const consoleLines = [];
      page.on("console", (m) => consoleLines.push(`[console.${m.type()}] ${m.text()}`));
      page.on("pageerror", (e) => consoleLines.push(`[pageerror] ${e.message}`));
      page.on("crash", () => consoleLines.push("[crash] page crashed"));

      const base = run.isolated ? isolated.url : plain.url;
      let result;
      const started = Date.now();
      try {
        await page.goto(`${base}/index.html`);
        result = await Promise.race([
          page.evaluate((c) => window.runSuite(c), cfg),
          new Promise((_, rej) => setTimeout(() => rej(new Error(`run timed out after ${RUN_TIMEOUT_MS / 1000}s`)), RUN_TIMEOUT_MS)),
        ]);
      } catch (e) {
        result = { load: { ok: false, error: String(e && e.message) }, tests: [], env: {} };
      }
      const seconds = Math.round((Date.now() - started) / 1000);
      fs.writeFileSync(path.join(runDir, "console.log"), consoleLines.join("\n"));
      await context.close();

      const runSummary = { name: run.name, desc: run.desc, env: result.env, load: result.load, restarts: result.restarts || 0, seconds, tests: [] };
      if (run.mt && !(result.env && result.env.crossOriginIsolated)) {
        runSummary.envProblem = "page is not crossOriginIsolated";
        failures++;
        console.log("  FAIL environment: page is not crossOriginIsolated");
      }
      if (!result.load || !result.load.ok) {
        failures++;
        console.log(`  FAIL load: ${result.load && result.load.error}`);
        if (result.load && result.load.logs) console.log(result.load.logs.slice(-40).join("\n"));
        console.log(consoleLines.slice(-40).join("\n"));
      } else {
        console.log(`  core loaded in ${result.load.ms} ms (crossOriginIsolated=${result.env.crossOriginIsolated})`);
        if (result.restarts) console.log(`  note: the core crashed and was reloaded ${result.restarts} time(s)`);
      }
      if (result.fatal) {
        failures++;
        runSummary.fatal = result.fatal;
        console.log(`  FATAL: ${result.fatal}`);
      }

      for (const test of tests) {
        const r = (result.tests || []).find((x) => x.id === test.id);
        let v;
        if (!r) v = { pass: false, problems: ["not run"], facts: {} };
        else v = verify(test, r, runDir);
        if (!v.pass) failures++;
        const line = `  ${v.pass ? "PASS" : "FAIL"} ${test.required ? "[required] " : ""}${test.id}` +
          (r ? ` (${r.ms} ms)` : "") + (v.pass ? "" : ` -> ${v.problems.join("; ")}`);
        console.log(line);
        if (!v.pass && r && r.logs) console.log(r.logs.slice(-25).map((l) => "      " + l).join("\n"));
        runSummary.tests.push({ id: test.id, required: !!test.required, pass: v.pass, problems: v.problems, facts: v.facts, ms: r && r.ms });
        if (r) {
          fs.writeFileSync(path.join(runDir, `${test.id}.log`), [`args: ${JSON.stringify(test.args)}`, `rc: ${r.rc}`, ...(r.logs || [])].join("\n"));
        }
      }

      if (result.info) {
        const infoDir = path.join(OUT_DIR, "info");
        fs.mkdirSync(infoDir, { recursive: true });
        for (const [k, v] of Object.entries(result.info)) {
          fs.writeFileSync(path.join(infoDir, `${k}.txt`), v.stdout || v.stderr || "");
          if (v.rc !== 0) console.log(`  note: info command ${k} returned ${v.rc} ${v.error || ""}`);
        }
      }
      summary.runs.push(runSummary);
    }
  } finally {
    await browser.close();
    await plain.close();
    await isolated.close();
  }

  fs.writeFileSync(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, "summary.md"), toMarkdown(summary));
  console.log(`\n${failures === 0 ? "ALL PASSED" : failures + " FAILURE(S)"}`);
  process.exit(failures === 0 ? 0 : 1);
}

function toMarkdown(summary) {
  const lines = [];
  lines.push("## Smoke test");
  lines.push("");
  lines.push(`@ffmpeg/ffmpeg ${summary.versions.ffmpeg} (and ${summary.versions.ffmpegOld} for the compatibility run), @ffmpeg/util ${summary.versions.util}, Playwright ${summary.versions.playwright}, Chromium ${summary.chromium}`);
  for (const run of summary.runs) {
    lines.push("");
    lines.push(`### ${run.name}`);
    lines.push("");
    lines.push(run.desc);
    lines.push("");
    if (run.skipped) {
      lines.push(`SKIPPED: ${run.skipped}`);
      continue;
    }
    const iso = run.env && run.env.crossOriginIsolated;
    lines.push(`load: ${run.load && run.load.ok ? `ok (${run.load.ms} ms)` : `FAILED ${run.load && run.load.error}`}, crossOriginIsolated: ${iso}, total ${run.seconds}s${run.restarts ? `, core reloaded after ${run.restarts} crash(es)` : ""}${run.envProblem ? `, PROBLEM: ${run.envProblem}` : ""}`);
    lines.push("");
    lines.push("| result | test | details |");
    lines.push("|---|---|---|");
    for (const t of run.tests) {
      const details = t.pass ? Object.entries(t.facts).map(([k, v]) => `${k}: ${v}`).join(", ") : t.problems.join("; ");
      lines.push(`| ${t.pass ? "PASS" : "**FAIL**"} | ${t.required ? "**" + t.id + "** (required)" : t.id} | ${details.replace(/\|/g, "\\|")} |`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
