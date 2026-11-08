#!/bin/zsh
# Met en ligne l'agent des sous-titres de Mic d'Or sur le projet LiveKit Cloud de Zembo (zembo-natif).
# La clé (AssemblyAI ou Deepgram) est tapée ici, cachée ; elle part directement dans les secrets de LiveKit Cloud.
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
echo "2/2 · Colle ta clé (AssemblyAI ou Deepgram) puis appuie sur Entrée (elle ne s'affiche pas) :"
read -rs "KEY?Clé : "
echo ""
KEY="${KEY//[[:space:]]/}"
KEY="${KEY#Token}"
# on demande à chaque service s'il reconnaît la clé (elle n'est jamais affichée)
NAME=""
if [[ "$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: $KEY" "https://api.assemblyai.com/v2/transcript?limit=1")" == "200" ]]; then
  NAME=ASSEMBLYAI_API_KEY; echo "✓ AssemblyAI accepte la clé."
elif [[ "$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Token $KEY" https://api.deepgram.com/v1/projects)" == "200" ]]; then
  NAME=DEEPGRAM_API_KEY; echo "✓ Deepgram accepte la clé."
else
  echo "❌ Ni AssemblyAI ni Deepgram n'acceptent cette clé (${#KEY} caractères)."
  echo "   Vérifie que tu as copié la clé en entier, depuis la page des clés (API Keys) du service."
  exit 1
fi

if [[ -f livekit.toml ]]; then
  lk agent update-secrets --subdomain "$SUB" --secrets "$NAME=$KEY" . && lk agent deploy --subdomain "$SUB" .
else
  lk agent create --subdomain "$SUB" --secrets "$NAME=$KEY" .
fi
unset KEY
echo ""
echo "✅ Agent des sous-titres en ligne sur le projet Zembo. Tu peux revenir dans Claude."
