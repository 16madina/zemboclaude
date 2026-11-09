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

Le plateau les charge par défaut ; `?model=robot` remet l'ancien personnage d'essai. Leurs mouvements sont calculés par `src/human.ts` : marche, respiration, salut, pointer, applaudir, oui / non, clignements, sourire et lèvres. Ils seront remplacés par des animations Mixamo, plus naturelles, sur le même squelette.

## Ce qui est provisoire

- **Mouvements.** Ils sont calculés en attendant les animations Mixamo (il faut un compte Adobe gratuit).
- **Voix.** La synthèse vocale de macOS (`say`), sur ce Mac seulement. Sur le serveur, ce sera Azure Speech (voix fr-FR avec les visèmes) ou ElevenLabs / Cartesia.
- **Bouche.** Elle s'ouvre selon le volume de la voix. Avec Azure, ce seront de vrais visèmes.
