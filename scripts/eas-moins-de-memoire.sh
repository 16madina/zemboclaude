#!/bin/bash
# Construction Android chez Expo (4 processeurs, 16 Go) : ninja compile 6 fichiers C++ à la fois et le système finit par
# tuer le compilateur (« Killed », construction 7dbcaf14 du 2026-12-14). On le limite à 2 fichiers à la fois (3 ne suffisait pas : construction 8aca8cde).
# Lancé par « eas-build-post-install » (package.json). Ne fait jamais échouer la construction.
[ "$EAS_BUILD_PLATFORM" = "android" ] || exit 0
SDK="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
V="3.22.1" # la version demandée par React Native et ses modules
BIN="$SDK/cmake/$V/bin/ninja"
if [ ! -x "$BIN" ]; then
  for m in "$SDK"/cmdline-tools/*/bin/sdkmanager; do
    [ -x "$m" ] && (yes 2>/dev/null | "$m" "cmake;$V" >/dev/null 2>&1) && break
  done
fi
if [ -x "$BIN" ] && [ ! -e "$BIN.vrai" ]; then
  if mv "$BIN" "$BIN.vrai" && printf '#!/bin/bash\nexec "%s" -j2 "$@"\n' "$BIN.vrai" > "$BIN" && chmod +x "$BIN" && "$BIN" --version >/dev/null 2>&1; then
    echo "ninja limité à 2 fichiers à la fois"
  else
    mv -f "$BIN.vrai" "$BIN"
    echo "ninja laissé comme avant"
  fi
else
  echo "ninja introuvable ou déjà réglé : rien de changé"
fi
exit 0
