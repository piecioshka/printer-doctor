#!/usr/bin/env bash
# Compiles native/scan-helper.swift into native/build/scan-helper, a universal binary (arm64 and
# x86_64) signed ad hoc. Does nothing when the binary is newer than its source, and skips systems
# other than macOS (the tests there run on fixtures and never scan).
set -euo pipefail
cd "$(dirname "$0")/.."

source="native/scan-helper.swift"
out="native/build/scan-helper"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "scan-helper: skipped (macOS only)"
  exit 0
fi
if [[ -x "$out" && "$out" -nt "$source" ]]; then
  exit 0
fi

mkdir -p native/build
for arch in arm64 x86_64; do
  # The helper uses nothing that needs Swift's back-deployment libraries, and the Command Line
  # Tools ship them without an Intel slice, so they are left out.
  swiftc -O -target "$arch-apple-macos12" -runtime-compatibility-version none "$source" -o "$out-$arch"
done
lipo -create "$out-arm64" "$out-x86_64" -output "$out"
rm "$out-arm64" "$out-x86_64"
codesign --force --sign - "$out"
echo "scan-helper: built $out"
