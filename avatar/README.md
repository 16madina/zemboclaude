# Plateau 3D du Défi des Champions (prototype, phase 0)

L'animateur (Deena ou Yves) en 3D, en pied, sur un plateau télé. Il est piloté par le jeu et diffusé dans le live comme le participant LiveKit « animateur ».

## Essayer sur ce Mac

```bash
cd avatar && npm install && npm run dev
```

Ouvrir ensuite `http://localhost:5174/?panel=1&host=deena`, ou `&host=yves`, puis « Ouvrir le plateau (son) » → « Émission d'essai ».

## Le faire entrer dans un live

Tape tes clés LiveKit dans le terminal. Elles ne sont jamais enregistrées dans le projet.

```bash
export LIVEKIT_API_KEY=…  LIVEKIT_API_SECRET=…
node scripts/run-headless.mjs http://localhost:5174 wss://<projet>.livekit.cloud "$(node scripts/token.mjs champions-<uid de l'hôte>)" deena
```

L'app affiche alors le plateau en plein écran à la place de l'avatar de démonstration. Le jeu envoie ses ordres sur le sujet `zembo-host` (voir `src/protocol.ts`) :

- entrer, dire, lire une question ;
- se taire au buzz ;
- regarder un candidat, réagir, célébrer.

## Deena et Yves (MakeHuman)

Les personnages sont créés par `characters/build_character.py`, avec Blender 4.5 et le module MakeHuman (MPFB 2), plus les packs gratuits (CC0) de la communauté MakeHuman. Ils comprennent :
- la peau, la tenue, les cheveux ;
- un squelette Mixamo ;
- les 22 visèmes Microsoft (les mêmes qu'Azure) et les 52 expressions ARKit.

```bash
~/Applications/Blender.app/Contents/MacOS/Blender -b -noaudio --python characters/build_character.py -- deena public/models --glb
~/Applications/Blender.app/Contents/MacOS/Blender -b -noaudio --python characters/build_character.py -- yves public/models --glb
```

Le plateau les charge par défaut ; `?model=robot` remet l'ancien personnage d'essai.

**Animations Mixamo.** Les 11 fichiers FBX téléchargés sur mixamo.com sont dans `characters/mixamo/`, hors de Git (licence Adobe : pas de redistribution des fichiers bruts). L'option `--anims characters/mixamo` les recopie sur le squelette des personnages : repos, marche, parole, salut, applaudir, pointer, pouce levé, oui, non, célébrer, déçu. Les fichiers Mixamo sont en pose « T » ; le script reproduit la direction de chaque os, ce qui corrige l'écart avec la pose de MakeHuman.

```bash
~/Applications/Blender.app/Contents/MacOS/Blender -b -noaudio --python characters/build_character.py -- deena public/models --glb --anims characters/mixamo
```

`src/human.ts` joue ces animations (repos, marche ou parole selon le moment ; gestes à la demande du jeu). Par-dessus : le regard vers les candidats, les clignements, le sourire et les lèvres (visèmes). Sans animations, des mouvements calculés prennent le relais.

## Ce qui est provisoire

- **Voix.** La synthèse vocale de macOS (`say`), sur ce Mac seulement. Sur le serveur, ce sera Azure Speech (voix fr-FR avec les visèmes) ou ElevenLabs / Cartesia.
- **Bouche.** Elle s'ouvre selon le volume de la voix. Avec Azure, ce seront de vrais visèmes.
