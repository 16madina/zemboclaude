# Le Défi des Champions — version 2 : proposition avant développement

Réponse au cahier des charges « moteur de jeu, manches, buzzer, éliminations et finale » et aux trois maquettes
(Le Grand Buzz, La Série d'Or, Le Face-à-face). Rien n'est encore modifié : ce document décrit ce qui existe,
ce qui manque, et comment je propose de le construire.

---

## 1. Ce qui existe déjà et fonctionne

| Élément | Où | État | Réutilisé tel quel ? |
|---|---|---|---|
| Buzzer arbitré par le serveur (le 1er document créé gagne, les suivants sont refusés ; candidat sur scène, clé ouverte, pas bloqué) | `src/champions/buzz.ts` + `firestore.rules` | Fonctionne, testé en démo | **Oui** |
| Moteur pur (lecture mot à mot, buzz pendant la lecture, verdict, reprise de la lecture, pause, annulation, départ d'un candidat) | `src/champions/engine.ts` | Fonctionne, mais une seule mécanique pour toutes les manches (10 pts, N questions par manche) | **Base reprise**, règles réécrites |
| Vérification des réponses (accents, articles, variantes, chiffres et chiffres romains stricts, « presque » → arbitrage) | `src/champions/answer.ts` | Fonctionne | **Oui** |
| Banque de 150 questions avec réponse officielle, variantes, 4 propositions, anecdote | `src/champions/questionBank.ts` | Fonctionne | Oui, à compléter |
| Scène du live : demandes de participation, accepter, retirer (retour parmi les spectateurs), couper le micro | `src/live/stage.ts` | Fonctionne | **Oui** |
| Ordres envoyés à l'animateur IA (entrer, lire, se taire net au buzz, réagir, célébrer) | `src/champions/hostLink.ts` | Fonctionne | Oui, nouvelles répliques à ajouter |
| Animateur 3D + voix Azure + lèvres | `avatar/` | Fonctionne sur ce Mac, pas encore en ligne | Non modifié (avatar provisoire) |
| **Reconnaissance vocale côté serveur** : agent LiveKit déjà en ligne (projet zembo-natif) qui écoute une seule personne et renvoie le texte (AssemblyAI ou Deepgram, français) | `agent/src/agent.ts` (sous-titres de Mic d'Or) + fonction `slamSubtitles` | **En ligne** | **Oui, même principe** |
| Interface : décor, boîte de question, vignettes, chat, cadeaux, cœurs, régie de l'hôte | `src/champions/*.tsx` | Fonctionne (manche « générique ») | Oui, réorganisée par manche |

## 2. Ce qui manque par rapport au cahier des charges

1. **Trois manches différentes** : aujourd'hui, toutes les manches suivent la même règle (N questions, élimination du dernier).
   - Grand Buzz : +1 point, objectif 9 points, les 3 premiers à 9 sont qualifiés et ne jouent plus, 5 s pour commencer à répondre.
   - Série d'Or : choix des thèmes par classement, puis chacun son tour 40 s de questions sur son thème, sans buzzer (voir « Manche 2 » plus bas).
   - Face-à-face : définitions en 4 indices (4-3-2-1 points), possession de la main, 12 points pour gagner.
2. **L'arbitre sur le serveur** : aujourd'hui, c'est le téléphone de l'hôte qui calcule les scores (le buzzer, lui, est déjà arbitré par le serveur).
3. **La reconnaissance vocale dans le Défi** : elle existe pour Mic d'Or, pas encore branchée sur le candidat qui a la parole.
4. **Le champion qui reste sur scène** avec son compteur de victoires consécutives.
5. **Les dispositions par manche** (4 vignettes en colonne / 3 en ligne avec le candidat actif au centre / duel face à face) et les transitions animées.
6. **Le contenu** : questions rapides par thème pour la Série d'Or, et une banque de définitions en 4 indices pour le Face-à-face (il n'en existe aucune).
7. **L'historique d'utilisation** des questions (pas de répétition d'une émission à l'autre).

## 3. Architecture proposée

### 3.1 Le moteur (pur, testable, partagé)

`src/champions/engine/` — fonctions pures : un état entre, un nouvel état sort. Le même code tourne sur le serveur
(arbitre) et sur le téléphone (mode démo avec candidats virtuels).

- `match.ts` : la partie entière — manches, qualifiés, éliminés, champion, série de victoires, transitions
  (fin officielle → résultats → annonce → retrait de l'éliminé → nouvelle disposition → animation → manche suivante).
- `grandBuzz.ts` (manche 1) : lecture + buzz, +1 point, objectif 9, qualifiés retirés du jeu, un candidat ne marque
  qu'une fois par question, mauvaise réponse = bloqué sur la question et les autres buzzers se rouvrent.
  Limite de questions → classement, puis questions de départage entre ex-æquo.
- `serieDor.ts` (manche 2) : ordre de passage, chronomètre 40 s qui part à la première question, +1 / 0 / « Je passe »,
  enregistrement à zéro seconde, candidat suivant ; les 2 meilleurs passent ; égalité → départage.
- `faceAFace.ts` (manche 3) : définition en 4 indices, valeur 4-3-2-1 selon l'indice atteint, possession de la main,
  buzz du candidat qui a la main, mauvaise réponse → la main passe à l'adversaire et on lit l'indice suivant,
  aucun ne trouve → réponse révélée, 0 point ; premier à 12 points = champion.
- `rules.ts` : tous les chiffres réglables au même endroit (9 points, 40 s, 12 points, 5 s, limite de questions…).
- Tests automatiques de chaque manche (parties simulées complètes, égalités, déconnexions, pause).

### 3.2 L'arbitre sur le serveur

Un **agent LiveKit « arbitre »**, sur le même modèle que l'agent des sous-titres déjà en ligne, appelé automatiquement
quand un live « Défi des Champions » démarre :

- il fait tourner le moteur avec l'horloge du serveur (délais, chronomètres) ;
- il publie l'état du jeu (`lives/{salle}/game/state`), que tous les téléphones affichent ;
- il apprend le gagnant de chaque buzz (le buzzer actuel, arbitré par Firestore, reste inchangé) ;
- il écoute **uniquement le micro du candidat qui a la parole**, pendant sa fenêtre de réponse, et transcrit (AssemblyAI/Deepgram) ;
- il compare avec la réponse officielle et les variantes (`answer.ts`), et décide ;
- il donne les ordres à l'animateur IA (lire, se taire au buzz, « Moussa, on t'écoute », annoncer, féliciter).

Le téléphone de l'hôte devient une **régie** : pause, annuler une question, corriger un verdict de la reconnaissance
vocale, choisir les candidats, terminer. L'hôte n'est jamais éliminé ; s'il joue, son rôle de joueur est séparé de son rôle d'administrateur.

Secours : si l'agent n'est pas disponible, le téléphone de l'hôte reprend l'arbitrage (comme aujourd'hui).
Le mode démo continue de tout faire sur le téléphone.

### 3.3 Les réponses orales

- Fenêtre : le candidat a 5 s pour **commencer** à parler, puis quelques secondes pour finir.
- Transcription du seul micro du candidat (le bruit des autres n'entre pas).
- Filtre anti-bruit : texte trop court, peu sûr ou sans mot reconnaissable → ignoré.
- Vérification : bonne / presque / mauvaise. « Presque » → l'animateur demande de confirmer, ou l'hôte tranche.
- L'hôte peut toujours corriger le verdict pendant quelques secondes (bouton dans la régie).
- L'animateur reçoit le verdict du moteur : il ne décide jamais du score.

### 3.4 L'interface configurable par manche

- `layouts.ts` : pour chaque manche, la position, la taille, le cadre et la mise en avant de chaque vignette, en
  proportions de l'écran. Modifier une maquette = modifier ce fichier, sans toucher au jeu.
- Composants : vignette candidat (colonne, ligne, duel), barre de manche (« Manche 2/3 · La Série d'Or »),
  boîte de question (celle que tu m'as donnée), panneau Série d'Or (grand chrono rond, série en cours, thème),
  panneau Face-à-face (définition, échelle 4-3-2-1, indicateur de main, grand bouton BUZZ).
- Transitions animées : l'éliminé disparaît, les vignettes glissent vers la nouvelle disposition.
- Un seul décor (ton image) avec une **ambiance lumineuse par manche** (bleu/or, or, duel bleu/rouge).

### 3.5 Le contenu

- Banque enrichie : identifiant, catégorie, difficulté, texte, réponse, variantes, explication, + **historique d'utilisation**
  (enregistré par hôte : pas de répétition d'une émission à l'autre).
- Manche 1 : questions de rapidité (environ 40 par partie) → porter la banque à ~400.
- Manche 2 : questions courtes par thème (~30 par partie).
- Manche 3 : **banque de définitions en 4 indices** (à créer : ~80 pour commencer).
- Je rédige et je vérifie chaque fait ; ce qui est incertain est écarté.

### 3.6 Le champion

- Il garde sa place sur scène ; son compteur de victoires consécutives est conservé.
- « Nouvelle partie » : l'hôte choisit 3 nouveaux candidats dans la file d'attente ; les points repartent à zéro.
- S'il est éliminé en manche 1 ou 2, son règne s'arrête.

## 4. Ordre de développement proposé

| Étape | Contenu | Résultat visible |
|---|---|---|
| 1 | Moteur des 3 manches + règles + tests | Une partie complète jouable en démo (candidats virtuels) |
| 2 | Interfaces des 3 maquettes + transitions | Les 3 manches à l'écran, comme les maquettes |
| 3 | Contenu : définitions, questions rapides, historique | Parties variées, sans répétition |
| 4 | Arbitre serveur + reconnaissance vocale + corrections par l'hôte | Partie réelle à plusieurs téléphones |
| 5 | Champion conservé + nouvelle partie | Enchaînement des parties |
| 6 | Répliques de l'animateur pour toutes les nouvelles situations | Deena/Yves animent toute l'émission |

## 5. Coûts à prévoir (étape 4)

- Agent arbitre sur LiveKit Cloud : facturé à la minute de présence dans le live (ordre de grandeur : environ 1 centime la minute).
- Reconnaissance vocale : seulement pendant les réponses (quelques secondes par question), quelques centimes par partie.
- À confirmer avec les tarifs du moment avant la mise en ligne.

## 6. Points à trancher (choix par défaut proposés)

1. **Manche 1 — réponse à l'oral ou QCM ?** Le cahier des charges dit « réponse orale », la maquette montre A/B/C/D.
   Par défaut : propositions A/B/C/D affichées comme sur la maquette, le candidat qui a buzzé répond **en touchant la lettre ou à voix haute**.
2. **Série d'Or — « Série en cours : 2/4 »** sur la maquette : que représente le « 4 » ? Par défaut : les 4 dernières réponses du candidat (✓ / ✗).
3. **Face-à-face — qui a la main au départ ?** Par défaut : le meilleur de la Série d'Or commence, puis la main de départ alterne à chaque définition.
4. **Arbitre** : sur le serveur (recommandé, conforme au cahier des charges) plutôt que sur le téléphone de l'hôte.
5. **L'animateur à l'écran** : les maquettes ne lui réservent pas de place. Par défaut : sa voix et ses sous-titres pour l'instant ; on le placera quand il sera prêt.

---

## 7. Avancement

### Étape 1 — Moteur des 3 manches : faite

Choix retenus (validés) : manche 1 avec propositions A/B/C/D affichées (toucher la lettre ou répondre à voix haute),
« Série en cours » = les dernières réponses ✓/✗, main de départ au meilleur de la Série d'Or puis alternée,
arbitre sur le serveur (étape 4), animateur en voix + sous-titres pour l'instant.

| Fichier | Rôle |
|---|---|
| `src/champions/v2/rules.ts` | Tous les chiffres réglables (9 pts, 40 s, 12 pts, 5 s, rythme de l'émission…) |
| `src/champions/v2/common.ts` | Question publique, lecture mot à mot, classement avec ex-æquo |
| `src/champions/v2/buzzRound.ts` | Manche 1 — Le Grand Buzz, et les départages |
| `src/champions/v2/serie.ts` | Manche 2 — La Série d'Or |
| `src/champions/v2/duel.ts` | Manche 3 — Le Face-à-face |
| `src/champions/v2/match.ts` | La partie entière : manches, qualifiés, éliminés, champion et sa série, pause, départs, clé de buzz et candidats bloqués (pour les règles du serveur) |
| `src/champions/v2/director.ts` | Le régisseur : fait avancer l'émission avec le temps (même code pour le serveur et la démo) |
| `src/champions/definitions.ts` | 12 premières définitions en 4 indices (vérifiées) |
| `src/champions/v2/__tests__/match.test.ts` | 14 tests, dont 700 parties complètes simulées |

Tests : `npx tsx --test src/champions/v2/__tests__/match.test.ts` — 16/16 réussis. Partie simulée moyenne : ~15 min.

### Étape 2 — Écrans des 3 maquettes : faite

L'écran du Défi (`src/champions/ChampionsShow.tsx`) tourne maintenant sur le nouveau moteur. L'ancienne version est gardée hors du projet.

| Fichier | Rôle |
|---|---|
| `src/champions/v2/ui/layouts.ts` | La disposition de chaque manche (une fonction par maquette) : la changer ne touche pas au jeu |
| `src/champions/v2/ui/Tile.tsx` | La vignette d'un candidat (caméra, photo ou initiale), ses points, BUZZ ! / QUALIFIÉ, couronne |
| `src/champions/v2/ui/BuzzBox.tsx` | Manche 1 : la boîte néon (ton image) avec n° de question, objectif, chrono et A/B/C/D |
| `src/champions/v2/ui/SeriePanel.tsx` | Manche 2 : chrono rond, série ✓/✗, thème et question |
| `src/champions/v2/ui/DuelPanel.tsx` | Manche 3 : VS et flèche de la main, socles, définition (texte ajusté à la place), échelle 4-3-2-1, gros BUZZ |
| `src/champions/v2/ui/Overlays.tsx` | Barre de manche, annonce d'une manche, bilan qualifiés/éliminé, champion, accueil |
| `src/champions/v2/narration.ts` | Ce que dit l'animateur à chaque événement |
| `src/champions/v2/useHostMatch.ts` | Fait tourner la partie sur le téléphone de l'hôte (démo et live) et publie l'état |

Vérifié dans le simulateur (iPhone 17 Pro), partie de démo complète : les 3 manches, les annonces, le buzz et la réponse
du joueur, le blocage après une erreur, la main qui passe, l'écran du champion, la nouvelle partie avec le champion en place,
le bilan de fin de manche, la zone « Réponds vite ! » pendant la Série du joueur.
Non confirmé à l'écran : l'envoi d'une réponse tapée pendant la Série (trop rapide à tester à distance ; la logique est couverte par les tests).

Écran de réglages (`src/champions/ChampionsSetup.tsx`) mis à jour : les anciens réglages (candidats, manches, questions par manche,
temps après un buzz) sont remplacés par « Le déroulé » des 3 manches, lu dans `rules.ts`. Le type de questions ne concerne plus
que la manche 1 : propositions A-D (par défaut) ou à voix haute.

Les chiffres des règles (9 pts, 40 s, 12 pts) ne sont écrits qu'à un seul endroit, `rules.ts` : l'animateur et les écrans
d'annonce les lisent de là.

Reste à faire dans les étapes suivantes : le contenu (étape 3), l'arbitre sur le serveur et les réponses orales (étape 4).
Sur les petits iPhone (SE), le Face-à-face est serré : les indices déjà lus passent sur une ligne.

## Manche 2 — La Série d'Or (version demandée le 11/11)

1. **Choix des thèmes.** 3 thèmes tirés au hasard (parmi ceux qui ont assez de questions courtes), quelle que soit la
   catégorie choisie pour la manche 1. Le 1er de la manche 1 choisit parmi les 3, le 2e parmi les 2 qui restent, le 3e prend
   le dernier sans choisir. 12 s pour choisir (`rules.serie.pickSec`), sinon le premier thème libre est pris pour lui.
   Les candidats virtuels choisissent seuls. En live, le choix d'un candidat arrive par `sendMove({ pick })`.
   Si la partie commence à la manche 2 (3 candidats), l'ordre de choix suit l'ordre des places sur scène.
2. **La série.** Chacun son tour, 40 s sur SON thème. Il doit répondre : bonne réponse +1, mauvaise 0.
   Plus de « Je passe », plus de limite de 8 s par question : seul le chrono de 40 s compte.
   Ordre de passage inchangé : le moins bien classé joue en premier, le meilleur en dernier.
3. **Fin de manche.** Les 3 vidéos côte à côte (« Qui va au Face-à-face ? »), les 2 finalistes s'illuminent (« Finaliste »),
   la vidéo de l'éliminé tremble, tombe et disparaît, puis il redescend parmi les spectateurs (4,6 s après le début du bilan,
   `ELIMINATION.removeAfter` dans `ui/Elimination.tsx`).

Vérifié dans le simulateur (démo) : choix par 3 candidats virtuels, choix de « Toi » (écran « À toi de choisir ton thème ! »
puis choix automatique au bout de 12 s), séries sur chaque thème, animation de fin, Face-à-face et champion.
Non vérifié à l'écran : le toucher d'une carte de thème par « Toi » (les 12 s passent avant que l'outil de test réagisse ;
le même chemin que les candidats virtuels est couvert par les tests).


## Manche 3 — Le Face-à-face (cahier des charges du 11/11)

Moteur : `src/champions/v2/duel.ts` (règles chiffrées dans `rules.ts` : zones 8/6/4/2 s, 4/3/2/1 points, 5 s pour choisir la main,
5 s pour commencer à répondre, 12 points). Écran : `ui/DuelPanel.tsx` + `layoutDuel` (maquette).

- Avant chaque définition : thème annoncé, le candidat désigné choisit « Prendre la main » / « Laisser la main » (5 s, sinon il la prend).
  1er choix : le meilleur de la Série d'Or (à égalité : classement de la manche 1), puis le choix alterne.
- « Attention… TOP ! » : celui qui commence a les zones 4 et 2, l'autre les zones 3 et 1. Un segment d'indices par zone,
  envoyé seulement quand il est lu ; il s'affiche au rythme de la voix (en entier au plus tard à la fin de sa zone).
- Buzz : seulement celui qui a la main ; chronomètre arrêté pendant la réponse ; buzz pile au changement de zone → refusé.
- Erreur ou silence : bloqué pour la définition, la main passe avec la même case et le temps restant (« Aïcha, la main est à toi ! »
  ne consomme pas le chronomètre), la lecture reprend là où elle s'était arrêtée. Les deux bloqués → réponse révélée.
- Bonne réponse : la case s'illumine, vole vers le score, « +N », le score change à l'arrivée. 12 points ou plus → champion.
- Régie : « masquer les commentaires aux finalistes pendant les définitions » (activé par défaut).

Tests (`match.test.ts`, 23 au total) : scénarios 1 à 15 du cahier des charges, pause/reprise au temps exact, départ d'un finaliste,
premier choix au meilleur de la Série d'Or, et 500 parties complètes simulées (un candidat bloqué n'a jamais la main).
Vérifié en démo dans le simulateur : choix de la main, TOP, cases (vidage, glissement, case expirée), blocage, temps de réponse
écoulé, bonne réponse (+N), réponse révélée, commentaires masqués, champion.

Pas encore fait (étapes suivantes) :
- **Arbitre sur le serveur (étape 4)** : le moteur est écrit pour y tourner tel quel, mais aujourd'hui c'est le téléphone de l'hôte
  qui le fait tourner (le buzz, lui, est déjà arbitré par le serveur). Historique d'événements et numéro de version d'état : avec l'étape 4.
- **Réponses orales reconnues automatiquement (étape 4)** : en attendant, l'hôte juge avec « Bonne / Mauvaise » dans la régie
  (en démo, on tape la réponse).
- **Coupure réseau d'un finaliste** : une coupure ne fait pas perdre (seul quitter la scène compte), mais il n'y a pas encore
  de mise en pause automatique pendant la reconnexion.
- **Textes des définitions (étape 3)** : les segments actuels sont trop longs pour les zones de 4 s et 2 s ; à raccourcir.
