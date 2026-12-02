#!/bin/bash
# Generate the small test inputs for the smoke test with the host's native
# ffmpeg (on CI: Ubuntu's apt ffmpeg). Nothing here is shipped.
#
#   make-inputs.sh <out-dir>

set -euo pipefail

OUT="${1:?usage: $0 <out-dir>}"
mkdir -p "$OUT"
cd "$OUT"

ff() { ffmpeg -nostdin -hide_banner -loglevel error -y "$@"; }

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
ff -i in.wav -ar 8000 -ac 1 -c:a libopencore_amrnb -b:a 12.2k in.amr
ff -i in.wav -c:a ac3 -b:a 192k in.ac3
ff -i in.wav -c:a flac in.flac

# MP4 with H.264 video + AAC audio, and MOV with HEVC (hvc1) video + AAC audio
ff -f lavfi -i testsrc=size=320x240:rate=25:duration=5 -i in.wav \
   -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -b:a 128k -shortest in.mp4
ff -f lavfi -i testsrc=size=320x240:rate=25:duration=5 -i in.wav \
   -c:v libx265 -tag:v hvc1 -pix_fmt yuv420p -preset veryfast -x265-params log-level=error \
   -c:a aac -b:a 128k -shortest in_hevc.mov

ls -la
