#!/bin/zsh
# Met en ligne l'agent des sous-titres de Mic d'Or sur le projet LiveKit Cloud de Zembo (zembo-natif).
# La clé Deepgram est tapée ici, cachée ; elle part directement dans les secrets de LiveKit Cloud.
set -e
cd "$(dirname "$0")"
SUB=zembo-natif-xkioeu01

if ! lk project list 2>/dev/null | grep -q "$SUB"; then
  echo ""
  echo "1/2 · Connexion au projet LiveKit de Zembo"
  echo "    Une page va s'ouvrir dans ton navigateur : connecte-toi à LiveKit Cloud et choisis le projet « zembo-natif »."
  echo ""
  lk cloud auth
fi
if ! lk project list 2>/dev/null | grep -q "$SUB"; then
  echo ""
  echo "Le projet Zembo (zembo-natif) n'est pas dans la liste. Relance ce script et choisis bien « zembo-natif » dans le navigateur."
  exit 1
fi

echo ""
echo "2/2 · Colle ta clé Deepgram puis appuie sur Entrée (elle ne s'affiche pas) :"
read -rs "KEY?Clé Deepgram : "
echo ""
if [[ ${#KEY} -lt 20 ]]; then
  echo "Cette clé paraît trop courte. Relance le script et colle la clé complète."
  exit 1
fi

if [[ -f livekit.toml ]]; then
  lk agent update-secrets --subdomain "$SUB" --secrets "DEEPGRAM_API_KEY=$KEY" --overwrite . && lk agent deploy --subdomain "$SUB" .
else
  lk agent create --subdomain "$SUB" --secrets "DEEPGRAM_API_KEY=$KEY" .
fi
unset KEY
echo ""
echo "✅ Agent des sous-titres en ligne sur le projet Zembo. Tu peux revenir dans Claude."
