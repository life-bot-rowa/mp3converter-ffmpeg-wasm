#!/usr/bin/env node
// Regenerates tests/smoke/fixtures/in.amr (see fixtures/README.md).
//
// Stock Ubuntu ffmpeg has no AMR-NB encoder, so the AMR input of the smoke
// test is a committed fixture. It was produced with this script: the
// synthetic tone in.wav from make-inputs.sh, encoded by the single-thread
// core of this repository in headless Chromium:
//   -i in.wav -ar 8000 -ac 1 -c:a libopencore_amrnb -b:a 12.2k in.amr
//
//   node tests/smoke/make-amr-fixture.mjs --core-dir release --inputs tests/smoke/inputs
//   (PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's Chromium)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./server.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, def) => (argv.indexOf(name) >= 0 ? argv[argv.indexOf(name) + 1] : def);
const CORE_DIR = path.resolve(arg("--core-dir", "release"));
const INPUT_DIR = path.resolve(arg("--inputs", path.join(HERE, "inputs")));
const OUT = path.join(HERE, "fixtures", "in.amr");

const server = await startServer({
  isolated: false,
  mounts: {
    "/": path.join(HERE, "page"),
    "/core/": CORE_DIR,
    "/inputs/": INPUT_DIR,
    "/vendor/ffmpeg/": path.join(HERE, "node_modules/@ffmpeg/ffmpeg/dist"),
    "/vendor/util/": path.join(HERE, "node_modules/@ffmpeg/util/dist"),
  },
});
const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  await page.goto(`${server.url}/index.html`);
  const result = await page.evaluate((c) => window.runSuite(c), {
    flavor: "umd",
    ffmpegBase: "/vendor/ffmpeg",
    utilBase: "/vendor/util",
    coreURL: "/core/ffmpeg-core.js",
    inputs: ["in.wav"],
    tests: [{
      id: "amr-fixture",
      args: ["-i", "in.wav", "-ar", "8000", "-ac", "1", "-c:a", "libopencore_amrnb", "-b:a", "12.2k",
        "-map_metadata", "-1", "-fflags", "+bitexact", "in.amr"],
      output: "in.amr",
    }],
    timeoutMs: 60000,
  });
  const r = result.tests[0];
  if (!r || r.rc !== 0 || !r.data) throw new Error(`encoding failed: ${JSON.stringify(r && { rc: r.rc, error: r.error, logs: r.logs.slice(-10) })}`);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(r.data, "base64"));
  console.log(`wrote ${OUT} (${r.size} bytes)`);
} finally {
  await browser.close();
  await server.close();
}
