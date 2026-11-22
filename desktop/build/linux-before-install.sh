#!/bin/sh
set -eu
incoming="@VERSION@"
installed="$(dpkg-query -W -f='${Version}' servus-desktop 2>/dev/null || true)"
if [ -n "$installed" ] && dpkg --compare-versions "$installed" gt "$incoming"; then
  echo "A newer Servus ($installed) is already installed. Refusing downgrade to $incoming." >&2
  exit 1
fi
