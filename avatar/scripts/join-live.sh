#!/bin/zsh
# Fait entrer le plateau 3D (Deena ou Yves) dans le live « Défi des Champions » en cours.
# Les clés LiveKit sont demandées ici, dans le terminal ; elles ne sont enregistrées nulle part.
#   scripts/join-live.sh            → Deena
#   scripts/join-live.sh yves       → Yves
cd "$(dirname "$0")/.."
export LIVEKIT_URL="${LIVEKIT_URL:-wss://zembo-natif-xkioeu01.livekit.cloud}"
if [[ -z "$LIVEKIT_API_KEY" ]]; then
  read "LIVEKIT_API_KEY?Clé LiveKit (API Key) : "
  export LIVEKIT_API_KEY
fi
if [[ -z "$LIVEKIT_API_SECRET" ]]; then
  read -s "LIVEKIT_API_SECRET?Secret LiveKit (API Secret, ne s'affiche pas) : "
  echo
  export LIVEKIT_API_SECRET
fi
node scripts/join-live.mjs "${1:-deena}"
