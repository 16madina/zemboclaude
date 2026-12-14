# Ce qui est commun à tous les lives

Le live normal est le modèle. Table, Micro Ouvert, Mic d'Or Thérapie, Karaoké, Lettres d'Or, Mot d'Or et le Défi des Champions ne changent que leur scène.

| Partie | Fichier |
|---|---|
| Barre du bas, trois points, rose, cadeaux, partage, invitation, réponse, likes, fin du live | `src/live/LiveDock.tsx` (`useLiveDock`) |
| Commentaires (présentation) | `LiveChat` dans `src/talk/LiveKit.tsx` |
| Fiche d'une personne, modération | `src/live/mod/` |
| Bilan de l'hôte | `src/live/LiveReport.tsx` (`WithReport` ; les jeux ajoutent « Ta partie ») |
| « Le live est terminé » (spectateurs) | `src/live/LiveEnded.tsx` |

Un format pose `dock.bar` en bas et `dock.layer` en dernier, et donne seulement ses boutons (`tools`) et ses lignes de menu (`more`).

Propre au live normal, volontairement : partage d'écran, beauté, écran vert, dispositions, live à deux, préparation avec la caméra, décompte 3-2-1.

Un nouveau bouton commun s'ajoute une seule fois, dans `LiveDock.tsx`.
