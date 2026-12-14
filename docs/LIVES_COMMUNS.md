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

## Répétition (public fictif)

Interrupteur « Répétition » dans le menu « + » (et « Mode répétition » dans Centre LIVE). Les vrais écrans de tous les lives et
des jeux s'ouvrent, avec un public fictif qui arrive, commente, demande à monter, accepte une invitation, lève la main et subit
la modération. Personne ne voit le live, aucune notification, rien n'est écrit sur le serveur.

- `src/live/essai/mode.ts` : allumée ou non. `mem.ts` : petite base en mémoire, même fonctionnement que Firestore.
  `people.ts` : les personnes (identifiants `essai-…`, reconnus par `isFake`). `crowd.ts` : leur vie, et la modération appliquée localement.
- `src/live/db.ts` : **tout écran de live importe la base d'ici, jamais de `firebase/firestore`** (un test le vérifie). Pendant une
  répétition, mes salles (`lives/…-moi`, `onAir/…-moi`), mes modérateurs et mes invitations restent dans le téléphone.
- Seule la vidéo de l'hôte passe par LiveKit, dans une salle où personne ne peut entrer (le serveur exige `onAir`).
- Suivre, bloquer, signaler ou ouvrir le profil d'une personne fictive n'envoie rien.
- Dans les jeux, une personne fictive joue comme un joueur IA (aucun téléphone derrière elle).

## Faire asseoir quelqu'un

`src/live/inviteUp.tsx` : « Qui prend une place ? » (Table, Micro Ouvert ; `Watchers` dans le live normal). Accepter une demande,
inviter quelqu'un qui regarde (`lives/{salle}/calls/{uid}`, la personne accepte ou refuse), ou inviter un ami absent.
