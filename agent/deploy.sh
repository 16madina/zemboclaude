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
KEY="${KEY//[[:space:]]/}"
KEY="${KEY#Token}"
if [[ "$KEY" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}- || ( ${#KEY} -eq 32 && "$KEY" =~ ^[0-9a-fA-F]+$ ) ]]; then
  echo "❌ Ceci est l'IDENTIFIANT de la clé (ou du projet), pas la clé secrète."
  echo "   Dans Deepgram : API Keys → Create a New API Key → copie la longue clé affichée juste après la création."
  exit 1
fi
# vérification directe auprès de Deepgram (la clé n'est jamais affichée)
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Token $KEY" https://api.deepgram.com/v1/projects)
if [[ "$CODE" != "200" ]]; then
  echo "❌ Deepgram refuse cette clé (code $CODE, ${#KEY} caractères)."
  echo "   Crée une nouvelle clé dans Deepgram (API Keys → Create a New API Key) et copie-la tout de suite avec le bouton Copy."
  exit 1
fi
echo "✓ Deepgram accepte la clé."

if [[ -f livekit.toml ]]; then
  lk agent update-secrets --subdomain "$SUB" --secrets "DEEPGRAM_API_KEY=$KEY" --overwrite . && lk agent deploy --subdomain "$SUB" .
else
  lk agent create --subdomain "$SUB" --secrets "DEEPGRAM_API_KEY=$KEY" .
fi
unset KEY
echo ""
echo "✅ Agent des sous-titres en ligne sur le projet Zembo. Tu peux revenir dans Claude."
