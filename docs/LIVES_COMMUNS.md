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

## Demander à participer (référence : TikTok)

Un seul panneau pour tous les formats, `src/live/AskPanel.tsx`, ouvert par le petit bonhomme « + » de la barre du bas (ou une place vide).
Chaque format passe `ask` à `useLiveDock` : titre, bouton, places libres, quand on monte, `send`, `cancel`. Décision de Madina :
**aucun bouton au-dessus des commentaires** (seulement l'épingle et le mode lent). Pastille dorée sur l'icône tant que la demande attend.

- **Un seul écran** (décision de Madina, 2026-12-14) : on envoie, le panneau se ferme tout seul. Rouvert, c'est le même, avec « Tu es 3e sur la
  liste d'attente » à la place du nombre de demandes, et un petit lien pour annuler.
- **Caméra et micro : jamais au moment de la demande**, seulement une fois accepté, avec `src/live/GuestPrepare.tsx` (tous les formats).
  Jeux, Défi et Mic d'Or passent par `useGuestReady(appelé, assis)` : rien n'est envoyé avant « Monter en direct ». Refus, ou une minute
  sans réponse : le panneau se ferme aussitôt et la place est rendue.
- Demandes : `lives/{salle}/requests/{uid}` (un document par personne : pas de doublon). Refusées par les règles si exclu, bloqué,
  suspendu, hors invités, ou live terminé.
- File d'attente : la fonction `asksChanged` écrit l'ordre dans `lives/{salle}/control/state.asks` ; chacun y lit le nombre et sa position.
- L'hôte accepte par transaction (`stage.accept`) : les places sont relues sur le serveur. `liveStageChanged` prévient la personne (`accepted`).
- Effacées : annulation, refus, départ du live (`viewerLeft`), 45 min sans réponse (`tidyRoom`), fin du live (`liveEnded`).
- Côté créateur : `AskRow` (photo, pseudo, heure, Refuser, Accepter) dans `src/live/inviteUp.tsx`.
- Jeux : `src/games/seats.ts`. Les vraies personnes passent avant les joueurs virtuels, qui cèdent leur place en salle d'attente ou
  entre deux manches, jamais pendant.

## Toucher la photo de quelqu'un

Pas de bouton « tomate » dans la barre du bas des jeux (décision de Madina, 2026-12-14). On touche la photo d'une personne : un seul panneau,
avec deux onglets à côté du solde de Zems, « Lancer » (affiché d'abord) et « Cadeaux ». Le bloc commun est `src/live/ThrowOrGift.tsx`, utilisé par
la fiche d'un joueur (`src/games/PlayerSheet.tsx`), la Table (`SeatMenuSheet`), le Micro Ouvert et le Mic d'Or (`ThrowSheet`).

## Commentaires

`LiveChat` ne montre jamais une moitié de commentaire : celui qui ne tient pas en entier est caché. Dans le Défi, la bulle de l'animateur a sa place
à elle au-dessus des commentaires (`captionH` dans `src/champions/v2/ui/layouts.ts`).
