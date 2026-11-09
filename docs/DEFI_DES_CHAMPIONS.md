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

## 3. Avatars réalistes : comparaison

Seize fournisseurs se branchent officiellement sur LiveKit, dont Tavus, Simli, Beyond Presence, Anam, LemonSlice, bitHuman, Runway et LiveAvatar (HeyGen).

**Vérifié dans leur documentation : aucun ne permet de déclencher « marcher », « pointer » ou « applaudir ».** Ce sont des avatars visage ou buste qui parlent. LemonSlice annonce des « déclencheurs d'action » réservés à son offre la plus chère, mais c'est une annonce commerciale qui n'a pas été vérifiée.

| | A. Avatar vidéo en direct (Tavus, Simli…) | B. Personnage 3D sur le téléphone | C. Clips vidéo préparés + voix IA en direct |
|---|---|---|---|
| Personnage en pied, gestes, déplacements | Non (buste) | Oui (animations Mixamo) | **Oui** (comme ta vidéo de Yves) |
| Lèvres synchronisées | Oui | Oui (visèmes Azure) | Seulement sur une boucle « parle » |
| Réalisme | Très bon | Moyen (style 3D) | **Très bon** |
| Coût par live | Le plus cher (0,01 à 0,35 $/min en plus) | Bas | **Bas** |
| Risques | Coût, limites de sessions simultanées | `@react-three/native` en pré-alpha ; Ready Player Me fermé depuis janvier 2026 ; perf. Android à tester | Garder le même visage d'un clip à l'autre |
| Délai | Ajoute de la latence vidéo | Aucun | Aucun |

**Recommandation : C d'abord, puis éventuellement A pour les gros plans.**

- On génère une bibliothèque de clips pour Yves et Deena : entrée sur scène, salut, attente, pointe la question, applaudit, déçu, célébration.
- Les outils possibles sont ceux qui ont servi à ta vidéo, ou Runway Act-Two ou Veo, qui gardent le même personnage d'un clip à l'autre.
- Le moteur de jeu déclenche chaque clip au bon moment, et la voix IA passe par-dessus.
- C'est déjà la logique de la phase 1, où l'entrée filmée de Yves se lance au démarrage.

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
| **4. Plateau animé** | Bibliothèque de clips (option C) déclenchés par le moteur ; transitions ; option A pour les gros plans | Après la phase 3 |

## 8. Phase 1 : ce qui a été fait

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
