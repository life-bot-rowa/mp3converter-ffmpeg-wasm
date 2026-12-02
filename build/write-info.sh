#!/bin/bash
# Record how this core was built (run from the FFmpeg source root inside the
# Docker build, after build/ffmpeg.sh). Output: <dir>/build-info.txt

set -euo pipefail

OUT="${1:?usage: $0 <out-dir>}"
mkdir -p "$OUT"

components() { # <TYPE>
  { grep -E "^#define CONFIG_[A-Z0-9_]+_$1 1$" config_components.h || true; } \
    | sed -E "s/^#define CONFIG_(.*)_$1 1$/\1/" | tr '[:upper:]' '[:lower:]' | sort \
    | xargs | fold -s -w 100
}

{
  echo "variant: ${FFMPEG_MT:+multi-thread (pthreads)}${FFMPEG_ST:+single-thread}"
  echo "emscripten: $(emcc --version | head -n 1)"
  echo "ffmpeg: $(cat VERSION)"
  echo "license (config.h): $(sed -n 's/^#define FFMPEG_LICENSE "\(.*\)"$/\1/p' config.h)"
  echo "CFLAGS: $CFLAGS"
  echo "LDFLAGS: $LDFLAGS"
  echo "linked libraries: $FFMPEG_LIBS"
  echo
  echo "== third-party sources (name version sha256 archive) =="
  fetch-source --list
  echo
  echo "== configure flags (one per line, exactly as passed) =="
  cat ffmpeg-configure-flags.txt
  echo
  echo "== FFMPEG_CONFIGURATION (config.h) =="
  sed -n 's/^#define FFMPEG_CONFIGURATION "\(.*\)"$/\1/p' config.h
  echo
  echo "== configure warnings =="
  grep -iE '^WARNING|did not match|disabled due to' ffmpeg-configure-output.txt || echo "(none)"
  for t in ENCODER DECODER MUXER DEMUXER FILTER PROTOCOL PARSER BSF INDEV OUTDEV; do
    echo
    echo "== enabled $(echo "$t" | tr '[:upper:]' '[:lower:]')s ($(components "$t" | wc -w)) =="
    components "$t"
  done
} > "$OUT/build-info.txt"

cp ffmpeg-configure-flags.txt "$OUT/configure-flags.txt"
cat "$OUT/build-info.txt"
