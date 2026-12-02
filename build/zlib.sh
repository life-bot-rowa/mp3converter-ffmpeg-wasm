#!/bin/bash
# zlib (zlib license). Static library only, built with zlib's own configure.

set -euo pipefail

emconfigure ./configure --prefix="$INSTALL_DIR" --static
emmake make -j"$(nproc)" libz.a
emmake make install
