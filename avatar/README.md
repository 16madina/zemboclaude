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

**Pour que ça ne fasse pas robot.** L'animateur entre par le fond du plateau et vient vers la caméra de trois quarts ; il se tourne vers elle sur ses derniers pas, sans pivoter sur place. Il est déplacé à la vitesse exacte de son animation de marche (mesurée au chargement sur le pied posé au sol), il démarre et s'arrête en douceur, et ses pas ralentissent avec lui : les pieds ne patinent pas. Par-dessus l'animation, il respire, sa tête dérive lentement et marque les accents de sa voix, ses sourcils se lèvent sur les syllabes fortes et ses yeux bougent par petites saccades.

## Deena et Yves à partir d'une photo (MetaPerson)

Deena et Yves peuvent être des avatars créés à partir d'une photo dans MetaPerson Creator (export GLB : squelette Mixamo, 51 expressions ARKit, pose bras à l'horizontale, sans animations).

1. Poser l'export dans `public/models/deena-metaperson.glb` ou `public/models/yves-metaperson.glb`.
2. Lui reporter les animations, à partir des fichiers Mixamo d'origine (`characters/mixamo/`) :

```bash
node scripts/retarget-anims.mjs --mixamo characters/mixamo yves-metaperson
node scripts/retarget-anims.mjs --mixamo characters/mixamo deena-metaperson
```

Le script écrit `public/models/<nom>.anims.json` et contrôle que chaque os suit bien la source. Les fichiers Mixamo contiennent le mouvement du bassin (rebond de la marche, balancement au repos) et celui des doigts : c'est ce qui évite un corps qui glisse comme sur des rails. Sans ces fichiers, `node scripts/retarget-anims.mjs yves yves-metaperson` reprend les animations d'un personnage MakeHuman, mais celles-ci n'ont que les rotations des os.

3. Ouvrir `http://localhost:5174/?host=yves` ou `?host=deena` : quand le fichier `<prénom>-metaperson.glb` est là, c'est lui que le plateau charge ; sinon, le personnage MakeHuman.

`?model=<nom>` impose un fichier de `public/models` : `?host=yves&model=yves` remet le Yves MakeHuman, `?model=robot` l'ancien personnage d'essai.

Sur ces avatars, chaque visème Azure est recomposé avec les formes ARKit (`ARKIT_VISEME` dans `src/human.ts`), les bras sont baissés d'après la pose de livraison, et les matières brillantes sont rendues mates. Sans fichier d'animations, les mouvements calculés prennent le relais.

Ces fichiers restent hors Git : ils portent le visage d'une personne, et l'export gratuit de MetaPerson est réservé à l'essai (licence non commerciale). Les personnages MakeHuman (`deena.glb`, `yves.glb`) sont à garder : ce sont eux qui portent les animations à reporter.

## Ce qui est provisoire

- **Voix.** Azure Speech, avec Denise pour Deena et Henri pour Yves, plus les visèmes pour les lèvres. La clé est enregistrée par `scripts/set-azure-key.sh` dans `.env.local`, hors Git. Sans clé, c'est la voix de macOS qui sert de secours.

## Deena et Yves « dessin animé » (Meshy) — personnages par défaut

Créés sur meshy.ai (image → 3D, squelette Mixamo, animations), puis préparés par `characters/build_meshy.py` :
- animations Meshy (marche, révérence, bras levés, poing de victoire) et animations Mixamo du plateau (repos, parole, salut, applaudir, pointer, oui, non, déçu) ;
- la bouche peinte par Meshy est effacée de la texture, et un repère `MouthAnchor` est posé sur l'os de la tête : `src/mouth.ts` y dessine une bouche qui suit les visèmes d'Azure ;
- des repères `EyeAnchorL` / `EyeAnchorR` devant les yeux (peints eux aussi) : `src/lids.ts` y dessine les paupières qui se ferment quand l'animateur cligne des yeux, un peu tombantes quand il est déçu ;
- le logo de la casquette de Yves est effacé.

```bash
~/Applications/Blender.app/Contents/MacOS/Blender -b -noaudio --python characters/build_meshy.py -- \
    <fichier All_animation.fbx téléchargé sur Meshy> deena public/models --anims characters/mixamo
```

Le plateau charge `<prénom>-meshy.glb` en priorité, puis `<prénom>-metaperson.glb`, puis le personnage MakeHuman. `?model=…` impose un fichier ; `?cam=close` filme le visage en gros plan ; dans la console, `__zemboLids(1)` ferme les paupières pour les régler (`__zemboLids(null)` pour revenir aux clignements). Les fichiers Meshy restent hors Git.
