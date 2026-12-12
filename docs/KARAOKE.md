# Zembo Karaoke (« Karaoké Live »)

Un mode de live à part entière, posé sur l'infrastructure commune des lives de Zembo. On y entre par le menu « + » → Talk Show → **Karaoké Live**.

Ce document dit : ce qui a été réutilisé, comment le module est construit, ce que le SDK audio/vidéo actuel permet ou non, l'étude du Duo, la forme des données, et ce qu'il reste à vérifier sur de vrais téléphones.

---

## 1. Ce qui existait et ce qui est réutilisé

| Besoin | Brique existante réutilisée telle quelle |
|---|---|
| Vidéo et son en direct | LiveKit : `src/live/media.tsx` (`useLiveMedia`, `CameraFeed`), jeton donné par la fonction `livekitToken` |
| Monter / descendre de scène, droit d'envoyer caméra et micro | `src/live/stage.ts` (`useStage`) + fonction `liveStageChanged` |
| Mise à l'antenne, nombre de spectateurs, live terminé | `src/live/onair.ts` (`useHostOnAir`, `useOnAirLive`, `useWatching`) |
| Commentaires, émojis, modération des messages | `useLiveChatFeed`, `sendLiveMessage`, `EmojiSheet`, `useMessageMenu`, `useChatAccess` |
| État partagé tenu par l'hôte, actions des participants | `src/games/gameSync.ts` (`publishGame`, `useGameState`, `sendMove`, `useMoves`) |
| Invitations, partage, signalement | `InviteSheet`, `LiveShareSheet`, `useSafety` |
| Feuilles, pastilles, badge LIVE, messages éphémères, émojis qui s'envolent | `src/talk/LiveKit.tsx` |
| Cadeaux | `SlamActionSheet` (affichés seulement quand `GIFTS` sera activé dans `src/lib/features.ts`) |

**Comment Slam Thérapie diffuse la musique aujourd'hui.** Il ne la diffuse pas : chaque téléphone joue la mélodie de son côté, à partir d'une heure de début commune (`perf.startAt`). Seule la voix passe par le live. Les « paroles karaoké » de Slam (`LyricsPanel`) avancent avec le chrono, pas avec la musique. Le karaoké ne pouvait donc pas reprendre ces deux pièces : il a son propre lecteur et son propre moteur de paroles. Slam Thérapie n'a pas été modifié.

## 2. Le module `src/karaoke/`

```
types.ts                      formes de données communes (chanson, droits, paroles, salle, performance, file, battle…)
catalog/
  KaraokeProvider.ts          interface commune à tous les fournisseurs
  MusicCatalogService.ts      catalogue unifié : recherche, fusion des doublons, sections, droits, favoris, demandes
  rights.ts                   droits musicaux : tout ce qui n'est pas autorisé est bloqué
  MockKaraokeProvider.ts      fournisseur de démonstration (+ demoSongs.json, demoAssets.ts)
  ZemboOriginalsProvider.ts   catalogue Zembo (collection karaokeOriginals)
  RemoteKaraokeProvider.ts    base des fournisseurs sous contrat : tout passe par le serveur Zembo
  KaraFunProvider.ts          préparé, éteint
  StingrayProvider.ts         préparé, éteint
  index.ts                    le catalogue tel qu'il tourne dans l'app
lyrics/LyricsSynchronizationEngine.ts   formats de paroles → forme interne ; ligne et mot en cours pour une position
player/KaraokePlayer.ts       lecteur indépendant (charger, lire, pause, reprise, arrêt, position, erreurs, fin)
player/expoAudioBackend.ts    adaptateur vers expo-audio
audio/KaraokeAudioMixer.ts    mixeur : ce que le SDK permet aujourd'hui, et la place du module natif
session/
  performance.ts              états d'une performance (WAITING … ERROR) et passages autorisés
  queue.ts                    file d'attente
  battle.ts                   battle et votes
  sync.ts                     synchronisation chanteur → spectateurs
  session.ts                  KaraokeSessionState et tout ce que l'hôte peut y faire
  useKaraokeSession.ts        l'état de la salle en direct (hôte arbitre, participants)
  useKaraokePlayback.ts       musique et paroles sur chaque téléphone
ui/                           paroles, choix de chanson, file d'attente, réglages audio
KaraokeSetup.tsx              création de la salle
KaraokeRoom.tsx               la salle en direct
__tests__/karaoke.test.ts     41 tests des parties pures
```

Fichiers existants modifiés : `App.tsx`, `src/talk/TalkShowPicker.tsx` (troisième carte), `src/live/onair.ts` (format `karaoke`), `src/live/LiveSwiper.tsx` (ouverture côté spectateur), `src/live/LiveFeedCard.tsx` (icône), `src/components/CreateSheet.tsx` (texte), `firestore.rules` et `functions/index.js` (**préparés, non déployés**).

## 3. Ce que permet le SDK audio/vidéo actuel (point 9 du cahier des charges)

Vérifié dans le code des versions installées : `@livekit/react-native` 3.1.0, `@livekit/react-native-webrtc` 150.1.1, `livekit-client` 2.23.0, `expo-audio` 58.0.11.

1. **Depuis l'app (JavaScript), on ne peut pas mélanger une musique au son du micro envoyé dans le live.** Il n'existe aucune fonction pour fournir du son à la piste audio publiée ; `publishTrack` attend une piste créée par le téléphone (micro, caméra, écran).
2. **C'est possible en natif.** Sur iPhone, le moteur audio du SDK (AVAudioEngine) appelle `configureInputFromSource:toDestination:` au moment où il branche le micro : c'est là qu'on peut ajouter un lecteur et un mélangeur. Dans la version installée, ce point d'accroche est vide (`AudioDeviceModuleObserver.m`). Sur Android, `WebRTCModuleOptions.audioDeviceModule` permet de remplacer le module audio. Dans les deux cas il faut un **module natif Zembo** (comme `modules/zembo-face` pour le suivi du visage), donc reconstruire l'app, puis régler et tester sur de vrais téléphones.
3. **Le mixage côté serveur ne convient pas.** Si un serveur diffuse l'instrumental, le chanteur l'entend avec le retard du réseau et chante dessus ; sa voix repart avec un deuxième retard. Chez les spectateurs, la voix arrive donc en retard sur la musique d'environ deux trajets réseau.
4. **Le simulateur iPhone ne publie pas de micro** : tout ce qui touche à la voix ne se vérifie que sur de vrais téléphones.

### Ce qui est en place : « lecture locale synchronisée »

- Le chanteur entend l'instrumental **dans ses écouteurs**. Son micro n'envoie que sa voix. La musique n'est jamais jouée au haut-parleur pour être reprise par le micro : l'app demande les écouteurs avant chaque chanson.
- Le téléphone du chanteur est l'horloge de la chanson. Il envoie chaque seconde, par le canal de données de la salle vidéo, un repère : « la musique est à telle position » (négative pendant le décompte).
- Chaque spectateur joue l'instrumental **sur son téléphone**, calé sur la voix qu'il reçoit : position du repère + temps écoulé depuis sa réception − retard de la voix − retard des écouteurs du chanteur. Une seule musique par téléphone : **pas de double diffusion**.
- Petite dérive (45 à 350 ms) : rattrapée en jouant 4 % plus vite ou plus lentement. Gros écart (arrivée en cours, reconnexion) : saut direct. Plus de repères pendant 4,5 s : la musique du spectateur se met en pause, puis reprend au repère suivant.
- Les paroles lisent la position **du lecteur de chaque téléphone** : chacun voit les mots au moment de ce qu'il entend.

Limites connues de cette solution, à mesurer sur téléphones réels :
- le retard de la voix (`DEFAULT_VOICE_LAG_MS = 180` dans `session/sync.ts`) est une valeur de départ, pas une mesure ;
- le retard des écouteurs Bluetooth du chanteur se règle à la main (Réglages audio → Décalage des écouteurs) ;
- le volume du micro, la réverbération, la tonalité et le tempo ne sont pas réglables sans le module natif (affichés « Bientôt ») ;
- la voix guide n'est entendue que par le chanteur ;
- si le chanteur n'a pas d'écouteurs, la musique de son haut-parleur peut repartir dans son micro.

### La cible : un seul flux mixé (module natif `ZemboKaraokeAudio`)

Instrumental + micro + voix guide → mixage sur le téléphone du chanteur → encodage → live → spectateurs. Les spectateurs ne jouent plus rien eux-mêmes (`delivery: 'singer-mix'`), et leurs paroles suivent les repères reçus. Tout le reste du module est déjà écrit pour ce cas : il suffit que `createKaraokeMixer()` rende le mixeur natif. À prévoir : horodatage des flux, tampon adapté, correction de dérive entre l'horloge du lecteur et celle du micro, recalage après interruption (appel, changement de sortie audio).

## 4. Étude technique du Duo (préparé, pas activé)

Le live vidéo actuel ne suffit pas pour deux personnes qui chantent **en même temps** à distance : chacun entend l'autre avec 150 à 400 ms de retard, donc personne ne peut se caler sur l'autre. `MODE_ENABLED.duo` est à `false` et la carte Duo affiche « Bientôt ». Ce qu'il faudra :

1. **Horloge musicale commune.** Une heure de départ partagée et une estimation de l'écart d'horloge de chaque téléphone avec le serveur (plusieurs allers-retours, on garde le plus court).
2. **Deux instrumentaux synchronisés.** Chaque chanteur joue l'instrumental chez lui sur cette horloge ; aucun n'écoute la musique de l'autre.
3. **Horodatage des voix.** Chaque voix part avec la position de la chanson au moment où elle a été captée (c'est déjà la forme des repères de `session/sync.ts`).
4. **Compensation de latence.** Pour chaque chanteur : retard de ses écouteurs + retard d'entrée de son micro, mesurés par un test (un clic joué puis réentendu).
5. **Mixage.** Les deux voix sont recalées sur la position de la chanson puis mélangées avec un seul instrumental : soit par un serveur qui reçoit les deux voix horodatées, soit sur le téléphone de chaque spectateur.
6. **Monitoring.** Chaque chanteur n'entend pas l'autre en direct (trop tard pour être utile) : soit il ne l'entend pas, soit il l'entend avec un retard d'une mesure entière, ce qui convient aux questions-réponses mais pas à l'unisson.
7. **Côté spectateur.** Paroles et musique suivent la position du flux mixé, comme en solo.

En attendant : des **duos alternés** sont possibles avec ce qui existe (deux chanteurs sur scène, un seul micro ouvert à la fois, comme en Battle). L'emplacement de la deuxième voix existe déjà à l'écran (vignette) et dans les données (`Performance.partner`).

## 5. Données (base Firestore existante)

Le cahier des charges nomme des tables ; la base de Zembo est Firestore. Correspondance :

| Entité demandée | Où elle vit |
|---|---|
| `karaoke_rooms` | `onAir/karaoke-{uid hôte}` (live à l'antenne) + `lives/karaoke-{uid hôte}` (scène) |
| `karaoke_sessions` | `lives/{salle}/game/state` = `KaraokeSessionState`, publié par l'hôte |
| `karaoke_performances` | `state.performance` (en cours), `state.last` (terminée), puis une ligne dans `karaokeUsage` |
| `karaoke_queue` | `state.queue` ; les demandes arrivent par `lives/{salle}/moves/{uid}` |
| `karaoke_song_references` | type `SongRef` (clé, fournisseur, identifiant, titre, artiste, durée) : jamais le fichier ni les paroles |
| `karaoke_favorites` | sur le téléphone pour l'instant (AsyncStorage), par membre |
| `karaoke_song_requests` | `karaokeSongRequests/{id}` |
| `karaoke_battles` | `state.battle` |
| `karaoke_votes` | `lives/{salle}/moves/{uid}` (une voix par compte, lue par l'hôte seul), compteur dans `state.battle.tally` |
| `karaoke_provider_configurations` | `config/karaoke` (interrupteurs, écrits par le serveur) ; les clés restent dans les secrets du serveur |
| `karaoke_usage_logs` | `karaokeUsage/{id}` : chanson, fournisseur, salle, performance, chanteur, début, durée jouée, pays, pic de spectateurs, mode |
| Zembo Originals | `karaokeOriginals/{id}` (titre, artiste, pochette, instrumental, voix guide, paroles LRC, pays, droits, date de fin, active) |

Les règles de sécurité de ces collections sont écrites dans `firestore.rules` mais **pas déployées**. Tant qu'elles ne le sont pas : la salle ne peut pas être mise à l'antenne (format `karaoke` refusé par les règles en service), donc pas d'apparition sur l'accueil, pas de chat, pas de spectateurs ; les demandes de chansons et le journal d'utilisation sont refusés en silence.

## 6. KaraFun et Stingray

Les deux adaptateurs existent et sont **éteints** (`DEFAULT_FLAGS`). Ils ne contiennent aucune adresse ni aucun identifiant de fournisseur : rien n'a été inventé. Quand les accès et les contrats seront là :

1. écrire côté serveur (fonctions Zembo) la passerelle `ProviderGateway` : clés dans les secrets, authentification, renouvellement des jetons, recherche, métadonnées, lecture sécurisée, paroles, restrictions de pays, erreurs, limitation des requêtes, suivi de l'utilisation, d'après les documentations officielles ;
2. traduire leurs réponses vers les formes de `types.ts` (les paroles passent par `normalizeLyrics`) ;
3. donner la passerelle aux adaptateurs dans `catalog/index.ts` et allumer l'interrupteur du fournisseur.

Aucune diffusion publique d'un catalogue sans contrat qui l'autorise : `rights.ts` bloque tout usage non autorisé (pays, date de fin, lecture, diffusion publique, paroles, cadeaux, enregistrement, rediffusion).

## 7. Pistes de démonstration

`scripts/karaoke-demo-tracks.py` fabrique six musiques (et une voix guide) à partir de `src/karaoke/catalog/demoSongs.json`. Tout est généré ; les paroles ont été écrites pour Zembo ; les artistes sont inventés. La grosse caisse tombe sur chaque temps et les paroles sont calées sur ces temps : si un mot s'allume avant ou après le coup, la synchronisation est décalée. C'est l'outil de mesure pour les tests sur téléphones.

## 8. Tests

`npx tsx --test src/karaoke/__tests__/karaoke.test.ts` : paroles (formats, mot par mot, pause, reprise, saut, changement de chanson), catalogue (recherche, doublons, sections, droits, fournisseurs éteints, favoris, demandes), lecteur, états d'une performance, file d'attente, battle et votes, synchronisation (arrivée en cours, repères dans le désordre, coupure, reprise, dérive), salle complète (Party, Battle), journal d'utilisation.

### À faire sur de vrais téléphones (iPhone et Android), impossible au simulateur

- [ ] le chanteur entend l'instrumental dans ses écouteurs et le public entend sa voix calée sur la musique
- [ ] mesurer l'écart voix / musique chez un spectateur avec la piste « Lumière d'Abidjan », puis régler `DEFAULT_VOICE_LAG_MS`
- [ ] écouteurs filaires, puis Bluetooth (régler « Décalage des écouteurs »)
- [ ] sans écouteurs : vérifier ce que le micro reprend
- [ ] « Mode chant » sur iPhone : les notes tenues ne sont plus coupées
- [ ] un spectateur arrive en cours de chanson
- [ ] pause et reprise par le chanteur, puis par l'hôte
- [ ] changement de chanson, changement de chanteur, plusieurs chansons de suite
- [ ] perte de connexion du chanteur, puis d'un spectateur ; reconnexion
- [ ] appel téléphonique pendant une chanson (interruption audio iOS et Android)
- [ ] file d'attente à plusieurs, invitation directe, « Je suis prêt »
- [ ] Battle complète avec vote du public
- [ ] commentaires, applaudissements, réactions pendant une chanson

## 9. Pas encore fait

- le module natif de mixage (un seul flux pour les spectateurs) ;
- l'écran d'administration de Zembo Originals (le fournisseur et les règles existent ; il manque le formulaire d'ajout et l'envoi des fichiers) ;
- l'image de couverture de la salle ;
- les favoris dans la base (ils sont sur le téléphone) ;
- la vérification « abonné de l'hôte » côté hôte (elle est faite sur le téléphone du spectateur) ;
- la passerelle serveur de KaraFun et de Stingray.
