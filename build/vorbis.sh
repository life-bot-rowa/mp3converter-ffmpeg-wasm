#!/bin/bash
# libvorbis (BSD-3-Clause). Based on ffmpeg.wasm build/vorbis.sh (MIT).
# The release tarball ships a generated ./configure, so autogen.sh is not run.

set -euo pipefail

# Remove this flag as clang doesn't recognize it
# (only the generated script is patched; touching configure.ac would make
# automake try to regenerate configure during make)
sed -i "s#-mno-ieee-fp##g" configure

CONF_FLAGS=(
  --prefix="$INSTALL_DIR"               # install library in a build directory for FFmpeg to include
  --host=i686-linux                     # use i686 linux
  --enable-shared=no                    # disable shared library
  --enable-docs=no
  --enable-examples=no
  --enable-fast-install=no
  --disable-oggtest                     # disable oggtests
  --disable-dependency-tracking         # speed up one-time build
)

emconfigure ./configure "${CONF_FLAGS[@]}"
emmake make install -j"$(nproc)"
