# Local build helpers. Requires Docker with buildx (BuildKit).
#
#   make st        single-thread core   -> out/st/dist/...
#   make mt        multi-thread core    -> out/mt/dist/...
#   make all       both
#   make release   collect release-named assets into release/ (after st + mt)
#   make test      run the browser smoke test against release/ (needs node, ffmpeg)
#
# EXTRA_CFLAGS defaults to "-O3 -msimd128" (set in the Dockerfile). For a
# quicker, unoptimised build:  make st EXTRA_CFLAGS=--profiling

DOCKER_ARGS ?= --progress=plain
EXTRA_CFLAGS ?=
EXTRA_ARGS ?=

ifneq ($(strip $(EXTRA_CFLAGS)),)
CFLAGS_ARG := --build-arg EXTRA_CFLAGS="$(EXTRA_CFLAGS)"
endif

.PHONY: all st mt release test clean

all: st mt

st:
	rm -rf out/st
	docker buildx build $(DOCKER_ARGS) $(CFLAGS_ARG) --build-arg FFMPEG_ST=yes $(EXTRA_ARGS) -o out/st .

mt:
	rm -rf out/mt
	docker buildx build $(DOCKER_ARGS) $(CFLAGS_ARG) --build-arg FFMPEG_MT=yes $(EXTRA_ARGS) -o out/mt .

release:
	bash scripts/collect-release.sh out release

test:
	bash tests/smoke/make-inputs.sh tests/smoke/inputs
	cd tests/smoke && npm ci && npx playwright install chromium
	node tests/smoke/run.mjs --core-dir release --inputs tests/smoke/inputs --out results

clean:
	rm -rf out release results tests/smoke/inputs
