#!/bin/bash
# Generate the small test inputs for the smoke test with the host's native
# ffmpeg (on CI: the stock Ubuntu apt ffmpeg). Nothing here is shipped.
# The AMR-NB input comes from fixtures/in.amr (stock Ubuntu ffmpeg has no
# AMR encoder; see fixtures/README.md).
#
#   make-inputs.sh <out-dir>

set -euo pipefail

OUT="${1:?usage: $0 <out-dir>}"
FIXTURES="$(cd "$(dirname "$0")" && pwd)/fixtures"
mkdir -p "$OUT"
cd "$OUT"

ff() { ffmpeg -nostdin -hide_banner -loglevel error -y "$@"; }

ENCODERS="$(ffmpeg -hide_banner -encoders 2>/dev/null)"
for enc in libmp3lame aac libvorbis libopus wmav2 ac3 flac libx264 libx265 mjpeg png; do
  grep -qE "^ [A-Z.]{6} ${enc} " <<<"$ENCODERS" \
    || { echo "make-inputs: the native ffmpeg lacks the '${enc}' encoder" >&2; exit 1; }
done

# 5 s stereo tone, 44.1 kHz s16, with 1 s of digital silence at 2..3 s (for silencedetect)
TONE="aevalsrc=if(between(t\,2\,3)\,0\,0.5*sin(2*PI*440*t))|if(between(t\,2\,3)\,0\,0.5*sin(2*PI*660*t)):s=44100:d=5"
ff -f lavfi -i "$TONE" -c:a pcm_s16le in.wav
ff -f lavfi -i "aevalsrc=0.4*sin(2*PI*880*t)|0.4*sin(2*PI*990*t):s=44100:d=3" -c:a pcm_s16le in2.wav
ff -f lavfi -i "aevalsrc=0.4*sin(2*PI*330*t)|0.4*sin(2*PI*550*t):s=44100:d=60" -c:a pcm_s16le long.wav

ff -i in.wav -c:a libmp3lame -b:a 128k in.mp3
ff -i in.wav -c:a aac -b:a 128k in.m4a
ff -i in.wav -c:a libvorbis -q:a 4 in.ogg
ff -i in.wav -c:a libopus -b:a 96k in.opus
ff -i in.wav -c:a wmav2 -b:a 128k in.wma
cp "$FIXTURES/in.amr" in.amr   # committed fixture, see fixtures/README.md
ff -i in.wav -c:a ac3 -b:a 192k in.ac3
ff -i in.wav -c:a flac in.flac

# MP4 with H.264 video + AAC audio, and MOV with HEVC (hvc1) video + AAC audio
ff -f lavfi -i testsrc=size=320x240:rate=25:duration=5 -i in.wav \
   -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -b:a 128k -shortest in.mp4
ff -f lavfi -i testsrc=size=320x240:rate=25:duration=5 -i in.wav \
   -c:v libx265 -tag:v hvc1 -pix_fmt yuv420p -preset veryfast -x265-params log-level=error \
   -c:a aac -b:a 128k -shortest in_hevc.mov

# Cover art (generated test patterns, no third-party images):
#   cover.jpg  300x300 JPEG, cover.png 200x150 PNG,
#   cover_in.mp3  MP3 with an ID3v2.3 APIC (front cover) JPEG,
#   cover_in.m4a  M4A (ipod) with a covr atom JPEG
ff -f lavfi -i testsrc=size=300x300:rate=1 -frames:v 1 -c:v mjpeg -pix_fmt yuvj420p -q:v 3 cover.jpg
ff -f lavfi -i testsrc2=size=200x150:rate=1 -frames:v 1 -c:v png cover.png
ff -i in.wav -i cover.jpg -map 0:a -map 1:v -c:a libmp3lame -b:a 128k -c:v copy \
   -disposition:v:0 attached_pic -metadata:s:v title="Album cover" -metadata:s:v comment="Cover (front)" \
   -id3v2_version 3 cover_in.mp3
ff -i in.wav -i cover.jpg -map 0:a -map 1:v -c:a aac -b:a 128k -c:v copy \
   -disposition:v:0 attached_pic -f ipod cover_in.m4a

ls -la
