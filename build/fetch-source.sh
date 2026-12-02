#!/bin/bash
# Download a pinned source archive listed in sources.txt, verify its SHA-256
# and unpack it.
#
#   fetch-source.sh <name> <dest-dir>       unpack <name> into <dest-dir> (top-level dir stripped)
#   fetch-source.sh --download-all <dir>    only download + verify every archive into <dir>
#   fetch-source.sh --list                  print "name version sha256 archive" for every entry

set -euo pipefail

MANIFEST="${SOURCES_MANIFEST:-$(dirname "$(readlink -f "$0")")/sources.txt}"

entries() { grep -vE '^[[:space:]]*(#|$)' "$MANIFEST"; }

download() { # <sha256> <out-file> <url>...
  local sha="$1" out="$2"; shift 2
  local url
  for url in "$@"; do
    echo "fetch-source: $url" >&2
    if curl -fL --retry 5 --retry-delay 5 --connect-timeout 30 -o "$out.part" "$url"; then
      if echo "$sha  $out.part" | sha256sum -c --status -; then
        mv "$out.part" "$out"
        return 0
      fi
      echo "fetch-source: SHA-256 mismatch for $url" >&2
    fi
    rm -f "$out.part"
  done
  echo "fetch-source: could not fetch a verified copy of $(basename "$out")" >&2
  return 1
}

case "${1:-}" in
  --list)
    entries | awk '{print $1, $2, $3, $4}'
    ;;
  --download-all)
    dir="${2:?usage: $0 --download-all <dir>}"
    mkdir -p "$dir"
    entries | while read -r name version sha archive urls; do
      # shellcheck disable=SC2086
      download "$sha" "$dir/$archive" $urls
    done
    ;;
  ""|-h|--help)
    sed -n '2,8p' "$0"; exit 1
    ;;
  *)
    name="$1"; dest="${2:?usage: $0 <name> <dest-dir>}"
    line="$(entries | awk -v n="$name" '$1 == n' || true)"
    [ -n "$line" ] || { echo "fetch-source: unknown source '$name'" >&2; exit 1; }
    read -r _ version sha archive urls <<<"$line"
    tmp="$(mktemp -d)"
    # shellcheck disable=SC2086
    download "$sha" "$tmp/$archive" $urls
    mkdir -p "$dest"
    tar -xf "$tmp/$archive" -C "$dest" --strip-components=1
    rm -rf "$tmp"
    echo "fetch-source: $name $version unpacked into $dest" >&2
    ;;
esac
