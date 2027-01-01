#!/usr/bin/env bash
# Builds the image twice from scratch and fails unless both builds produce the
# same image digest. File timestamps are pinned to the commit time, so any
# difference is a real difference in content.
set -euo pipefail

cd "$(dirname "$0")/.."

commit="$(git rev-parse HEAD)"
epoch="$(git log -1 --format=%ct)"
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

build() {
  SOURCE_DATE_EPOCH="$epoch" docker buildx build . \
    --no-cache \
    --provenance=false \
    --build-arg "GIT_COMMIT=$commit" \
    --output "type=oci,dest=$workdir/$1.tar,rewrite-timestamp=true" \
    --metadata-file "$workdir/$1.json" \
    >"$workdir/$1.log" 2>&1 || { cat "$workdir/$1.log"; exit 1; }
  sed -n 's/.*"containerimage.digest": *"\([^"]*\)".*/\1/p' "$workdir/$1.json"
}

first="$(build first)"
second="$(build second)"

echo "first build:  $first"
echo "second build: $second"

if [ -z "$first" ] || [ "$first" != "$second" ]; then
  echo "The two builds differ. The image is not reproducible." >&2
  exit 1
fi
echo "Both builds produced the same image."
