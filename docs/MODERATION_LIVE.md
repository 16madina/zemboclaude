# Modération des lives

Un seul système pour tous les formats (live, salon audio, Table, Micro Ouvert, Mic d'Or Thérapie, Karaoké, Lettres d'Or, Mot d'Or, Défi des Champions).

## Où est quoi
- **Serveur** : `functions/livemod.js`, fonction `liveMod`. Vérifie qui demande et ses permissions, applique, écrit l'historique.
- **App** : `src/live/mod/`. Chaque écran de live appelle `useModeration(salle, hôte)` et pose `mod.layer` et `mod.notice`.
- **Page** : `src/live/mod/MyMods.tsx` (Paramètres → Mes modérateurs, et Centre LIVE).
- **Essais** : `tests/server/*.test.mjs`, `functions/test/live.test.js`, `src/live/__tests__/`.

## Données
| Chemin | Contenu | Lu par |
|---|---|---|
| `liveMods/{créateur}` | mots interdits, anti-spam | créateur ; modérateurs avec « filtres » |
| `liveMods/{créateur}/mods/{uid}` | permissions, durée du rôle, nombre d'actions | créateur, la personne |
| `liveMods/{créateur}/log/{id}` | historique, 90 jours, sans le texte des messages | créateur |
| `lives/{salle}/control/state` | modérateurs, mode lent, épingle | membres connectés |
| `lives/{salle}/silenced/{uid}` | sourdine : motif, fin, qui | créateur, modérateurs « sourdine », la personne |
| `lives/{salle}/bans/{uid}` | exclusion : motif, heure, qui | créateur, modérateurs « exclure », la personne |

Aucun téléphone n'écrit dans ces documents, sauf `bans` par l'hôte (anciennes versions de l'app).

## Quatre choses différentes
1. **Sourdine** : la personne regarde, mais n'écrit plus (30 s, 1, 5, 10 min, ou tout le live).
2. **Micro coupé** : un invité sur scène ne parle plus, mais peut écrire.
3. **Exclusion** : dehors jusqu'à la fin du live ; le serveur refuse son retour. Seul le créateur réintègre.
4. **Blocage** : définitif, dans tout Zembo.

## Publier (dans cet ordre, après accord)
index et règles Firestore (sans le karaoké) → fonctions → site → app.

**Où la trouver** : dans les trois points du live, et sur la fiche d'une personne. Pas de bouton dans la barre du bas (décision de Madina, 2026-12-14).
