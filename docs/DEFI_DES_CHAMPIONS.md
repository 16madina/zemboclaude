# Le Défi des Champions — étude technique et phase 1

_9 novembre 2026_

## 1. Audit rapide de Zembo

| Sujet | Ce qui existe | Réutilisé pour le Défi |
|---|---|---|
| App | Expo SDK 58 / React Native 0.88, iOS + Android (une seule base de code). Pas de version Web de l'app (seulement le site `zembo-claude.web.app`). | Oui |
| Serveur | **Firebase** (pas Supabase) : Firestore + Cloud Functions (europe-west1) + Storage. | Oui |
| Vidéo / audio en direct | **LiveKit Cloud** déjà intégré (`src/live/media.tsx`) : jeton créé par la fonction `livekitToken`, caméras, micros, messages de données entre téléphones. | Oui (caméras des candidats, micro prioritaire) |
| Scène et file d'attente | `src/live/stage.ts` : places sur scène, demandes (« Participer »), accepter / refuser, couper un micro, exclure. | Oui, tel quel |
| Mise à l'antenne | `src/live/onair.ts` : le live apparaît sur l'accueil, nombre de spectateurs, chat, modération (arrêt du live, filtre d'insultes). | Oui (nouveau format `champions`) |
| État de jeu | `src/games/gameSync.ts` : l'hôte publie l'état (`lives/{salle}/game/state`), les joueurs envoient leurs actions (`moves`). | Oui |
| Cadeaux / réactions | Lancers de la Zembo Table (rose, cœur, couronne, applaudissements…) `src/games/GameThrows.tsx`. | Oui (bouton cadeau) |
| Commentaires | Chat du live + feuille d'émojis + signaler / bloquer. | Oui |
| Partage | `LiveShareSheet` (amis, WhatsApp, Facebook…). | Oui |
| Animations | API `Animated` de React Native, `expo-linear-gradient`, `expo-video`, `@shopify/react-native-skia` (installé). Pas de Reanimated ni Lottie. | Animated + dégradés + vidéo |
| Sons | `src/games/sfx.ts` (sons créés pour Mot d'Or). | Oui |

**Point important.** Dans Lettres d'Or et Mot d'Or, c'est le téléphone de l'hôte qui arbitre. Pour le Défi, **le buzzer est arbitré par le serveur** (voir §6).

## 2. Proposition technique : LiveKit + animateur IA

Les sept briques séparées, comme demandé :

1. **Interface mobile** (`src/champions/*.tsx`) : plateau, candidats, questions, BUZZ, régie.
2. **Moteur de jeu** (`src/champions/engine.ts`) : fonctions pures. Il décide des questions, des points, des éliminations, de la finale et du champion. Il est indépendant de l'IA.
3. **Buzzer** (`src/champions/buzz.ts` + règles Firestore) : le premier buzz reçu par le serveur gagne.
4. **Agent conversationnel IA** (phase 3) : un agent **LiveKit Agents** (Python) rejoint la salle comme participant « Yves » ou « Deena ». Il écoute uniquement le candidat qui a la parole, parle à tout le monde et n'a aucun droit d'administration.
5. **Moteur d'avatar** (phase 1 : démonstration ; phase 4 : voir §3).
6. **Diffusion LiveKit** : déjà en place.
7. **Commentaires, cadeaux, participants** : briques Zembo existantes.

**Chaîne vocale recommandée** (phase 3) : la parole est transcrite par Deepgram (STT), le texte passe par Claude Haiku (LLM) pour les petites répliques, puis la voix est produite par ElevenLabs ou Cartesia (TTS).

- **Les questions sont lues mot pour mot** avec `session.say(texte)`, sans passer par l'IA : elle ne peut ni les reformuler ni inventer une réponse.
- **Coupure au buzz.** Le serveur désigne le gagnant, un message part dans la salle, et l'agent appelle `session.interrupt(force=True)`. LiveKit ne publie aucun chiffre pour ce délai. Estimation : 100 à 300 ms.
- **Coupure locale immédiate.** Pour que personne n'entende la fin de la phrase, chaque téléphone baisse aussi le son de l'animateur dès qu'il reçoit le buzz.
- **Ce que l'IA a le droit de faire** : réagir (« Aïcha, respire ! »), répéter la question, refuser poliment le hors-sujet, se taire quand l'hôte parle. Elle **ne touche jamais aux scores ni aux réponses** : elle reçoit les événements du moteur.
- **Pas de modèle « parole vers parole »** (OpenAI Realtime, Gemini Live). Ces modèles reformulent le texte, n'écoutent qu'un seul flux à la fois et sont plus difficiles à tenir au script.

## 3. Un vrai animateur 3D animé (mise à jour du 9 novembre)

Objectif : Deena ou Yves en pied, en 3D, sur le plateau :
- il entre sur scène, marche jusqu'au centre, s'arrête, regarde la caméra et salue ;
- il parle avec les lèvres synchronisées, bouge les mains, tourne la tête, sourit, applaudit ;
- il se tait dès qu'un candidat buzze.

**Ce qui a été vérifié dans la documentation des fournisseurs** (sources détaillées dans le rapport de recherche) :

- **Avatars vidéo du marché branchés sur LiveKit** (Tavus, Simli, Beyond Presence, Anam…) : visage ou buste qui parle. Aucun ne fait marcher le personnage.
  - LemonSlice propose des « poses » à déclencher (saluer, se tourner), en offre entreprise, à raison d'environ 6 secondes par pose. Il ne fait pas entrer le personnage sur scène.
  - Ces services ne répondent pas à la demande.
- **Plateformes de personnages 3D :**
  - Convai a des gestes du corps, mais pas de SDK React Native et sa propre chaîne vocale.
  - UneeQ : prix sur devis.
  - Inworld a arrêté ses avatars ; Soul Machines est en redressement judiciaire depuis février 2026.
- **Ready Player Me** n'existe plus (janvier 2026).
- **Lèvres synchronisées en français :** Azure Speech fournit, pour les voix fr-FR, les visèmes et 55 valeurs de visage à 60 images/s. ElevenLabs et Cartesia donnent le minutage des lettres et des sons.
- **Personnages :**
  - Reallusion Character Creator 5 + Headshot 3 (environ 500 $ en tout) crée un personnage réaliste d'après une photo, avec les 52 expressions ARKit. L'export GLB passe par Blender. Une licence de distribution est nécessaire pour l'utiliser dans une app.
  - Avaturn (photo vers avatar) est toujours actif.
  - Un artiste 3D coûte environ 2 000 à 8 000 € par personnage (estimation).
- **Animations :**
  - Mixamo : gratuit, usage commercial permis.
  - Capture à partir d'une simple vidéo : Move One (18 à 490 $/mois), DeepMotion, Rokoko Vision.

**Les 4 architectures possibles :**

| | 1. 3D sur chaque téléphone (react-native-filament) | 2. 3D dans une page web intégrée (WebView + three.js) | 3. **3D calculée sur un serveur, diffusée dans le live comme un participant LiveKit** | 4. Plateforme commerciale (LemonSlice, UneeQ) |
|---|---|---|---|---|
| En pied, marche, gestes | Oui | Oui | **Oui** | Poses seulement, pas d'entrée sur scène |
| Lèvres synchronisées | Oui (léger décalage possible) | Oui | **Oui, son et image ensemble** | Oui |
| Risque sur les téléphones | Élevé : 3D + 4 caméras, Android moyen de gamme ; bibliothèque encore fragile sur Expo | Le plus élevé | **Aucun : c'est une vidéo de plus** | Aucun |
| Nouvelle version de l'app (pas de mise à jour simple) | Oui | Oui | **Non** | Non |
| Tout le monde voit exactement la même chose | Oui si bien synchronisé | Idem | **Oui** | Oui |
| Délai pour se taire au buzz (estimation) | 150–300 ms | Idem | 250–500 ms | ? |
| Coût par live (estimation) | ≈ 0 | ≈ 0 | Serveur graphique 0,4 à 1 $/heure, plus la diffusion d'une vidéo de plus | Sur devis |
| Développement (estimation) | 6–10 semaines | 5–8 semaines | 5–8 semaines (Unreal/MetaHuman plus tard : 10–16) | 2–4 semaines |

**Recommandation : l'architecture 3, la 3D calculée sur un serveur.** Un « agent avatar » LiveKit fait tourner la scène 3D sur un serveur avec carte graphique. Il anime Deena ou Yves à partir des événements du jeu et de la voix. Il diffuse l'image et le son ensemble dans la salle, comme un participant de plus.
- **Rien à installer dans l'app :** la mise à jour passe par EAS Update, sans nouvelle version.
- **Aucune charge en plus pour les téléphones.**
- **Le moteur de jeu existant envoie les ordres :** `entrer`, `marcher_vers`, `attendre`, `parler`, `saluer`, `pointer(candidat)`, `regarder(candidat)`, `applaudir`, `réagir(émotion)`, `stop`.
- **Plus tard :** passage à Unreal/MetaHuman pour un rendu encore plus réaliste.
- **Plan de secours :** l'architecture 1, si les essais montrent que les téléphones tiennent.

**Ce qu'il faut pour commencer** (rien n'est créé ni payé sans ton accord) :

| Besoin | Pour quoi | Coût indicatif |
|---|---|---|
| Serveur avec carte graphique (RunPod L4 ou Google Cloud L4) | Calculer l'image de l'animateur | 0,39 à 0,98 $/heure de live |
| Azure Speech (ou Cartesia) | Voix française et données des lèvres | ≈ 15 $ par million de caractères |
| LiveKit Cloud, offre Ship | Agent + plus de 100 spectateurs | 50 $/mois |
| 2 personnages 3D (Deena, Yves) au format GLB, avec expressions du visage | L'animateur lui-même | 500 $ de logiciels, ou 2 000 à 8 000 € chez un artiste |
| ~15 animations : entrée, arrêt, salut, pointer à gauche/droite, applaudir, hocher la tête, 3 boucles « parle », 2 réactions, attente | Les gestes | Mixamo gratuit, ou capture Move One |
| Plateau 3D (GLB) | Le décor de l'émission | Modèle acheté ou créé |

**Phase 0 (environ 2 semaines) : prototype de vérification.**
- Un personnage 3D provisoire (Avaturn ou Character Creator) avec des animations Mixamo, calculé sur un serveur L4 et diffusé dans une salle LiveKit.
- On mesure le délai réel et la vitesse à laquelle l'animateur se tait au buzz.
- En parallèle, deux jours d'essai de react-native-filament sur un Android moyen de gamme.

### Prototype 3D (phase 0), fait le 9 novembre

Construit dans `avatar/` (three.js), testé sur ce Mac :

- **Plateau télé en 3D, format 9:16 :**
  - écran géant avec le titre de l'émission ;
  - arche dorée, anneaux au sol, colonnes de lumières, projecteurs qui balaient, halo lumineux.
- **Animateur en pied, piloté par des ordres :**
  - **entrer** : il arrive du côté, marche jusqu'au centre, s'arrête, se tourne vers la caméra et salue ;
  - **dire** une réplique, avec un geste et une émotion ;
  - **lire** une question ;
  - **se taire au buzz** : la voix est coupée en moins de 1 ms sur le plateau (plus ~10 ms de sortie audio), puis il se tourne vers le candidat ;
  - **réagir** (oui, non, pouce levé, expressions) et **célébrer** le champion ;
  - la bouche bouge au rythme de la voix.
- **Voix.** Chaque réplique est vraiment prononcée. Pour l'instant, c'est la voix française de macOS ; Azure la remplacera.
- **Diffusion dans le live.** Le plateau rejoint la salle LiveKit comme participant « animateur » et publie son image et sa voix ensemble. Il n'obéit qu'à l'hôte du live, et son jeton ne donne aucun droit d'administration.
- **Côté app.** Le téléphone de l'hôte envoie les ordres au fil du jeu : entrée, répliques, lecture des questions, arrêt au buzz, célébration. Quand l'animateur 3D est dans le live, l'app affiche son plateau en plein écran à la place de l'avatar de démonstration. Les candidats, la question et les commentaires restent par-dessus.
- **Rendu sans écran,** comme sur un serveur : **60 images par seconde** en 720×1280 avec la carte graphique.

**Encore provisoire :**
- Le personnage est un robot libre de droits (CC0). Deena et Yves en 3D le remplaceront sans changer le code.
- La voix vient du Mac.

**Pas encore testé :**
- L'aller-retour dans un vrai live : il faut tes clés LiveKit et que l'app soit publiée.
- Le serveur avec carte graphique : il faut le compte.

**Ce que toi seule peux faire** (je ne peux pas créer de comptes ni saisir de paiement) :
1. **Azure Speech.** Créer une ressource « Speech » dans la région West Europe sur portal.azure.com. La clé sera à taper dans le terminal, jamais dans la discussion.
2. **Serveur avec carte graphique.** Un compte RunPod (L4) ou un quota GPU Google Cloud.
3. **Personnages 3D de Deena et Yves.** Choisir entre :
   - acheter Character Creator 5 + Headshot 3 (environ 500 $) pour les créer d'après leurs photos ;
   - confier le travail à un artiste 3D (2 000 à 8 000 € par personnage, estimation).

## 4. Coûts d'exploitation estimés par live

Ces chiffres viennent des pages de prix publiques (9 novembre 2026) mais restent **des estimations**.

**Hypothèses :**
- L'animateur parle 45 % du temps.
- La reconnaissance vocale tourne sur les 4 micros en continu ; c'est le pire cas, et on peut la diviser par 4 en n'écoutant que le candidat qui a la parole.
- LiveKit au tarif « Ship », hors quota inclus.

| Poste | 30 min | 60 min |
|---|---|---|
| Agent LiveKit (0,01 $/min) | 0,30 $ | 0,60 $ |
| Reconnaissance vocale, Deepgram | 0,92 $ | 1,85 $ |
| IA, Claude Haiku | ~0,01 $ | ~0,02 $ |
| Voix, ElevenLabs Flash | 0,46 $ | 0,92 $ |
| **Sous-total voix IA** | **≈ 1,7 $** | **≈ 3,4 $** |
| Diffusion, 50 spectateurs | ≈ 2,3 $ | ≈ 4,4 $ |
| Diffusion, 500 spectateurs | ≈ 21 $ | ≈ 42 $ |
| **Option C ou B, total** | **≈ 4 $ (50 spect.) à 23 $ (500)** | **≈ 8 à 46 $** |
| **Option A, total** (avatar vidéo en plus) | **≈ 5 à 40 $** | **≈ 10 à 80 $** |

**À ajouter :**
- Les abonnements mensuels : LiveKit Ship à 50 $ par mois (5 000 minutes d'agent incluses, 20 sessions simultanées).
- Pour l'option C, la génération des clips, une seule fois : environ 50 à 150 $ (estimation).

**Attention :** l'offre LiveKit gratuite est limitée à 100 participants simultanés.

## 5. Dépendances et clés nécessaires

**Phase 1 (fait) : aucune nouvelle dépendance ni clé.**
- Tout utilise ce qui est déjà installé, y compris `expo-video`.
- La mise à jour peut donc passer par EAS Update sur ton iPhone et sur l'APK d'Yves, sans nouvelle compilation.

**Phase 3 : comptes et clés à créer.** Rien ne sera activé sans ton accord.

| Service | Pour quoi | Clé |
|---|---|---|
| LiveKit Cloud, offre Ship (ou un serveur Fly.io à Paris) | Héberger l'agent | (existant) + déploiement de l'agent |
| Deepgram | Comprendre les candidats (français) | `DEEPGRAM_API_KEY` |
| ElevenLabs ou Cartesia | Voix de Yves et de Deena | `ELEVEN_API_KEY` / `CARTESIA_API_KEY` |
| Anthropic | Petites répliques de l'animateur | `ANTHROPIC_API_KEY` |
| Option C | Générer les clips | Runway et/ou Google Veo |
| Option A (plus tard) | Avatar vidéo | Tavus, Simli ou Beyond Presence |

Les clés restent sur le serveur de l'agent, jamais dans l'app.

**Avant de choisir les voix :** l'écoute des voix françaises reste à faire. La documentation ne permet pas de juger leur qualité.

## 6. Le buzzer, arbitré par le serveur

À chaque question, l'hôte ouvre une **clé de buzz**. Buzzer, c'est créer le document `lives/{salle}/buzz/{clé}`. Firestore n'accepte **qu'une seule création** pour un même document : **le premier buzz reçu par le serveur gagne**, et les suivants sont refusés.

Les règles du serveur vérifient trois choses :
- le joueur est candidat sur scène ;
- la clé est celle ouverte en ce moment ;
- le joueur n'est pas bloqué sur cette question.

| Exigence | Réponse |
|---|---|
| Ordre de réception | Heure du serveur (`request.time`) enregistrée avec chaque buzz |
| Verrouillage atomique | Une seule création possible par clé (garanti par Firestore) |
| Double clic | Un seul envoi par clé depuis le téléphone, et de toute façon refusé par le serveur |
| Buzz avant ouverture | Refusé : la clé n'existe pas encore |
| Mauvaise réponse | Le candidat est bloqué sur cette question ; une nouvelle clé s'ouvre pour les autres ; la lecture reprend au mot où elle s'était arrêtée |
| Déconnexion | Sans réponse dans le temps imparti, la réponse compte comme mauvaise ; si le candidat quitte la scène, il sort du jeu |
| Départage | Le premier arrivé au serveur gagne. **Pas de compensation de latence** : un téléphone ne peut pas prouver l'heure de son appui sans pouvoir tricher. |
| Traçabilité | Chaque buzz reste enregistré avec son heure serveur ; les clés sont uniques par partie |

**Limite actuelle.** Le serveur décide qui a buzzé en premier. En revanche, **les points et la progression sont calculés sur le téléphone de l'hôte**, comme dans les autres jeux. On peut, en phase 2, déplacer le moteur dans une fonction serveur si tu veux que l'hôte ne puisse rien modifier.

## 7. Plan d'implémentation

| Phase | Contenu | État |
|---|---|---|
| **1. Structure et interface** | Menu « + » ; choix Yves / Deena ; configuration ; plateau plein écran ; 4 candidats à droite ; file d'attente ; régie de l'hôte ; 150 questions vérifiées ; buzzer ; avatar de démonstration ; mode démo avec 3 candidats virtuels | **Fait** (testé sur simulateur) |
| **2. Multijoueur réel** | Tests à plusieurs téléphones (toi, Yves et d'autres) : caméras, buzz serveur, micro prioritaire, réponses QCM et orales, éliminations qui renvoient en spectateur | Code écrit, **à tester en vrai** après publication |
| **3. Animateur IA** | Agent LiveKit (Python) avec voix et écoute ; coupure au buzz ; échanges libres mais limités au jeu ; Yves, puis Deena | À lancer après ton accord (comptes et clés) |
| **3 bis. Animateur 3D (prototype)** | Phase 0 du §3 : personnage 3D provisoire calculé sur serveur et diffusé dans LiveKit ; mesure du délai et de la coupure au buzz | À lancer après ton accord (serveur graphique, Azure) |
| **4. Plateau animé** | Deena et Yves définitifs en 3D ; 15 animations ; plateau 3D ; ordres envoyés par le moteur de jeu ; transitions télévisées | Après le prototype |

## 8. État actuel : ce qui marche, ce qui est simulé, ce qui reste à faire

| | État |
|---|---|
| Choix Yves / Deena, réglages, carte dans le « + » | **Fonctionne** |
| Plateau plein écran : candidats sur toute la hauteur à droite (jamais recouverts) ; question dans une zone réservée à gauche, dont la taille suit le texte ; commentaires en bas à gauche ; BUZZ en bas à droite | **Fonctionne** (corrigé le 9 novembre) |
| Moteur de jeu : manches, finale, éliminations, départage, pause, annulation, champion ; 150 questions | **Fonctionne** (testé) |
| Lecture mot à mot ; buzz pendant la lecture ; lecture qui s'arrête et reprend au même mot ; case du candidat en or | **Fonctionne** |
| Buzzer arbitré par le serveur (Firestore) | **Écrit**, à publier et à tester à plusieurs téléphones |
| File d'attente, accepter / refuser, régie de l'hôte | **Écrit** (réutilise la scène des autres lives), à tester en vrai |
| Caméras des candidats (LiveKit) | **Écrit** (même code que les autres jeux), à tester en vrai |
| Entrée sur scène de Yves et de Deena | **Simulé** : vidéo enregistrée (tes vidéos) |
| Animateur après l'entrée | **Simulé** : dernière image de la vidéo avec de petits mouvements, marquée « Avatar de démonstration ». **Ce n'est pas l'animateur final.** |
| Voix de l'animateur et lèvres synchronisées | **Pas encore fait** : les répliques s'affichent en sous-titres |
| IA conversationnelle (écouter les candidats, répondre) | **Pas encore fait** (un agent LiveKit existe déjà pour les sous-titres de Mic d'Or : même base) |
| Animateur 3D en pied (marche, gestes, réactions) | **À développer** : architecture 3, après ton accord |
| Jugement des réponses orales | En live, **l'hôte juge** (Bonne / Mauvaise) ; la reconnaissance vocale automatique viendra avec l'agent |

## 9. Phase 1 : ce qui a été fait

**Fichiers créés**

- `src/champions/engine.ts` : moteur de jeu. Il gère les manches, la finale, les points, le temps de réponse, la lecture qui reprend après un buzz, les éliminations avec départage, la pause et l'annulation d'une question.
- `src/champions/buzz.ts` : buzzer arbitré par le serveur.
- `src/champions/answer.ts` : vérification des réponses orales ou tapées.
  - Accents, articles, petites fautes et phrases (« c'est le Nil ») sont acceptés.
  - Chiffres et numéros sont exigés exactement : « Louis XV » est refusé pour « Louis XIV ».
  - « Presque » : c'est l'hôte qui tranche.
- `src/champions/questionBank.ts` : 150 questions vérifiées.
  - 9 catégories, 3 niveaux de difficulté.
  - Environ 60 % du contenu porte sur l'Afrique.
- `src/champions/hosts.ts` : Yves et Deena, avec leur personnalité et leurs répliques pour chaque moment de l'émission.
- `src/champions/Studio.tsx` : plateau télé (projecteurs, arche dorée, éclairs) et avatar de démonstration.
  - Yves fait son entrée grâce à ta vidéo, puis reste à l'image.
  - Il réagit (saut de joie, recul) et ses répliques s'affichent en sous-titres.
- `src/champions/ChampionsSetup.tsx` : choix de l'animateur et configuration du live.
- `src/champions/ChampionsShow.tsx` : l'émission, avec trois points de vue :
  - l'hôte et sa régie dans un tiroir à droite ;
  - le candidat et son bouton BUZZ ;
  - le spectateur et le bouton « Participer ».
- `assets/champions/` (Yves : vidéo et image ; Deena : image) et `assets/create/champions.jpg`.

**Fichiers modifiés**
- `App.tsx` et `src/components/CreateSheet.tsx` : nouvelle carte « Le Défi des Champions » dans le « + ».
- `src/live/onair.ts`, `LiveFeedCard.tsx`, `LiveSwiper.tsx`, `DemoLive.tsx`, `src/post/UserProfile.tsx` : le nouveau format sur l'accueil et sur les profils.
- `firestore.rules` : le format `champions` et les règles du buzzer.
- `functions/index.js` : les textes des notifications pour ce format.

**Tests effectués**
- Typecheck TypeScript sans erreur.
- 19 vérifications du moteur, toutes réussies : buzz, blocage, reprise de la lecture, temps écoulé, éliminations et départage, finale, champion, pause, comparaison des réponses.
- Vérification de toute la banque de questions : chaque bonne réponse est acceptée, aucune mauvaise proposition ne l'est.
- Partie complète en démo sur le simulateur, avec Yves puis Deena : buzz des candidats virtuels et de moi, bonne et mauvaise réponse, blocage, QCM, éliminations, champion.
- **Pas encore testé :** le vrai live à plusieurs téléphones (caméras, buzz serveur). Il faut d'abord publier les règles.

**Ce qui est simulé, et l'écran le dit**
- L'avatar porte le badge « Avatar de démonstration ».
- La voix n'est pas encore branchée : les répliques s'affichent en sous-titres, et « Écouter un extrait » montre le texte avec la mention « Voix IA pas encore branchée (phase 3) ».
- Les candidats du mode démo sont virtuels, et le badge « DÉMO » est affiché.
- En live, les réponses orales sont jugées par l'hôte (boutons Bonne / Mauvaise, réponse officielle visible de lui seul), ou par le moteur si le candidat tape sa réponse.
