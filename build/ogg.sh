#!/bin/bash
# libogg (BSD-3-Clause). Based on ffmpeg.wasm build/ogg.sh (MIT).
# The release tarball ships a generated ./configure, so autogen.sh is not run.

set -euo pipefail

CONF_FLAGS=(
  --prefix="$INSTALL_DIR"               # install library in a build directory for FFmpeg to include
  --host=i686-linux                     # use i686 linux
  --disable-shared                      # disable shared library
  --disable-dependency-tracking         # speed up one-time build
  --disable-maintainer-mode
)

emconfigure ./configure "${CONF_FLAGS[@]}"
emmake make install -j"$(nproc)"
