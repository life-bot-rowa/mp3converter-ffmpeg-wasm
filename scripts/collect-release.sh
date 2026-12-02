#!/bin/bash
# Arrange the Docker build outputs into the flat, release-named asset set.
#
#   collect-release.sh <out-dir> <release-dir>
#
# <out-dir>/st/dist and <out-dir>/mt/dist come from `make st` / `make mt`
# (or the CI build jobs). Produces in <release-dir>:
#   ffmpeg-core.js / .wasm                     single-thread, UMD (classic worker)
#   ffmpeg-core-mt.js / .wasm / .worker.js     multi-thread, UMD
#   ffmpeg-core.esm.js                         single-thread, ES module build
#   ffmpeg-core-mt.esm.js (+ .esm.worker.js)   multi-thread, ES module build
# The ES module builds share the .wasm of the UMD build when the two are
# byte-identical (checked here); otherwise a separate *.esm.wasm is added.

set -euo pipefail

OUT="${1:?usage: $0 <out-dir> <release-dir>}"
REL="${2:?usage: $0 <out-dir> <release-dir>}"
mkdir -p "$REL"

same() { cmp -s "$1" "$2"; }

collect() { # <variant-dir> <core-name>
  local d="$1" name="$2"
  local umd="$d/dist/umd" esm="$d/dist/esm"
  cp "$umd/$name.js"   "$REL/$name.js"
  cp "$umd/$name.wasm" "$REL/$name.wasm"
  cp "$esm/$name.js"   "$REL/$name.esm.js"
  if ! same "$umd/$name.wasm" "$esm/$name.wasm"; then
    echo "note: ESM and UMD $name.wasm differ, shipping $name.esm.wasm" >&2
    cp "$esm/$name.wasm" "$REL/$name.esm.wasm"
  fi
  if [ -f "$umd/$name.worker.js" ]; then
    cp "$umd/$name.worker.js" "$REL/$name.worker.js"
    if [ -f "$esm/$name.worker.js" ] && ! same "$umd/$name.worker.js" "$esm/$name.worker.js"; then
      cp "$esm/$name.worker.js" "$REL/$name.esm.worker.js"
    fi
  fi
}

collect "$OUT/st" ffmpeg-core
collect "$OUT/mt" ffmpeg-core-mt

ls -la "$REL"
