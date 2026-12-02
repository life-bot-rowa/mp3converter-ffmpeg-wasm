# Smoke-test fixtures

## in.amr

* **What:** 5 s AMR-NB (12.2 kbit/s, 8 kHz, mono) file, 8038 bytes,
  SHA-256 `9c1f2801eaa2f55c57391d41b77deb93aa4c2a1b4df6ff8a3297ab9581173411`.
* **Why committed:** the stock Ubuntu `ffmpeg` on the CI runner has no AMR-NB
  encoder (opencore-amr is only in `libavcodec-extra`), so `make-inputs.sh`
  cannot create this input. It is used to test AMR *decoding*
  (`amr-to-wav`, `amr-to-wav-libopencore-decoder`); AMR *encoding* is tested
  separately (`wav-to-amr-nb-8k-mono`) and checked with the native `ffprobe`.
* **Provenance:** the synthetic two-tone signal `in.wav` from `make-inputs.sh`
  (440/660 Hz sine, silence at 2–3 s; no third-party content), encoded with
  `libopencore_amrnb` by the single-thread core of this repository (CI run
  46858236578, commit 376b3c3) using `make-amr-fixture.mjs`:
  `-i in.wav -ar 8000 -ac 1 -c:a libopencore_amrnb -b:a 12.2k -map_metadata -1 -fflags +bitexact in.amr`.
* **License:** generated test signal, no copyright claimed; dedicated to the
  public domain (CC0 1.0).
