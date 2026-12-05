#!/usr/bin/env bash
# Captures read-only CUPS/USB diagnostics into test/fixtures/<scenario>/ and anonymizes them.
set -euo pipefail

scenario="${1:?usage: capture-fixtures.sh <scenario>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/test/fixtures/$scenario"
mkdir -p "$out"

lpstat -v > "$out/lpstat-v.txt" 2>&1 || true
lpstat -d > "$out/lpstat-d.txt" 2>&1 || true
ioreg -p IOUSB -l -w0 > "$out/usb.txt" 2>&1 || true
cp /var/log/cups/error_log "$out/error_log.txt" 2>/dev/null || : > "$out/error_log.txt"

for queue in $(lpstat -v | sed -n 's/^device for \([^:]*\):.*/\1/p'); do
  ipptool -tv "ipp://localhost/printers/$queue" get-printer-attributes.test > "$out/printer-$queue.txt" 2>&1 || true
  ipptool -tv "ipp://localhost/printers/$queue" "$root/src/system/get-jobs-all.test" > "$out/jobs-$queue.txt" 2>&1 || true
done

serials=$(lpstat -v | sed -n 's/.*serial=\([^ ]*\).*/\1/p' | sort -u)
hosts=$(printf '%s\n%s\n' "$(scutil --get LocalHostName 2>/dev/null || true)" "$(hostname)" | sort -u | sed '/^$/d')
sensitive=()
while IFS= read -r s; do [ -n "$s" ] && sensitive+=("$s"); done <<< "$serials"
while IFS= read -r h; do sensitive+=("$h"); done <<< "$hosts"
sensitive+=("$USER" "$HOME")
# The full name of the account: `id -F`, and what ioreg prints as the session long user name.
fullname="$(id -F 2>/dev/null || true)"
[ -n "$fullname" ] && sensitive+=("$fullname")

# Every UUID (urn:uuid values, ippusb device ids) maps to a deterministic dummy.
uuid_re='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
uuids=$(cat "$out"/*.txt | grep -oE "$uuid_re" | tr 'A-F' 'a-f' | sort -u || true)
uuid_n=0
while IFS= read -r u; do
  [ -n "$u" ] && sensitive+=("$u")
done <<< "$uuids"

escape() { printf '%s' "$1" | sed 's/[][\.*^$/|]/\\&/g'; }

for f in "$out"/*.txt; do
  for s in $serials; do sed -i '' "s/$(escape "$s")/X00000A0B000000/g" "$f"; done
  while IFS= read -r h; do sed -i '' "s/$(escape "$h")/example-mac/g" "$f"; done <<< "$hosts"
  # The repo path first, so the folders between home and the repo do not leak.
  sed -i '' "s/$(escape "$root")/\/Users\/jdoe\/printer-doctor/g" "$f"
  sed -i '' "s/$(escape "$HOME")/\/Users\/jdoe/g" "$f"
  sed -i '' "s/$(escape "$USER")/jdoe/g" "$f"
  [ -n "$fullname" ] && sed -i '' "s/$(escape "$fullname")/John Doe/g" "$f"
  sed -i '' -E 's/("kCGSessionLongUserNameKey"=")[^"]*(")/\1John Doe\2/' "$f"
  uuid_n=0
  for u in $uuids; do
    uuid_n=$((uuid_n + 1))
    sed -i '' -E "s/$u/00000000-0000-1000-8000-$(printf '%012d' "$uuid_n")/gI" "$f" 2>/dev/null \
      || sed -i '' "s/$u/00000000-0000-1000-8000-$(printf '%012d' "$uuid_n")/g" "$f"
  done
done

fail=0
for s in "${sensitive[@]}"; do
  [ -n "$s" ] || continue
  if grep -rqiF -- "$s" "$out"; then echo "LEAK: '$s' still present in $out" >&2; fail=1; fi
done
if grep -rEq '[A-Za-z0-9._%+-]+@gmail\.com|piecioshka' "$out"; then echo "LEAK: email or login in $out" >&2; fail=1; fi
[ "$fail" -eq 0 ] || exit 1
echo "Captured and anonymized fixtures in $out"
