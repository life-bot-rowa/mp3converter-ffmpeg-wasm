// Smoke test cases. Each case runs inside the browser through @ffmpeg/ffmpeg;
// produced files are sent back to Node and checked with the host's native
// ffprobe (see run.mjs).
//
// kind:     "exec" (ffmpeg.exec), "ffprobe" (ffmpeg.ffprobe), "mount" (WORKERFS)
// required: listed in the task specification (the rest are extra coverage)
// suites:   "full" runs everything, "basic" is the subset used for the
//           older @ffmpeg/ffmpeg 0.12.10 compatibility check
// expect:   checks on the native ffprobe JSON of `output`
//             format: substring of format.format_name
//             audio:  fields the first audio stream must have
//             video:  fields the first video stream must have (stream copy)
//             bitrate: [min, max] for the audio bit rate (stream or format)
//             brand:  format.tags.major_brand (trimmed)
//           log: substrings that must appear in the ffmpeg log
//           progress: at least one progress event, last one >= 0.95

export const INPUTS = [
  "in.wav", "in2.wav", "long.wav", "in.mp3", "in.m4a", "in.ogg", "in.opus", "in.wma",
  "in.amr", "in.ac3", "in.flac", "in.mp4", "in_hevc.mov",
  "cover.jpg", "cover.png", "cover_in.mp3", "cover_in.m4a",
];

export const TESTS = [
  // ---- required by the specification ----
  {
    id: "wav-to-mp3-libmp3lame-192k", required: true, suites: ["full", "basic"],
    args: ["-i", "in.wav", "-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"], output: "out.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3", sample_rate: "44100", channels: 2 }, bitrate: [184000, 200000] },
  },
  {
    id: "mp3-to-ogg-libvorbis", required: true, suites: ["full"],
    args: ["-i", "in.mp3", "-c:a", "libvorbis", "-q:a", "5", "out.ogg"], output: "out.ogg",
    expect: { format: "ogg", audio: { codec_name: "vorbis", channels: 2 } },
  },
  {
    id: "m4a-aac-to-wav", required: true, suites: ["full", "basic"],
    args: ["-i", "in.m4a", "out.wav"], output: "out.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", sample_rate: "44100", channels: 2 } },
  },
  {
    id: "ogg-to-opus-libopus", required: true, suites: ["full"],
    args: ["-i", "in.ogg", "-c:a", "libopus", "-b:a", "96k", "out.opus"], output: "out.opus",
    expect: { format: "ogg", audio: { codec_name: "opus", sample_rate: "48000" } },
  },
  {
    id: "wav-to-amr-nb-8k-mono", required: true, suites: ["full"],
    args: ["-i", "in.wav", "-ar", "8000", "-ac", "1", "-c:a", "libopencore_amrnb", "-b:a", "12.2k", "out.amr"],
    output: "out.amr",
    expect: { format: "amr", audio: { codec_name: "amr_nb", sample_rate: "8000", channels: 1 } },
  },
  {
    id: "wav-to-wma-wmav2", required: true, suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "wmav2", "-b:a", "128k", "out.wma"], output: "out.wma",
    expect: { format: "asf", audio: { codec_name: "wmav2", channels: 2 } },
  },
  {
    id: "wav-to-m4r-aac-ipod", required: true, suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "aac", "-b:a", "192k", "-f", "ipod", "out.m4r"], output: "out.m4r",
    expect: { format: "mp4", audio: { codec_name: "aac", channels: 2 }, brand: "M4A" },
  },
  {
    id: "ffprobe-json-mp4-aac", required: true, suites: ["full"], kind: "ffprobe",
    args: ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "in.mp4", "-o", "probe.json"],
    textOutput: "probe.json",
    expectJson: { audioCodec: "aac", videoCodec: "h264", formatName: "mp4" },
  },

  // ---- cover art (attached pictures; needs the mjpeg/png decoders) ----
  {
    id: "cover-mp3-apic-jpeg-remux-copy", suites: ["full"],
    args: ["-i", "cover_in.mp3", "-map", "0", "-c", "copy", "-id3v2_version", "3", "-f", "mp3", "out_cover.mp3"],
    output: "out_cover.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" },
      video: { codec_name: "mjpeg", width: 300, height: 300, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-attach-jpeg-to-mp3", suites: ["full"],
    args: ["-i", "in.mp3", "-i", "cover.jpg", "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "copy",
      "-disposition:v:0", "attached_pic", "-id3v2_version", "3", "-f", "mp3", "out_cov_jpg.mp3"],
    output: "out_cov_jpg.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" },
      video: { codec_name: "mjpeg", width: 300, height: 300, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-attach-jpeg-to-m4a-ipod", suites: ["full"],
    args: ["-i", "in.m4a", "-i", "cover.jpg", "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "copy",
      "-disposition:v:0", "attached_pic", "-f", "ipod", "out_cov_jpg.m4a"],
    output: "out_cov_jpg.m4a",
    expect: { format: "mp4", audio: { codec_name: "aac" },
      video: { codec_name: "mjpeg", width: 300, height: 300, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-attach-jpeg-to-flac", suites: ["full"],
    args: ["-i", "in.flac", "-i", "cover.jpg", "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "copy",
      "-disposition:v:0", "attached_pic", "-f", "flac", "out_cov_jpg.flac"],
    output: "out_cov_jpg.flac",
    expect: { format: "flac", audio: { codec_name: "flac" },
      video: { codec_name: "mjpeg", width: 300, height: 300, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-attach-png-to-mp3", suites: ["full"],
    args: ["-i", "in.mp3", "-i", "cover.png", "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "copy",
      "-disposition:v:0", "attached_pic", "-id3v2_version", "3", "-f", "mp3", "out_cov_png.mp3"],
    output: "out_cov_png.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" },
      video: { codec_name: "png", width: 200, height: 150, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-m4a-covr-remux-copy", suites: ["full"],
    args: ["-i", "cover_in.m4a", "-map", "0", "-c", "copy", "-f", "ipod", "out_cover.m4a"],
    output: "out_cover.m4a",
    expect: { format: "mp4", audio: { codec_name: "aac" },
      video: { codec_name: "mjpeg", width: 300, height: 300, "disposition.attached_pic": 1 } },
  },
  {
    id: "cover-ffprobe-json-mp3-apic", suites: ["full"], kind: "ffprobe",
    args: ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "cover_in.mp3", "-o", "probe_cover.json"],
    textOutput: "probe_cover.json",
    expectJson: { audioCodec: "mp3", videoCodec: "mjpeg", videoWidth: 300, videoHeight: 300, attachedPic: true, formatName: "mp3" },
  },

  // ---- extra coverage ----
  {
    id: "wav-to-flac", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "flac", "out.flac"], output: "out.flac",
    expect: { format: "flac", audio: { codec_name: "flac", sample_rate: "44100", channels: 2 } },
  },
  {
    id: "wav-to-aiff-pcm_s16be", suites: ["full"],
    args: ["-i", "in.wav", "out.aiff"], output: "out.aiff",
    expect: { format: "aiff", audio: { codec_name: "pcm_s16be" } },
  },
  {
    id: "wav-to-aiff-pcm_s24be", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "pcm_s24be", "out24.aiff"], output: "out24.aiff",
    expect: { format: "aiff", audio: { codec_name: "pcm_s24be" } },
  },
  {
    id: "wav-to-wav-pcm_s24le", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "pcm_s24le", "out24.wav"], output: "out24.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s24le" } },
  },
  {
    id: "wav-to-m4a-aac", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "aac", "-b:a", "128k", "out.m4a"], output: "out.m4a",
    expect: { format: "mp4", audio: { codec_name: "aac" } },
  },
  {
    id: "wav-to-aac-adts", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "aac", "-b:a", "128k", "out.aac"], output: "out.aac",
    expect: { format: "aac", audio: { codec_name: "aac" } },
  },
  {
    id: "wav-to-webm-opus", suites: ["full"],
    args: ["-i", "in.wav", "-c:a", "libopus", "-b:a", "96k", "out.webm"], output: "out.webm",
    expect: { format: "webm", audio: { codec_name: "opus" } },
  },
  {
    id: "mp3-to-mka-vorbis", suites: ["full"],
    args: ["-i", "in.mp3", "-c:a", "libvorbis", "out.mka"], output: "out.mka",
    expect: { format: "matroska", audio: { codec_name: "vorbis" } },
  },
  {
    id: "mp4-h264-extract-audio-to-mp3", suites: ["full"],
    args: ["-i", "in.mp4", "-vn", "-c:a", "libmp3lame", "-q:a", "2", "out_from_mp4.mp3"], output: "out_from_mp4.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" } },
  },
  {
    id: "mov-hevc-copy-audio-to-m4a", suites: ["full"],
    args: ["-i", "in_hevc.mov", "-vn", "-c:a", "copy", "out_copy.m4a"], output: "out_copy.m4a",
    expect: { format: "mp4", audio: { codec_name: "aac" } },
  },
  {
    id: "mp4-remux-copy-to-mkv", suites: ["full"],
    args: ["-i", "in.mp4", "-c", "copy", "out_remux.mkv"], output: "out_remux.mkv",
    expect: { format: "matroska", audio: { codec_name: "aac" }, video: { codec_name: "h264" } },
  },
  {
    id: "mov-hevc-remux-copy-to-mp4", suites: ["full"],
    args: ["-i", "in_hevc.mov", "-c", "copy", "-tag:v", "hvc1", "out_hevc.mp4"], output: "out_hevc.mp4",
    expect: { format: "mp4", audio: { codec_name: "aac" }, video: { codec_name: "hevc" } },
  },
  {
    id: "wma-to-mp3", suites: ["full"],
    args: ["-i", "in.wma", "-c:a", "libmp3lame", "-b:a", "128k", "out_wma.mp3"], output: "out_wma.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" } },
  },
  {
    id: "amr-to-wav", suites: ["full"],
    args: ["-i", "in.amr", "out_amr.wav"], output: "out_amr.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", sample_rate: "8000", channels: 1 } },
  },
  {
    id: "amr-to-wav-libopencore-decoder", suites: ["full"],
    args: ["-c:a", "libopencore_amrnb", "-i", "in.amr", "out_amr2.wav"], output: "out_amr2.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", sample_rate: "8000" } },
  },
  {
    id: "opus-to-wav", suites: ["full"],
    args: ["-i", "in.opus", "out_opus.wav"], output: "out_opus.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", sample_rate: "48000" } },
  },
  {
    id: "ac3-to-wav", suites: ["full"],
    args: ["-i", "in.ac3", "out_ac3.wav"], output: "out_ac3.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le" } },
  },
  {
    id: "flac-to-ogg-vorbis", suites: ["full"],
    args: ["-i", "in.flac", "-c:a", "libvorbis", "out_flac.ogg"], output: "out_flac.ogg",
    expect: { format: "ogg", audio: { codec_name: "vorbis" } },
  },
  {
    id: "filter-chain-atempo-asetrate-afade-volume-pan-apad-atrim", suites: ["full"],
    args: ["-i", "in.wav", "-af",
      "atempo=1.25,asetrate=48000,aresample=44100,afade=t=in:d=1,volume=0.8,pan=mono|c0=0.5*c0+0.5*c1,apad=pad_dur=1,atrim=0:4",
      "-c:a", "pcm_s16le", "out_filters.wav"],
    output: "out_filters.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", sample_rate: "44100", channels: 1 } },
  },
  {
    id: "filter-loudnorm-json", suites: ["full"],
    args: ["-i", "in.wav", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
    log: ["\"input_i\"", "\"target_offset\""],
  },
  {
    id: "filter-ebur128-astats-silencedetect", suites: ["full"],
    args: ["-i", "in.wav", "-af", "ebur128,astats,silencedetect=n=-50dB:d=0.5", "-f", "null", "-"],
    log: ["Integrated loudness", "silence_start", "RMS level dB"],
  },
  {
    id: "filter-acrossfade", suites: ["full"],
    args: ["-i", "in.wav", "-i", "in2.wav", "-filter_complex", "[0:a][1:a]acrossfade=d=1[a]", "-map", "[a]", "out_xfade.wav"],
    output: "out_xfade.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", channels: 2 } },
  },
  {
    id: "filter-concat-to-mp3", suites: ["full"],
    args: ["-i", "in.wav", "-i", "in2.wav", "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]",
      "-c:a", "libmp3lame", "-b:a", "128k", "out_concat.mp3"],
    output: "out_concat.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" }, minDuration: 7.5 },
  },
  {
    id: "filter-anullsrc-aevalsrc-amerge", suites: ["full"],
    args: ["-filter_complex",
      "anullsrc=r=44100:cl=mono,atrim=0:2[a0];aevalsrc=0.5*sin(440*2*PI*t):s=44100:d=2[a1];[a0][a1]amerge=inputs=2[a]",
      "-map", "[a]", "out_merge.wav"],
    output: "out_merge.wav",
    expect: { format: "wav", audio: { codec_name: "pcm_s16le", channels: 2 } },
  },
  {
    id: "workerfs-mount-wav-to-mp3", suites: ["full"], kind: "mount",
    mount: { input: "in.wav", as: "mounted.wav", dir: "/mnt" },
    args: ["-i", "/mnt/mounted.wav", "-c:a", "libmp3lame", "-b:a", "128k", "out_mount.mp3"], output: "out_mount.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" } },
  },
  {
    id: "progress-events-60s-wav-to-mp3", suites: ["full", "basic"],
    args: ["-i", "long.wav", "-c:a", "libmp3lame", "-b:a", "128k", "out_long.mp3"], output: "out_long.mp3",
    expect: { format: "mp3", audio: { codec_name: "mp3" }, minDuration: 59 },
    progress: true,
  },
];

// Captured once (single-thread UMD core) for BUILD-INFO.txt.
export const INFO_COMMANDS = {
  version: ["-version"],
  license: ["-hide_banner", "-L"],
  buildconf: ["-hide_banner", "-buildconf"],
  encoders: ["-hide_banner", "-encoders"],
  decoders: ["-hide_banner", "-decoders"],
  muxers: ["-hide_banner", "-muxers"],
  demuxers: ["-hide_banner", "-demuxers"],
  filters: ["-hide_banner", "-filters"],
  protocols: ["-hide_banner", "-protocols"],
  bsfs: ["-hide_banner", "-bsfs"],
};
