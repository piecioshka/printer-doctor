#!/usr/bin/env bash
# Builds the app and installs it into /Applications, replacing an older copy.
# NO_OPEN=1 skips launching the installed app.
set -euo pipefail
cd "$(dirname "$0")/.."

name="Printer Doctor"
target="/Applications/$name.app"

node scripts/build-info.js
./scripts/build-scan-helper.sh
npx electron-builder --mac --dir

# dist/ may hold older builds for other architectures (dist/mac, dist/mac-arm64): take the newest.
app=$(ls -td dist/*/"$name.app" 2>/dev/null | head -n 1)
if [[ -z "$app" ]]; then
  echo "Built app not found in dist/" >&2
  exit 1
fi

# A running copy would keep the old files open, so quit it first.
if pgrep -xq "$name"; then
  osascript -e "quit app \"$name\""
  for _ in {1..20}; do
    pgrep -xq "$name" || break
    sleep 0.5
  done
fi

rm -rf "$target"
ditto "$app" "$target"
echo "Installed: $target"
if [[ "${NO_OPEN:-}" != "1" ]]; then
  # A terminal inside VS Code passes ELECTRON_RUN_AS_NODE, which makes the app exit at once.
  env -u ELECTRON_RUN_AS_NODE open "$target"
fi
