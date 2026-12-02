# mp3converter-ffmpeg-wasm

An **LGPL-only, audio-focused build of the [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) core**
(the `ffmpeg-core.js` / `ffmpeg-core.wasm` files that
[`@ffmpeg/ffmpeg`](https://www.npmjs.com/package/@ffmpeg/ffmpeg) 0.12.x loads), used by the
in-browser audio converter at mp3converter.pro.

This repository is the *corresponding source* of the binaries published in its
[GitHub Releases](../../releases): the Dockerfile and build scripts, the fftools patch, the JS
bindings, the pinned list of upstream source archives (with SHA-256) and the license texts.
Every release is built from its tag by GitHub Actions and also carries
`third-party-sources.tar` with the exact upstream archives that went into it.

* License of the built core: **LGPL-3.0-or-later**. FFmpeg is configured with `--enable-version3`
  (needed for opencore-amr, Apache-2.0) and **without** `--enable-gpl` and `--enable-nonfree`.
* API: identical to the official `@ffmpeg/core` / `@ffmpeg/core-mt` 0.12.10 (same exported
  functions, same `createFFmpegCore` factory, `exec`, `ffprobe`, logger and progress callbacks,
  timeouts, `FS` with `MEMFS` and `WORKERFS`). Works with `@ffmpeg/ffmpeg` 0.12.10 and later;
  `ffmpeg.ffprobe()` needs `@ffmpeg/ffmpeg` 0.12.12 or later (it was added to that package then).
* Two small fixes on top of the upstream fftools glue
  ([`patches/0002-...`](patches/0002-fftools-fresh-log-level-and-ffprobe-exit-code.patch)):
  every `exec()`/`ffprobe()` call starts with the default log level (a `-v error` or
  `-hide_banner` of an earlier call no longer leaks into later calls), and `ffprobe()` now returns
  0 on success / 1 on failure (upstream always returned -1).
* Two variants: **single-thread** (`ffmpeg-core`) and **multi-thread** (`ffmpeg-core-mt`, needs a
  `crossOriginIsolated` page: `Cross-Origin-Opener-Policy: same-origin` +
  `Cross-Origin-Embedder-Policy: require-corp`).

## Components

| component | version | license | used for |
|---|---|---|---|
| [FFmpeg](https://ffmpeg.org/) | 5.1.4 | LGPL-2.1-or-later (combined work: LGPL-3.0-or-later) | libavcodec, libavformat, libavfilter, libavutil, libswresample, libswscale, libavdevice, fftools (`ffmpeg`, `ffprobe`) |
| [LAME](https://lame.sourceforge.io/) | 3.100 | LGPL-2.0-or-later | `libmp3lame` MP3 encoder |
| [libogg](https://xiph.org/ogg/) | 1.3.6 | BSD-3-Clause | Ogg (for libvorbis) |
| [libvorbis](https://xiph.org/vorbis/) | 1.3.7 | BSD-3-Clause | `libvorbis` encoder/decoder |
| [Opus](https://opus-codec.org/) | 1.5.2 | BSD-3-Clause | `libopus` encoder/decoder |
| [opencore-amr](https://sourceforge.net/projects/opencore-amr/) | 0.1.6 | Apache-2.0 | `libopencore_amrnb` encoder/decoder, `libopencore_amrwb` decoder |
| [zlib](https://zlib.net/) | 1.3.2 | Zlib | `png` decoder (cover art), zlib-compressed data in containers (e.g. compressed MOV headers) |
| [Emscripten](https://emscripten.org/) (`emscripten/emsdk:3.1.40` image) | 3.1.40 | MIT / NCSA | toolchain, JS runtime glue, libc |
| [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) build system, JS bindings, fftools glue | main @ `f876f90` | MIT (fftools patch: FFmpeg's LGPL) | `src/bind/`, Dockerfile/scripts structure, `patches/` |

The FFmpeg version is the one upstream ffmpeg.wasm pins (`n5.1.4`), because the fftools glue is
version-specific. The libraries use their current stable upstream releases (upstream ffmpeg.wasm
pins older ones, e.g. zlib 1.2.11 and libvorbis 1.3.3). All archives are listed with SHA-256 in
[`build/sources.txt`](build/sources.txt) and verified before use.

Everything upstream ffmpeg.wasm adds for video (x264, x265, libvpx, theora, libwebp, freetype,
fribidi, harfbuzz, libass, zimg, SDL2) is **not** built.

## What is enabled

* **Encoders (exactly these):** `libmp3lame`, `aac`, `pcm_s16le`, `pcm_s24le`, `pcm_s16be`,
  `pcm_s24be`, `flac`, `libvorbis`, `libopus`, `wmav2`, `libopencore_amrnb`. No video encoders.
* **Decoders (196):** every native audio decoder of FFmpeg 5.1.4 (190: audio, PCM, DPCM and
  ADPCM sections of `libavcodec/allcodecs.c`), plus `libopencore_amrnb`, `libopencore_amrwb`,
  `libopus`, `libvorbis`, plus exactly two image decoders for cover art: `mjpeg` and `png` (native
  FFmpeg, LGPL; `png` uses zlib). FFmpeg has to decode an attached picture once to learn its
  width/height; without these, copying or attaching a JPEG/PNG cover fails with "dimensions not
  set". No other video, image or subtitle decoders.
* **Demuxers, muxers, parsers, bitstream filters:** FFmpeg defaults (all of them), minus the
  network-only ones that `--disable-network` removes (RTSP, RTP, SAP, ...). Reading MP4/MOV with
  H.264 or HEVC video works (demux + stream copy only).
* **Filters:** every audio filter, audio source/sink and audio-to-video multimedia filter of
  FFmpeg 5.1.4 (incl. `aresample`, `aformat`, `atempo`, `asetrate`, `afade`, `acrossfade`,
  `concat`, `anullsrc`, `silencedetect`, `loudnorm`, `volume`, `astats`, `pan`, `amerge`,
  `aevalsrc`, `apad`, `atrim`, `ebur128`, `amovie`), except `ladspa`, `lv2`, `rubberband`, `bs2b`,
  `azmq`, `asr`, `sofalizer` and `flite`, which need external libraries. No video filters.
* **Protocols:** `file`, `pipe`.

Because there are no video encoders, a command that writes a file from an input that has a video
or cover-art stream must drop it (`-vn` / `-map 0:a`) or copy it (`-c:v copy`); otherwise ffmpeg
stops with "Automatic encoder selection failed". Cover art is kept or added with stream copy, e.g.
`-i in.mp3 -i cover.jpg -map 0:a -map 1:v -c copy -disposition:v:0 attached_pic -id3v2_version 3 out.mp3`
(MP3/ID3v2, M4A/`-f ipod` covr atom and FLAC picture blocks are covered by the smoke test, with
JPEG and PNG covers).

`build/ffmpeg.sh` fails the build if the configuration ever contains `CONFIG_GPL 1`,
`CONFIG_NONFREE 1`, libpostproc, any encoder outside the list above, any decoder outside the
lists above (i.e. any non-audio decoder other than `mjpeg`/`png`), or lacks one of the required
decoders, filters, muxers or demuxers.

## Configure flags

All flags are in [`build/ffmpeg.sh`](build/ffmpeg.sh) (the long lists are kept there as bash
arrays). The exact expanded flag list of every release, one flag per line, is in its
`BUILD-INFO.txt`. In short:

```
--target-os=none --arch=x86_32 --enable-cross-compile --disable-asm --disable-stripping
--disable-programs --disable-doc --disable-debug --disable-runtime-cpudetect --disable-autodetect
--nm=emnm --ar=emar --ranlib=emranlib --cc=emcc --cxx=em++ --objcc=emcc --dep-cc=emcc
--extra-cflags="$CFLAGS" --extra-cxxflags="$CXXFLAGS" --pkg-config-flags=--static
[single-thread only:] --disable-pthreads --disable-w32threads --disable-os2threads
--enable-version3
--enable-libmp3lame --enable-libvorbis --enable-libopus
--enable-libopencore-amrnb --enable-libopencore-amrwb --enable-zlib
--disable-network --disable-protocols --enable-protocol=file,pipe
--disable-encoders --enable-encoder=libmp3lame,aac,pcm_s16le,pcm_s24le,pcm_s16be,pcm_s24be,flac,libvorbis,libopus,wmav2,libopencore_amrnb
--disable-decoders --enable-decoder=<190 native audio decoders>,libopencore_amrnb,libopencore_amrwb,libopus,libvorbis,mjpeg,png
--disable-filters  --enable-filter=<all audio filters/sources/sinks + audio->video filters + amovie>
```

Compiler flags: `-O3 -msimd128` (WebAssembly SIMD, as upstream), plus
`-sUSE_PTHREADS -pthread` for the multi-thread core. Link flags are upstream's
(`build/ffmpeg-wasm.sh`): `-sMODULARIZE -sEXPORT_NAME=createFFmpegCore -sENVIRONMENT=worker
-sWASM_BIGINT -sSTACK_SIZE=5MB -lworkerfs.js --pre-js src/bind/ffmpeg/bind.js`, single-thread
`-sINITIAL_MEMORY=32MB -sALLOW_MEMORY_GROWTH`, multi-thread `-sINITIAL_MEMORY=1024MB
-sPTHREAD_POOL_SIZE=32`. Differences from upstream: no `-lpostproc` (GPL, not built) and no
`-sUSE_SDL=2` (only ffplay uses SDL).

## Release assets

| file | what |
|---|---|
| `ffmpeg-core.js`, `ffmpeg-core.wasm` | single-thread core (UMD JS; for the UMD build of `@ffmpeg/ffmpeg`, classic worker) |
| `ffmpeg-core-mt.js`, `ffmpeg-core-mt.wasm`, `ffmpeg-core-mt.worker.js` | multi-thread core (UMD JS) |
| `ffmpeg-core.esm.js`, `ffmpeg-core-mt.esm.js` (+ `ffmpeg-core-mt.esm.worker.js` when it differs) | the same cores built with `-sEXPORT_ES6`, for the ES-module build of `@ffmpeg/ffmpeg` (module worker); they use the same `.wasm` files (checked to be byte-identical at build time) |
| `BUILD-INFO.txt` | versions, configure flags, enabled-component lists (`-encoders`, `-decoders`, `-muxers`, `-demuxers`, `-filters`, ...), asset sizes/hashes, smoke-test results |
| `SHA256SUMS` | checksums of all assets |
| `THIRD-PARTY-NOTICES.txt` | NOTICE + all license texts, ready to be served next to the core |
| `third-party-sources.tar` | the exact upstream source archives used by the build |

## Usage with @ffmpeg/ffmpeg

```js
import { FFmpeg } from "@ffmpeg/ffmpeg";          // or the UMD build: FFmpegWASM.FFmpeg
const ffmpeg = new FFmpeg();
ffmpeg.on("progress", ({ progress }) => console.log(progress));

// single thread, UMD @ffmpeg/ffmpeg build:
await ffmpeg.load({ coreURL: "/ffmpeg/ffmpeg-core.js", wasmURL: "/ffmpeg/ffmpeg-core.wasm" });

// multi thread (only when self.crossOriginIsolated === true):
await ffmpeg.load({
  coreURL: "/ffmpeg/ffmpeg-core-mt.js",
  wasmURL: "/ffmpeg/ffmpeg-core-mt.wasm",
  workerURL: "/ffmpeg/ffmpeg-core-mt.worker.js",
});

// ES-module build of @ffmpeg/ffmpeg (module worker): use the *.esm.js cores and pass wasmURL
await ffmpeg.load({ coreURL: "/ffmpeg/ffmpeg-core.esm.js", wasmURL: "/ffmpeg/ffmpeg-core.wasm" });

await ffmpeg.writeFile("in.wav", data);
await ffmpeg.exec(["-i", "in.wav", "-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"]);
await ffmpeg.ffprobe(["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "in.wav", "-o", "probe.json"]);
```

When the files are served from another origin, wrap the URLs with `toBlobURL` from
`@ffmpeg/util`, as in the upstream documentation.

## Building

### Locally

Requires Docker with buildx (BuildKit). The first build takes a while; library stages are cached.

```sh
make st        # single-thread core -> out/st/dist/{umd,esm,info}
make mt        # multi-thread core  -> out/mt/dist/{umd,esm,info}
make release   # flat, release-named files -> release/
make test      # browser smoke test against release/ (needs node >= 20 and a native ffmpeg/ffprobe)
```

Equivalent plain Docker commands:

```sh
docker buildx build --build-arg FFMPEG_ST=yes -o out/st .
docker buildx build --build-arg FFMPEG_MT=yes -o out/mt .
```

### In CI

[`.github/workflows/build.yml`](.github/workflows/build.yml) runs on every push and pull request:

1. **build (st)** and **build (mt)**: `docker buildx` with the same Dockerfile (layer cache in the
   GitHub Actions cache), uploads `out/<variant>/dist`.
2. **smoke-test**: collects the release-named files, generates small test inputs with the stock
   Ubuntu `ffmpeg` (the AMR-NB input is a committed fixture, see
   [`tests/smoke/fixtures/README.md`](tests/smoke/fixtures/README.md)), and runs [`tests/smoke/run.mjs`](tests/smoke/run.mjs): headless Chromium
   (Playwright) loads the cores through `@ffmpeg/ffmpeg` 0.12.15 + `@ffmpeg/util` 0.12.2 and runs
   the conversions in [`tests/smoke/tests.mjs`](tests/smoke/tests.mjs) (WAV→MP3 192k, MP3→OGG
   Vorbis, M4A→WAV, OGG→Opus, WAV→AMR-NB 8 kHz mono, WAV→WMA, WAV→M4R, `ffprobe` JSON of an
   H.264+AAC MP4, plus FLAC/AIFF/ADTS/WebM/MKA output, stream copy from H.264/HEVC files, filter
   graphs, cover art (keep an existing ID3 APIC / MP4 covr cover with `-map 0 -c copy`, attach a
   new JPEG cover to MP3/M4A/FLAC and a PNG cover to MP3, `ffprobe` of a file with a cover),
   WORKERFS mounts and progress events). Every output is verified with the native
   `ffprobe`. The multi-thread core runs on a server sending COOP/COEP headers and the page must
   report `crossOriginIsolated === true`. The single-thread core is also checked with
   `@ffmpeg/ffmpeg` 0.12.10. Then `BUILD-INFO.txt`, `THIRD-PARTY-NOTICES.txt`,
   `third-party-sources.tar` and `SHA256SUMS` are generated.
3. **release** (tags `v*` only): creates the GitHub Release with all assets.

## Repository layout

```
Dockerfile                 multi-stage build (emsdk 3.1.40 → libraries → FFmpeg → ffmpeg-core)
Makefile                   local build helpers
build/sources.txt          pinned upstream archives (version, SHA-256, URLs)
build/fetch-source.sh      download + verify + unpack an archive from sources.txt
build/<lib>.sh             one build script per library
build/ffmpeg.sh            FFmpeg configure flags + configuration sanity checks
build/ffmpeg-wasm.sh       final emcc link of fftools + libraries into ffmpeg-core.{js,wasm}
build/write-info.sh        records versions, flags and enabled components
patches/                   fftools glue (ffmpeg.wasm) + two fixes, as patches against FFmpeg 5.1.4
src/bind/ffmpeg/           JS bindings from ffmpeg.wasm (pre-js, exported functions)
scripts/                   release collection, BUILD-INFO, release notes
tests/smoke/               Playwright smoke test
third_party/licenses/      license texts of all components
LICENSE                    LGPL-3.0 (license of the built core)
COPYING.GPLv3              GPL-3.0 (incorporated by reference into LGPL-3.0)
LICENSE-SCRIPTS            MIT (build tooling of this repository)
NOTICE                     attributions
```

## Licenses

* The built `ffmpeg-core*` files: **LGPL-3.0-or-later** ([LICENSE](LICENSE), [NOTICE](NOTICE)).
  Third-party license texts: [third_party/licenses/](third_party/licenses/).
* Build tooling in this repository (Dockerfile, Makefile, `build/`, `scripts/`, `tests/`,
  `.github/`) and `src/bind/`: MIT ([LICENSE-SCRIPTS](LICENSE-SCRIPTS)), derived from
  ffmpeg.wasm by Jerome Wu (MIT, [third_party/licenses/ffmpeg.wasm-LICENSE](third_party/licenses/ffmpeg.wasm-LICENSE)).
* `patches/` modifies FFmpeg source files and is under FFmpeg's license (LGPL-2.1-or-later).
