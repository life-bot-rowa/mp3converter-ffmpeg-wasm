#!/bin/bash
# Print the GitHub release notes for the files in <release-dir>.
#   release-notes.sh <release-dir>

set -euo pipefail

REL="${1:?usage: $0 <release-dir>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
version_of() { awk -v n="$1" '$1 == n {print $2}' "$ROOT/build/sources.txt"; }

cat <<EOF
LGPL-only (LGPL-3.0-or-later), audio-focused build of the ffmpeg.wasm core for
[@ffmpeg/ffmpeg](https://www.npmjs.com/package/@ffmpeg/ffmpeg) 0.12.x.
Built from this tag by GitHub Actions; the corresponding source is this
repository at the tag plus \`third-party-sources.tar\` (the exact upstream archives).

**Components:** FFmpeg $(version_of ffmpeg) (LGPL), LAME $(version_of lame) (LGPL),
libogg $(version_of libogg) / libvorbis $(version_of libvorbis) (BSD), Opus $(version_of opus) (BSD),
opencore-amr $(version_of opencore-amr) (Apache-2.0), zlib $(version_of zlib) (Zlib), Emscripten 3.1.40.

**Encoders:** libmp3lame, aac, pcm_s16le, pcm_s24le, pcm_s16be, pcm_s24be, flac,
libvorbis, libopus, wmav2, libopencore_amrnb. **Decoders:** all native audio decoders +
libopencore_amrnb/amrwb, libopus, libvorbis + mjpeg and png (cover art only). No video encoders;
video streams can be copied or dropped, JPEG/PNG covers can be kept or attached by stream copy.

| file | bytes | sha256 |
|---|---:|---|
EOF
( cd "$REL" && for f in *; do
    [ -f "$f" ] || continue
    printf '| %s | %s | `%s` |\n' "$f" "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)"
  done )
cat <<'EOF'

`ffmpeg-core.js` / `ffmpeg-core-mt.js` are the UMD builds (for the UMD build of
@ffmpeg/ffmpeg, classic worker). `*.esm.js` are the ES-module builds of the same
cores (for the ESM build of @ffmpeg/ffmpeg, module worker); pass `wasmURL`
(and `workerURL` for -mt) explicitly with them. The multi-thread core needs a
crossOriginIsolated page (COOP: same-origin, COEP: require-corp).
See `BUILD-INFO.txt` for configure flags, full component lists and the smoke-test results.
EOF
