#!/usr/bin/env bash
set -euo pipefail
out="$PWD/_site"
mkdir -p "$out/engine"
cp index.html manifest.webmanifest icon-*.png sw.js "$out/"
for f in *.css *.js; do if test -f "$f"; then cp "$f" "$out/"; fi; done
touch "$out/.nojekyll"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
rev=b60a57b7db9b3b7c559ee2616c01f5b613d0826f
curl -fsSL --retry 3 "https://codeload.github.com/nanomena/mikiri/tar.gz/$rev" | tar xz
cd "mikiri-$rev/bindings/web"
npx -y -p typescript@5.9.3 tsc -p tsconfig.build.json
bash build_wasm.sh
cp -R dist wgsl LICENSE "$out/engine/"
cd "$out/engine"
for f in MODEL-LICENSE.txt riichi-3p-2612.safetensors; do
  curl --retry 3 -fsSLO "https://github.com/nanomena/mikiri/releases/download/v2612/$f"
done
sha256sum -c <<'SUMS'
b11e4bdff0567412fb02aa0825bf3b4ffed9e3bde3f2703544c394a20b8e2f3b  MODEL-LICENSE.txt
a5e36dd77e476705a3f0f54f508a3d48d8472cf13945b261e148e90afb12ac24  riichi-3p-2612.safetensors
SUMS
cat MODEL-LICENSE.txt
echo 'Original unmodified model. Miai Mahjong by nanomena. Miai Model License 1.0.' > NOTICE.txt
