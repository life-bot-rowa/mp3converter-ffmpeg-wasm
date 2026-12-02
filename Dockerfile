# syntax=docker/dockerfile:1
#
# LGPL-only, audio-focused ffmpeg.wasm core.
# Derived from the ffmpeg.wasm Dockerfile (MIT, https://github.com/ffmpegwasm/ffmpeg.wasm).
#
# Build (see Makefile):
#   docker buildx build --build-arg FFMPEG_ST=yes -o out/st .   # single-thread core
#   docker buildx build --build-arg FFMPEG_MT=yes -o out/mt .   # multi-thread core
# Result: out/<variant>/dist/{umd,esm}/ffmpeg-core[-mt].{js,wasm[,worker.js]} and dist/info/.

# Base emsdk image with environment variables.
FROM emscripten/emsdk:3.1.40 AS emsdk-base
ARG EXTRA_CFLAGS="-O3 -msimd128"
ARG EXTRA_LDFLAGS
ARG FFMPEG_ST
ARG FFMPEG_MT
ENV INSTALL_DIR=/opt
ENV CFLAGS="-I$INSTALL_DIR/include $CFLAGS $EXTRA_CFLAGS ${FFMPEG_MT:+-sUSE_PTHREADS -pthread}"
ENV CXXFLAGS="$CFLAGS"
ENV LDFLAGS="-L$INSTALL_DIR/lib $LDFLAGS $CFLAGS $EXTRA_LDFLAGS"
ENV EM_PKG_CONFIG_PATH=$EM_PKG_CONFIG_PATH:$INSTALL_DIR/lib/pkgconfig:/emsdk/upstream/emscripten/system/lib/pkgconfig
ENV EM_TOOLCHAIN_FILE=$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake
ENV PKG_CONFIG_PATH=$PKG_CONFIG_PATH:$EM_PKG_CONFIG_PATH
ENV FFMPEG_ST=$FFMPEG_ST
ENV FFMPEG_MT=$FFMPEG_MT
RUN apt-get update && \
      apt-get install -y --no-install-recommends \
        pkg-config autoconf automake libtool curl ca-certificates xz-utils patch && \
      rm -rf /var/lib/apt/lists/*
ENV SOURCES_MANIFEST=/usr/local/share/build-tools/sources.txt
COPY build/sources.txt $SOURCES_MANIFEST
COPY --chmod=755 build/fetch-source.sh /usr/local/bin/fetch-source
WORKDIR /src

# Build zlib
FROM emsdk-base AS zlib-builder
RUN fetch-source zlib /src
COPY build/zlib.sh /src/build.sh
RUN bash -x /src/build.sh

# Build lame (libmp3lame)
FROM emsdk-base AS lame-builder
RUN fetch-source lame /src
COPY build/lame.sh /src/build.sh
RUN bash -x /src/build.sh

# Build ogg
FROM emsdk-base AS ogg-builder
RUN fetch-source libogg /src
COPY build/ogg.sh /src/build.sh
RUN bash -x /src/build.sh

# Build vorbis
FROM emsdk-base AS vorbis-builder
COPY --from=ogg-builder $INSTALL_DIR $INSTALL_DIR
RUN fetch-source libvorbis /src
COPY build/vorbis.sh /src/build.sh
RUN bash -x /src/build.sh

# Build opus
FROM emsdk-base AS opus-builder
RUN fetch-source opus /src
COPY build/opus.sh /src/build.sh
RUN bash -x /src/build.sh

# Build opencore-amr (amrnb + amrwb)
FROM emsdk-base AS opencore-amr-builder
RUN fetch-source opencore-amr /src
COPY build/opencore-amr.sh /src/build.sh
RUN bash -x /src/build.sh

# Base ffmpeg image with dependencies and source code populated.
FROM emsdk-base AS ffmpeg-base
RUN fetch-source ffmpeg /src
COPY --from=zlib-builder $INSTALL_DIR $INSTALL_DIR
COPY --from=lame-builder $INSTALL_DIR $INSTALL_DIR
COPY --from=vorbis-builder $INSTALL_DIR $INSTALL_DIR
COPY --from=opus-builder $INSTALL_DIR $INSTALL_DIR
COPY --from=opencore-amr-builder $INSTALL_DIR $INSTALL_DIR

# Build ffmpeg libraries (all configure flags live in build/ffmpeg.sh)
FROM ffmpeg-base AS ffmpeg-builder
COPY build/ffmpeg.sh /src/build.sh
RUN bash -x /src/build.sh

# Build ffmpeg.wasm
FROM ffmpeg-builder AS ffmpeg-wasm-builder
COPY patches /src/patches
RUN for p in /src/patches/*.patch; do patch -p1 --forward < "$p"; done
COPY src/bind /src/src/bind
COPY build/ffmpeg-wasm.sh /src/ffmpeg-wasm.sh
COPY build/write-info.sh /src/write-info.sh
# libraries to link
ENV FFMPEG_LIBS="-lmp3lame -lvorbisenc -lvorbisfile -lvorbis -logg -lopus -lopencore-amrnb -lopencore-amrwb -lz"
RUN CORE_NAME="ffmpeg-core${FFMPEG_MT:+-mt}" && mkdir -p /src/dist/umd && \
      bash -x /src/ffmpeg-wasm.sh ${FFMPEG_LIBS} -o "dist/umd/${CORE_NAME}.js"
RUN CORE_NAME="ffmpeg-core${FFMPEG_MT:+-mt}" && mkdir -p /src/dist/esm && \
      bash -x /src/ffmpeg-wasm.sh ${FFMPEG_LIBS} -sEXPORT_ES6 -o "dist/esm/${CORE_NAME}.js"
RUN bash /src/write-info.sh /src/dist/info && ls -la /src/dist/*

# Export dist/, use `docker buildx build -o <dir> .` to get the assets
FROM scratch AS exporter
COPY --from=ffmpeg-wasm-builder /src/dist /dist
