#!/bin/bash
# Complete the release directory after the smoke test:
#   THIRD-PARTY-NOTICES.txt  NOTICE + every license text
#   third-party-sources.tar  the exact upstream source archives (verified SHA-256) + manifest
#   BUILD-INFO.txt           versions, configure flags, component lists, asset hashes, test results
#   SHA256SUMS               checksums of every file in the release directory
#
#   finalize-release.sh <release-dir> <out-dir> <results-dir>

set -euo pipefail

REL="${1:?usage: $0 <release-dir> <out-dir> <results-dir>}"
OUT="${2:?}"
RES="${3:?}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

rm -f "$REL/SHA256SUMS" "$REL/BUILD-INFO.txt"

# --- THIRD-PARTY-NOTICES.txt -------------------------------------------------
{
  cat "$ROOT/NOTICE"
  for f in "$ROOT"/third_party/licenses/*; do
    printf '\n\n%s\n%s\n%s\n\n' "================================================================================" \
      "third_party/licenses/$(basename "$f")" "================================================================================"
    cat "$f"
  done
  printf '\n\n%s\n%s\n%s\n\n' "================================================================================" \
    "GNU Lesser General Public License, version 3 (LICENSE)" "================================================================================"
  cat "$ROOT/LICENSE"
  printf '\n\n%s\n%s\n%s\n\n' "================================================================================" \
    "GNU General Public License, version 3 (COPYING.GPLv3; incorporated by reference into LGPLv3)" "================================================================================"
  cat "$ROOT/COPYING.GPLv3"
} > "$REL/THIRD-PARTY-NOTICES.txt"

# --- third-party-sources.tar ------------------------------------------------
TMP="$(mktemp -d)"
mkdir -p "$TMP/third-party-sources"
bash "$ROOT/build/fetch-source.sh" --download-all "$TMP/third-party-sources"
cp "$ROOT/build/sources.txt" "$TMP/third-party-sources/sources.txt"
tar -C "$TMP" --sort=name --owner=0 --group=0 --numeric-owner --mtime='2000-01-01 00:00Z' \
  -cf "$REL/third-party-sources.tar" third-party-sources
rm -rf "$TMP"

# --- BUILD-INFO.txt ---------------------------------------------------------
section() { printf '\n%s\n%s\n' "$1" "$(printf '%*s' "${#1}" '' | tr ' ' '-')"; }
info() { # <name>
  local f="$RES/info/$1.txt"
  if [ -s "$f" ]; then cat "$f"; else echo "(not captured)"; fi
}
version_of() { awk -v n="$1" '$1 == n {print $2}' "$ROOT/build/sources.txt"; }

{
  echo "mp3converter-ffmpeg-wasm: build information"
  echo "==========================================="
  echo "release:   ${GITHUB_REF_NAME:-local build}"
  echo "commit:    ${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)}"
  if [ -n "${GITHUB_RUN_ID:-}" ]; then
    echo "workflow:  ${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
    echo "source:    ${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/tree/${GITHUB_SHA}"
  fi
  echo "date:      $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
  echo "license:   LGPL-3.0-or-later (FFmpeg configured with --enable-version3;"
  echo "           no --enable-gpl, no --enable-nonfree)"

  section "Components"
  printf '%-14s %-9s %s\n' \
    "FFmpeg"       "$(version_of ffmpeg)"        "LGPL-2.1-or-later; with --enable-version3 the combined work is LGPL-3.0-or-later" \
    "LAME"         "$(version_of lame)"          "LGPL-2.0-or-later (libmp3lame)" \
    "libogg"       "$(version_of libogg)"        "BSD-3-Clause" \
    "libvorbis"    "$(version_of libvorbis)"     "BSD-3-Clause (libvorbis, libvorbisenc)" \
    "Opus"         "$(version_of opus)"          "BSD-3-Clause (libopus)" \
    "opencore-amr" "$(version_of opencore-amr)"  "Apache-2.0 (libopencore-amrnb, libopencore-amrwb)" \
    "zlib"         "$(version_of zlib)"          "Zlib" \
    "Emscripten"   "3.1.40"                      "MIT / NCSA (toolchain, JS runtime glue, system libraries)" \
    "ffmpeg.wasm"  "f876f90"                     "MIT (JS bindings src/bind, build scripts); fftools patch is LGPL-2.1-or-later"

  section "Assets"
  ( cd "$REL" && for f in *; do
      [ -f "$f" ] || continue
      printf '%-34s %12s  %s\n' "$f" "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)"
    done )

  section "Usage with @ffmpeg/ffmpeg 0.12.x"
  cat <<'EOF'
Single thread (classic/UMD build of @ffmpeg/ffmpeg):
  await ffmpeg.load({ coreURL: ".../ffmpeg-core.js", wasmURL: ".../ffmpeg-core.wasm" });
Multi thread (page must be crossOriginIsolated: COOP same-origin + COEP require-corp):
  await ffmpeg.load({ coreURL: ".../ffmpeg-core-mt.js", wasmURL: ".../ffmpeg-core-mt.wasm",
                      workerURL: ".../ffmpeg-core-mt.worker.js" });
ES-module build of @ffmpeg/ffmpeg (module worker): use ffmpeg-core.esm.js / ffmpeg-core-mt.esm.js
as coreURL and always pass wasmURL (and workerURL for -mt) explicitly.
No video encoders are included, and the only non-audio decoders are mjpeg and png (cover art):
when writing a file from an input that has a video or cover-art stream, drop it (-vn / -map 0:a)
or copy it (-c:v copy). Covers are kept/added by stream copy with -disposition:v:0 attached_pic.
EOF

  for v in st mt; do
    section "Build details: $( [ "$v" = st ] && echo single-thread || echo multi-thread ) core (from the Docker build)"
    if [ -f "$OUT/$v/dist/info/build-info.txt" ]; then cat "$OUT/$v/dist/info/build-info.txt"; else echo "(missing)"; fi
  done

  section "ffmpeg -version (single-thread core, captured in the browser)"
  info version
  section "ffmpeg -L"
  info license
  section "ffmpeg -buildconf"
  info buildconf
  section "ffmpeg -encoders"
  info encoders
  section "ffmpeg -decoders"
  info decoders
  section "ffmpeg -muxers"
  info muxers
  section "ffmpeg -demuxers"
  info demuxers
  section "ffmpeg -filters"
  info filters
  section "ffmpeg -protocols"
  info protocols
  section "ffmpeg -bsfs"
  info bsfs

  section "Smoke test results"
  if [ -f "$RES/summary.md" ]; then cat "$RES/summary.md"; else echo "(missing)"; fi
} > "$REL/BUILD-INFO.txt"

# --- SHA256SUMS -------------------------------------------------------------
( cd "$REL" && sha256sum -- * > "$TMP.sums" && mv "$TMP.sums" SHA256SUMS )

ls -la "$REL"
cat "$REL/SHA256SUMS"
