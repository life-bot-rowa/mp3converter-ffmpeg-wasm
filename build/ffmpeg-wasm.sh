#!/bin/bash
# Link fftools (ffmpeg + ffprobe, patched by patches/*.patch) against the
# FFmpeg libraries into ffmpeg-core.{js,wasm}. Run from the FFmpeg source root.
# `-o <OUTPUT_FILE_NAME>` must be provided, e.g.
#     bash ffmpeg-wasm.sh -lmp3lame ... -o dist/umd/ffmpeg-core.js
#
# Based on ffmpeg.wasm build/ffmpeg-wasm.sh (MIT). Differences from upstream:
#   * no -lpostproc (libpostproc is GPL and is not built),
#   * no -sUSE_SDL=2 (SDL is only used by ffplay, which is not built),
#   * fftools are compiled from the patched FFmpeg tree (fftools/) instead of
#     a copy in src/fftools/.
# Everything that defines the JS API used by @ffmpeg/ffmpeg (exported
# functions and runtime methods, MODULARIZE + EXPORT_NAME, WORKERFS, the
# pre-js bindings, memory settings) is unchanged.

set -euo pipefail

EXPORT_NAME="createFFmpegCore"

CONF_FLAGS=(
  -I.
  -I./fftools
  -I"$INSTALL_DIR"/include
  -L"$INSTALL_DIR"/lib
  -Llibavcodec
  -Llibavdevice
  -Llibavfilter
  -Llibavformat
  -Llibavutil
  -Llibswresample
  -Llibswscale
  -lavcodec
  -lavdevice
  -lavfilter
  -lavformat
  -lavutil
  -lswresample
  -lswscale
  -Wno-deprecated-declarations
  $LDFLAGS
  -sENVIRONMENT=worker
  -sWASM_BIGINT                            # enable big int support
  -sSTACK_SIZE=5MB                         # increase stack size to support libopus
  -sMODULARIZE                             # modularized to use as a library
  ${FFMPEG_MT:+ -sINITIAL_MEMORY=1024MB}   # ALLOW_MEMORY_GROWTH is not recommended when using threads, thus we use a large initial memory
  ${FFMPEG_MT:+ -sPTHREAD_POOL_SIZE=32}    # use 32 threads
  ${FFMPEG_ST:+ -sINITIAL_MEMORY=32MB -sALLOW_MEMORY_GROWTH} # Use just enough memory as memory usage can grow
  -sEXPORT_NAME="$EXPORT_NAME"             # required in browser env, so that user can access this module from window object
  -sEXPORTED_FUNCTIONS="$(node src/bind/ffmpeg/export.js)" # exported functions
  -sEXPORTED_RUNTIME_METHODS="$(node src/bind/ffmpeg/export-runtime.js)" # exported built-in functions
  -lworkerfs.js
  --pre-js src/bind/ffmpeg/bind.js        # extra bindings, contains most of the ffmpeg.wasm javascript code
  # ffmpeg source code
  fftools/cmdutils.c
  fftools/ffmpeg.c
  fftools/ffmpeg_filter.c
  fftools/ffmpeg_hw.c
  fftools/ffmpeg_mux.c
  fftools/ffmpeg_opt.c
  fftools/opt_common.c
  fftools/ffprobe.c
)

emcc "${CONF_FLAGS[@]}" "$@"
