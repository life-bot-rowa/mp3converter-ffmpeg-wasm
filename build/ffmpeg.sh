#!/bin/bash
# Configure and build the FFmpeg 5.1.4 libraries (libav*) with Emscripten.
# Based on ffmpeg.wasm build/ffmpeg.sh (MIT); the component selection below is
# specific to this repository: audio-only, LGPL-only (version 3).
#
# Environment (set by the Dockerfile): CFLAGS, CXXFLAGS, FFMPEG_ST / FFMPEG_MT.

set -euo pipefail

# ---------------------------------------------------------------------------
# Component selection
# ---------------------------------------------------------------------------

# Encoders: exactly this list, nothing else (no video encoders at all).
ENCODERS=(
  libmp3lame aac pcm_s16le pcm_s24le pcm_s16be pcm_s24be flac
  libvorbis libopus wmav2 libopencore_amrnb
)

# Decoders: every native audio decoder of FFmpeg 5.1.4, i.e. every
# ff_*_decoder in libavcodec/allcodecs.c between "/* audio codecs */" and
# "/* subtitles */" (audio, PCM, DPCM and ADPCM sections) ...
AUDIO_DECODERS=(
  aac aac_fixed aac_latm ac3 ac3_fixed acelp_kelvin alac als amrnb amrwb ape aptx aptx_hd atrac1
  atrac3 atrac3al atrac3p atrac3pal atrac9 binkaudio_dct binkaudio_rdft bmv_audio cook dca dfpwm
  dolby_e dsd_lsbf dsd_msbf dsd_lsbf_planar dsd_msbf_planar dsicinaudio dss_sp dst eac3 evrc
  fastaudio ffwavesynth flac g723_1 g729 gsm gsm_ms hca hcom iac ilbc imc interplay_acm mace3
  mace6 metasound mlp mp1 mp1float mp2 mp2float mp3float mp3 mp3adufloat mp3adu mp3on4float
  mp3on4 mpc7 mpc8 msnsiren nellymoser on2avc opus paf_audio qcelp qdm2 qdmc ra_144 ra_288 ralf
  sbc shorten sipr siren smackaud sonic tak truehd truespeech tta twinvq vmdaudio vorbis wavpack
  wmalossless wmapro wmav1 wmav2 wmavoice ws_snd1 xma1 xma2 pcm_alaw pcm_bluray pcm_dvd pcm_f16le
  pcm_f24le pcm_f32be pcm_f32le pcm_f64be pcm_f64le pcm_lxf pcm_mulaw pcm_s8 pcm_s8_planar
  pcm_s16be pcm_s16be_planar pcm_s16le pcm_s16le_planar pcm_s24be pcm_s24daud pcm_s24le
  pcm_s24le_planar pcm_s32be pcm_s32le pcm_s32le_planar pcm_s64be pcm_s64le pcm_sga pcm_u8
  pcm_u16be pcm_u16le pcm_u24be pcm_u24le pcm_u32be pcm_u32le pcm_vidc derf_dpcm gremlin_dpcm
  interplay_dpcm roq_dpcm sdx2_dpcm sol_dpcm xan_dpcm adpcm_4xm adpcm_adx adpcm_afc adpcm_agm
  adpcm_aica adpcm_argo adpcm_ct adpcm_dtk adpcm_ea adpcm_ea_maxis_xa adpcm_ea_r1 adpcm_ea_r2
  adpcm_ea_r3 adpcm_ea_xas adpcm_g722 adpcm_g726 adpcm_g726le adpcm_ima_acorn adpcm_ima_amv
  adpcm_ima_alp adpcm_ima_apc adpcm_ima_apm adpcm_ima_cunning adpcm_ima_dat4 adpcm_ima_dk3
  adpcm_ima_dk4 adpcm_ima_ea_eacs adpcm_ima_ea_sead adpcm_ima_iss adpcm_ima_moflex adpcm_ima_mtf
  adpcm_ima_oki adpcm_ima_qt adpcm_ima_rad adpcm_ima_ssi adpcm_ima_smjpeg adpcm_ima_wav
  adpcm_ima_ws adpcm_ms adpcm_mtaf adpcm_psx adpcm_sbpro_2 adpcm_sbpro_3 adpcm_sbpro_4 adpcm_swf
  adpcm_thp adpcm_thp_le adpcm_vima adpcm_xa adpcm_yamaha adpcm_zork
)
# ... plus the decoders of the external audio libraries that are linked anyway.
# (FFmpeg prefers its native amrnb/amrwb/opus/vorbis decoders when both exist.)
EXTERNAL_DECODERS=( libopencore_amrnb libopencore_amrwb libopus libvorbis )
# ... plus exactly two image decoders, for cover art (attached pictures):
# FFmpeg needs to decode an attached JPEG/PNG once to learn its width and
# height, otherwise muxing it fails ("dimensions not set"), even with
# -c:v copy. Both are native FFmpeg code (LGPL); png uses zlib.
IMAGE_DECODERS=( mjpeg png )
# No other video, image or subtitle decoders: video streams can only be
# copied (-c:v copy) or dropped (-vn).

# Filters: every audio filter (af_*), audio source (asrc_*), audio sink
# (asink_*) and audio->video multimedia filter (avf_*, includes "concat") of
# FFmpeg 5.1.4 libavfilter/allfilters.c, plus the "amovie" source.
# Left out because they need external libraries that are not built here:
# ladspa, lv2, rubberband, bs2b, azmq, asr, sofalizer (af) and flite (asrc).
# abuffer/abuffersink/buffer/buffersink are always built by FFmpeg.
AUDIO_FILTERS=(
  abench acompressor acontrast acopy acue acrossfade acrossover acrusher adeclick adeclip
  adecorrelate adelay adenorm aderivative adynamicequalizer adynamicsmooth aecho aemphasis aeval
  aexciter afade afftdn afftfilt afir aformat afreqshift afwtdn agate aiir aintegral ainterleave
  alatency alimiter allpass aloop amerge ametadata amix amultiply anequalizer anlmdn anlmf anlms
  anull apad aperms aphaser aphaseshift apsyclip apulsator arealtime aresample areverse arnndn
  asdr asegment aselect asendcmd asetnsamples asetpts asetrate asettb ashowinfo asidedata
  asoftclip aspectralstats asplit astats astreamselect asubboost asubcut asupercut asuperpass
  asuperstop atempo atilt atrim axcorrelate bandpass bandreject bass biquad channelmap
  channelsplit chorus compand compensationdelay crossfeed crystalizer dcshift deesser
  dialoguenhance drmeter dynaudnorm earwax ebur128 equalizer extrastereo firequalizer flanger
  haas hdcd headphone highpass highshelf join loudnorm lowpass lowshelf mcompand pan
  replaygain sidechaincompress sidechaingate silencedetect silenceremove
  speechnorm stereotools stereowiden superequalizer surround tiltshelf treble tremolo vibrato
  virtualbass volume volumedetect afifo
)
AUDIO_SOURCES=( aevalsrc afirsrc anoisesrc anullsrc hilbert sinc sine amovie )
AUDIO_SINKS=( anullsink )
AUDIO_MULTIMEDIA_FILTERS=(
  abitscope adrawgraph agraphmonitor ahistogram aphasemeter avectorscope concat showcqt showfreqs
  showspatial showspectrum showspectrumpic showvolume showwaves showwavespic
)

# Protocols: local files (MEMFS / WORKERFS) and pipes only.
PROTOCOLS=( file pipe )

# Must be present after configure, otherwise the build fails.
REQUIRED_FILTERS=(
  aresample aformat atempo asetrate afade acrossfade concat anullsrc silencedetect loudnorm
  volume astats pan amerge aevalsrc apad atrim ebur128 anull
)
REQUIRED_DECODERS=( libopencore_amrnb libopencore_amrwb mp3float aac ac3 eac3 flac opus vorbis
  wmav2 wmapro alac ape wavpack tta amrnb amrwb pcm_s16le pcm_s24le pcm_s16be pcm_s24be
  mjpeg png )

join_by_comma() { local IFS=,; echo "$*"; }

# ---------------------------------------------------------------------------
# configure
# ---------------------------------------------------------------------------

CONF_FLAGS=(
  --target-os=none              # disable target specific configs
  --arch=x86_32                 # use x86_32 arch
  --enable-cross-compile        # use cross compile configs
  --disable-asm                 # disable asm
  --disable-stripping           # disable stripping as it won't work
  --disable-programs            # disable ffmpeg, ffprobe and ffplay build
  --disable-doc                 # disable doc build
  --disable-debug               # disable debug mode
  --disable-runtime-cpudetect   # disable cpu detection
  --disable-autodetect          # disable env auto detect

  # assign toolchains and extra flags
  --nm=emnm
  --ar=emar
  --ranlib=emranlib
  --cc=emcc
  --cxx=em++
  --objcc=emcc
  --dep-cc=emcc
  --extra-cflags="$CFLAGS"
  --extra-cxxflags="$CXXFLAGS"
  --pkg-config-flags=--static   # static libs: include Requires.private / Libs.private (vorbisenc -> vorbis -> ogg)

  # disable threads in the single-thread build (FFMPEG_ST is set)
  ${FFMPEG_ST:+ --disable-pthreads --disable-w32threads --disable-os2threads}

  # licensing: LGPL only. No --enable-gpl, no --enable-nonfree.
  # --enable-version3 is required by opencore-amr (Apache-2.0) => LGPL v3+.
  --enable-version3

  # external libraries
  --enable-libmp3lame
  --enable-libvorbis
  --enable-libopus
  --enable-libopencore-amrnb
  --enable-libopencore-amrwb
  --enable-zlib

  # no networking; only file: and pipe: protocols
  --disable-network
  --disable-protocols
  --enable-protocol="$(join_by_comma "${PROTOCOLS[@]}")"

  # codecs
  --disable-encoders
  --enable-encoder="$(join_by_comma "${ENCODERS[@]}")"
  --disable-decoders
  --enable-decoder="$(join_by_comma "${AUDIO_DECODERS[@]}" "${EXTERNAL_DECODERS[@]}" "${IMAGE_DECODERS[@]}")"

  # filters
  --disable-filters
  --enable-filter="$(join_by_comma "${AUDIO_FILTERS[@]}" "${AUDIO_SOURCES[@]}" "${AUDIO_SINKS[@]}" "${AUDIO_MULTIMEDIA_FILTERS[@]}")"

  # demuxers, muxers, parsers, bitstream filters: FFmpeg defaults (all)
)

ALL_FLAGS=("${CONF_FLAGS[@]}" "$@")
printf '%s\n' "${ALL_FLAGS[@]}" > ffmpeg-configure-flags.txt

emconfigure ./configure "${ALL_FLAGS[@]}" 2>&1 | tee ffmpeg-configure-output.txt

# ---------------------------------------------------------------------------
# sanity checks on the generated configuration
# ---------------------------------------------------------------------------

fail() { echo "ffmpeg.sh: $*" >&2; exit 1; }

grep -q '^#define CONFIG_GPL 0$'      config.h || fail "CONFIG_GPL is not 0"
grep -q '^#define CONFIG_NONFREE 0$'  config.h || fail "CONFIG_NONFREE is not 0"
grep -q '^#define CONFIG_VERSION3 1$' config.h || fail "CONFIG_VERSION3 is not 1"
grep -q '^#define CONFIG_POSTPROC 0$' config.h || fail "libpostproc (GPL) is enabled"
grep -q '^#define FFMPEG_LICENSE "LGPL version 3 or later"$' config.h || fail "unexpected FFMPEG_LICENSE: $(grep FFMPEG_LICENSE config.h)"

check() { # <TYPE> <name>...
  local type="$1"; shift
  local n
  for n in "$@"; do
    local sym="CONFIG_$(echo "$n" | tr '[:lower:]' '[:upper:]')_${type}"
    grep -q "^#define ${sym} 1$" config_components.h || fail "${sym} is not enabled"
  done
}
check ENCODER  "${ENCODERS[@]}"
check DECODER  "${REQUIRED_DECODERS[@]}"
check FILTER   "${REQUIRED_FILTERS[@]}"
check PROTOCOL "${PROTOCOLS[@]}"
check MUXER    mp3 ipod mp4 mov ogg opus flac wav aiff asf matroska webm ac3 eac3 adts amr null
check DEMUXER  mp3 aac mov matroska ogg flac wav w64 aiff caf asf amr avi flv mpegps mpegts ac3 \
               eac3 ape wv tta dsf au voc mpc mpc8

# No encoder outside ENCODERS may be enabled (in particular no video encoder).
ENCODER_RE="$(join_by_comma "${ENCODERS[@]}" | sed 's/,/|/g' | tr '[:lower:]' '[:upper:]')"
if grep -E '^#define CONFIG_[A-Z0-9_]+_ENCODER 1$' config_components.h \
     | grep -vE "^#define CONFIG_(${ENCODER_RE})_ENCODER 1$"; then
  fail "unexpected encoders enabled (listed above)"
fi

# No decoder outside the lists above may be enabled: the only non-audio
# decoders allowed are IMAGE_DECODERS (mjpeg, png).
DECODER_RE="$(join_by_comma "${AUDIO_DECODERS[@]}" "${EXTERNAL_DECODERS[@]}" "${IMAGE_DECODERS[@]}" \
  | sed 's/,/|/g' | tr '[:lower:]' '[:upper:]')"
if grep -E '^#define CONFIG_[A-Z0-9_]+_DECODER 1$' config_components.h \
     | grep -vE "^#define CONFIG_(${DECODER_RE})_DECODER 1$"; then
  fail "unexpected decoders enabled (listed above)"
fi

# ---------------------------------------------------------------------------
# build
# ---------------------------------------------------------------------------

emmake make -j"$(nproc)"
