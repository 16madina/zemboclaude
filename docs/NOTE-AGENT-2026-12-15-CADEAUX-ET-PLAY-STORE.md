# Note pour l'agent de Zembo — cadeaux animés et Google Play (2026-12-15)

Écrite par Claude, depuis une conversation ouverte dans le dossier de WIPP. Madina continue ici, dans Zembo.
Réponds-lui en français simple, sans jargon.

## Où est le travail
- Branche **`feat/web-preview`** (partie de `defi-v2-en-cours`, 7bffb6d). Elle n'est pas encore fusionnée.
- Sur le Mac, elle est ouverte dans un dossier à part : `~/Developer/zembo-cadeaux` (un « worktree » de `~/Developer/zemboclaude`).
  Git refuse d'ouvrir la même branche dans les deux dossiers : travaille dans `zembo-cadeaux`, ou fusionne dans `defi-v2-en-cours`.
- Le dépôt GitHub était encore **public** le 2026-12-15 : chercher les secrets avant chaque push, et le rappeler à Madina.

## Ce qui est fait

### 1. Démarrage réparé sur iPhone
La branche venue du Windows marchait sur le web et plantait sur téléphone : Metro lisait canvaskit (`fs` introuvable).
Le démarrage est séparé : `src/lib/boot.ts` (téléphone) et `src/lib/boot.web.ts` (web).

### 2. Format des cadeaux, VALIDÉ par Madina (modèle : le Lion)
Elle veut ce format pour **toutes** les animations, les actuelles (à refaire) et les prochaines.
- Vidéo **16:9, 6 s, avec un vrai décor**. L'animal arrive de la droite en courant, s'arrête au centre, fait son action (rugissement…).
  Il est entier de la tête aux pattes, avec de l'espace au-dessus de la tête et un sol en bas.
- Placement **comme sur TikTok** : jusqu'en bas de l'écran, **devant les commentaires, derrière les boutons** du live ; décor plein ;
  long fondu en haut, pour ne pas ressembler à une image posée.
- Refusé par Madina, ne pas y revenir : vidéo verticale coupée, décor transparent, bande flottante « découpée, collée », fond noir sans décor.

Code : `src/gifts/GiftFx.tsx` (`wide: true`, `focus` = part coupée à gauche, `WIDE_ZONE`, `WIDE_VIDEO`, `WIDE_SCENE`) et
`src/live/LiveDock.tsx` (une couche par live, posée dans la barre du bas ; `playGiftFx(cadeau, idDeLaBarre)`).
Le fondu du haut reconnaît l'animal à ses couleurs chaudes : à ajuster pour l'Éléphant et le Phénix (bleus, blancs).

### 3. Vérifié, et pas encore vérifié
- Vu dans le simulateur, dans un live normal en **Répétition** (spectateur) : placement, fondu, boutons devant.
- Installé et ouvert sur l'iPhone 15 Pro Max de Madina (remplace la version TestFlight). L'iPhone 12 a encore les anciennes animations.
- **Pas vérifié** : le son, la fluidité sur téléphone, un live avec caméra, l'envoi d'un téléphone à l'autre, les autres formats de live
  (Table, Karaoké, Slam, Micro Ouvert, Lettres d'Or, Mot d'Or, Défi), et Android.
- La mise à jour EAS `development` (84eef325) contient une version **ancienne** des cadeaux. Rien n'a été publié sur `production`.

### 4. Construire pour l'iPhone sur ce Mac
- `ios/` n'est pas dans Git. Celui de `zembo-cadeaux` est réglé en Release, canal `development` (cadeaux de test visibles).
- Xcode 26.2 refuse une ligne d'`expo-modules-jsi`. Après chaque `npm install` :
  `patch -p1 < docs/correctifs/expo-modules-jsi-xcode-26.2.patch`
- Avant d'installer sur un téléphone, vérifier que Madina n'est pas en live : l'installation ferme l'app.

## À faire maintenant : Google Play

Lu dans la Play Console le 2026-12-15. Rien n'a été envoyé ni enregistré.
La version **1003 (2.0.0)** est en brouillon en Production, bloquée par **une erreur** : la déclaration des services de premier plan.

1. **`FOREGROUND_SERVICE_MEDIA_PROJECTION` (partage d'écran)** : cocher « Projection de contenu multimédia et de contenu, diffusion en
   continu » et donner le **lien d'une vidéo**.
2. **`FOREGROUND_SERVICE_MEDIA_PLAYBACK`** : choix « Lecture multimédia », « Affichage de l'incrustation d'image », « Autre ».
   Cette autorisation venait d'expo-audio ; elle est déjà retirée du code pour la 1004 (`app.config.js`, commit 7bffb6d).
   La 1004 n'est pas dans Téléchargements : elle semble ne pas avoir été construite.
3. **Statut de commerçant au niveau de l'appli** : à déclarer par Madina elle-même.

### Étape A — Filmer le partage d'écran (Madina a un téléphone Android)
- Elle active le débogage USB, branche le téléphone et accepte le message. `adb` :
  `/opt/homebrew/share/android-commandlinetools/platform-tools/adb`
- Fichier d'essai prêt, fait à partir de la 1003 : `~/Developer/outils-android/zembo-essai-1003.apk` (signé avec une clé d'essai).
  La connexion Google peut échouer avec cette signature : se connecter par e-mail. Si un autre Zembo est déjà installé, Android refusera
  la mise à jour : demander à Madina avant de désinstaller.
- À filmer : lancer un live, « Partager l'écran », l'accord d'Android, sortir de Zembo, la notification, le live vu d'un autre téléphone,
  puis arrêter le partage. La Répétition n'existe pas dans cette version : ce sera un **vrai live**, la prévenir.
- Vidéo à mettre en ligne par Madina (YouTube, « non répertoriée »), puis coller le lien dans la déclaration.

### Étape B — Live miniature (image dans l'image), demandé par Madina
- **Seulement quand on sort de l'app**, comme TikTok. **Jamais** de bouton ni de geste pour réduire un live dans l'app.
- Aujourd'hui : seulement sur iPhone, pour l'hôte qui partage son écran (`floatAvailable`, `modules/zembo-face`), et absent de la version
  des magasins. Rien sur Android.
- Android : piste à vérifier, l'image dans l'image de l'activité (`supportsPictureInPicture`, entrée automatique en quittant l'app
  pendant un live). Elle devrait marcher sans `MEDIA_PLAYBACK` ; à confirmer dans la documentation de Google.
- iPhone : attention au mode « voip », retiré exprès pour Apple (règle 2.5.4, voir `app.config.js`).

### Étape C — Construire et envoyer
- Il faut une nouvelle construction Android (numéro plus grand que 1003) pour retirer `MEDIA_PLAYBACK` et ajouter le live miniature.
- Le Mac n'a qu'environ 6 Go libres, et le cache Gradle a été vidé le 2026-12-15 avec l'accord de Madina : il se retéléchargera.
  Faire de la place, ou construire sur son Windows (`docs/NOTE-CLAUDE-WINDOWS-ANDROID.md`). Les constructions Expo gratuites de décembre
  sont épuisées.
- **Rien ne part chez Google sans un « Oui, publie » clair de Madina.**

## Ensuite : refaire les cinq autres cadeaux
Dragon, Éléphant, Aigle, Phénix, Panthère. Madina fournit une image 16:9 avec décor dans Grok (onglet Imagine), on écrit la demande.
Le Lion est en 480p ; proposer le 720p pour la version finale (peut coûter plus de crédits, lui demander).
Demande qui a marché pour le Lion, à adapter :

> Keep exactly this background for the entire video: [décor]. Camera completely fixed, no zoom, no cuts. The video starts on the empty
> scene, no [animal]. 0-2 s: this exact [animal, description] enters from the RIGHT edge of the frame, running powerfully toward the left.
> At 2 s it stops exactly in the CENTER of the frame and turns to face the camera. 2-4 s: [action]. 4-6 s: it stands proud in the center.
> The FULL BODY is always visible from the crown to the paws, never cropped, with a clear margin above the crown and below the paws.
> Sound: [sons]. Cinematic, smooth motion, high detail. No text.
