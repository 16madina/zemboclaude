# Le Million d'Or — où en est le jeu

Jeu télévisé en direct : un candidat à la fois, 15 questions à 4 propositions, 3 jokers, deux paliers de sécurité,
jusqu'au million de points. Le cahier des charges complet a été donné par Madina le 13 novembre 2026 (avec une maquette).
Ce fichier dit ce qui est fait, ce qui reste, et les choix pris en route.

## Les règles (src/million/rules.ts)

- Échelle : 100, 300, 500, 1 000, 2 000, 5 000, 10 000, 15 000, 25 000, 50 000, 100 000, 150 000, 300 000, 500 000, 1 000 000.
  Les points ne s'additionnent pas : on « vaut » le dernier niveau réussi.
- Paliers de sécurité : question 5 (2 000) et question 10 (50 000).
- 30 secondes par question ; le chronomètre part quand l'animateur a fini de lire, et s'arrête pendant un joker
  et pendant que l'animateur reparle.
- Lecture : rien ne s'affiche en avance. Pendant « Première question, pour 100 points », la question est cachée ;
  elle s'écrit ensuite mot à mot au rythme de la voix (3 mots par seconde), puis chaque proposition apparaît au moment
  où l'animateur la dit (« A : … », « B : … »). Une proposition pas encore dite ne se touche pas, et les jokers
  s'ouvrent quand les quatre sont affichées.
- Une réponse touchée n'est jamais validée toute seule : il faut « Confirmer ». Temps écoulé = partie finie (dernier palier).
- S'arrêter avant de confirmer : on garde ses points.
- Jokers, une fois chacun, plusieurs possibles sur la même question :
  - retirer deux mauvaises réponses ;
  - un spectateur du live monte 30 s sur scène ;
  - un ami Zembo rejoint le live 30 s.
  Un joker avec invité n'est consommé que lorsque l'invité est réellement monté (refus ou silence : on peut inviter quelqu'un d'autre, 60 s au total).
- Les points sont des points de jeu (classement, records, trophées) : ni argent, ni Zems.

## Ce qui est fait (prototype, sans live)

| Étape du cahier des charges | État |
|---|---|
| 1. Écran de création | Fait (titre, voix Deena/Yves, caméra, micro, visibilité, langue). Lance pour l'instant un essai sans diffusion. |
| 2. Interface selon la maquette | Fait (src/million/MillionShow.tsx). |
| 3. Grande caméra du candidat | Fait en aperçu local (pas encore diffusée). |
| 4. Échelle interactive | Fait (src/million/ui/Ladder.tsx) : 15 plaques animées une par une. |
| 5–8. Questions, chronomètre, confirmation, progression, paliers | Fait (src/million/engine.ts, 17 tests). |
| 9. Joker deux en moins | Fait. |
| 10–11. Jokers avec invité | Fait avec des invités virtuels ; la vraie montée sur scène viendra avec le live. |
| 12. Animation vocale | Fait avec le narrateur actuel (src/million/lines.ts fabrique les phrases). |
| 13. Animations et sons | Animations faites ; sons provisoires (ceux du Mot d'Or), en attendant les jingles. |
| 14. Fin de partie | Fait (résultat, rejouer). Écran partageable : à faire. |
| 15. File d'attente et rotation des candidats | À faire (avec le live). |
| 16. Classements et trophées | À faire (côté serveur). |

L'essai se joue en 5 questions ou en 15 (choix sur l'écran de création).

## Ce qui reste

1. **Le live** : salle LiveKit, caméra du candidat diffusée, spectateurs, commentaires réels, cadeaux, partage.
2. **Le serveur arbitre** : aujourd'hui le téléphone de l'hôte arbitre (src/million/useMillionHost.ts). Le moteur est déjà
   écrit pour que la bonne réponse ne soit jamais dans l'état partagé (`Game`) avant la révélation ; il reste à le faire
   tourner côté serveur (questions, validation, chronomètre, jokers, scores).
3. **Jokers avec de vrais invités** : invitation, montée temporaire sur scène (petite caméra sous celle du candidat), micro.
4. **Rotation des candidats** : « Participer à la prochaine partie », file d'attente privée de l'hôte.
5. **Classements, records, trophée et badge Millionnaire Zembo.**
6. **Questions** : la banque du Défi (150 questions, dont 30 difficiles) suffit pour l'essai ; il en faut davantage,
   surtout des difficiles et une « experte » pour la question 15, plus un historique entre les parties.
7. **Sons** : générique, suspense, réussite, palier, dernière question, victoire.

## Mise en page (retours de Madina du 13 novembre 2026)

**On suit la maquette de Madina** (celle du cahier des charges). Plusieurs dispositions inventées ont été refusées
(caméra réduite avec échelle à cheval, commentaires sur la vidéo, plein écran avec réponses en colonne) : ne pas
s'en écarter sans qu'elle le demande.

- En haut : la grande caméra du candidat à gauche (56 % de la largeur), les chiffres (l'échelle des gains) à droite.
  Sur la caméra : ESSAI/LIVE, le micro, la pastille de l'animateur ; en bas, le nom et les points.
- Dessous : « M'arrêter » et « Question 1 / 5 | Pour 100 points », la question au milieu sans panneau, les réponses
  en deux lignes de deux, les trois jokers, puis le chronomètre et « Confirmer ».
- Tout en bas, jamais sur la vidéo : les commentaires et le champ de saisie.
- Montants de l'échelle : gros chiffres blancs et gras sur toutes les plaques.
- Narrateur : « trop lent, trop nonchalant ». Toutes ses phrases vont à 3,5 mots par seconde (`voiceWps` et
  `readWps` dans rules.ts) ; la question s'écrit au même rythme.

## Choix pris en route

- Le jeu a son identité propre : les jokers portent des noms Zembo (« Deux en moins », « L'aide du public »,
  « Un ami en renfort ») et l'animateur demande « tu confirmes ? ». Les noms et la phrase fétiche de l'émission télé
  dont le principe s'inspire n'ont pas été repris.
- Sans live, l'écran affiche « ESSAI » à la place de « LIVE » et ne montre pas de faux nombre de spectateurs.
- Le Défi des Champions n'a pas été modifié (seule sa carte du menu « Créer » partage maintenant sa ligne avec la nouvelle).
