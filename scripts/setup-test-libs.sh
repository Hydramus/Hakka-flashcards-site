#!/bin/sh
# Chromium (for `npm test`) needs libasound.so.2. If it's missing and you can't
# run `sudo npx playwright install-deps chromium`, this downloads the Ubuntu
# package without installing it and unpacks it under node_modules/.cache/pw-libs,
# which playwright.config.ts adds to the browser's library path.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEB_DIR="$ROOT/node_modules/.cache/pw-libs-deb"
mkdir -p "$DEB_DIR"
cd "$DEB_DIR"
apt-get download libasound2t64 2>/dev/null || apt-get download libasound2
dpkg -x "$(ls -t ./*.deb | head -1)" "$ROOT/node_modules/.cache/pw-libs"
echo "Unpacked libasound into node_modules/.cache/pw-libs"
