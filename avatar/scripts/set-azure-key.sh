#!/bin/zsh
# Enregistre la clé Azure Speech pour le plateau 3D, sans l'afficher ni l'écrire dans Git.
# À lancer toi-même dans le Terminal :  zsh scripts/set-azure-key.sh
cd "$(dirname "$0")/.."
echo "Colle la CLÉ 1 de ta ressource Speech (elle ne s'affichera pas), puis Entrée :"
read -rs KEY
echo
echo "Région de la ressource (ex. westeurope ou francecentral) :"
read -r REGION
REGION=${REGION:-westeurope}
umask 077
printf 'AZURE_SPEECH_KEY=%s\nAZURE_SPEECH_REGION=%s\n' "$KEY" "$REGION" > .env.local
echo "Clé enregistrée dans avatar/.env.local (lisible par toi seule, hors Git). Région : $REGION"
