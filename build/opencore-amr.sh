#!/bin/bash
# opencore-amr: libopencore-amrnb (AMR-NB decoder + encoder) and
# libopencore-amrwb (AMR-WB decoder), Apache-2.0.
# The sources are C-compatible C++; the default --enable-compile-c builds them
# as C, so no C++ runtime is needed at link time.

set -euo pipefail

CONF_FLAGS=(
  --prefix="$INSTALL_DIR"               # install library in a build directory for FFmpeg to include
  --host=i686-linux                     # use i686 linux
  --disable-shared                      # disable shared library
  --enable-static
  --disable-examples
  --disable-dependency-tracking         # speed up one-time build
)

emconfigure ./configure "${CONF_FLAGS[@]}"
emmake make install -j"$(nproc)"
