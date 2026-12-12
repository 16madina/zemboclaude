# Phase 1 : sécurisation du LIVE

**Publié le 11 décembre 2026**, avec l'accord de Madina : règles et index de la base (sans celles du karaoké), douze fonctions du serveur, et l'app sur le canal de test de son iPhone. Les autres versions de l'app (Android, boutiques) n'ont pas été mises à jour ; elles marchent avec le nouveau serveur.

Contrôlé en ligne après publication : liste des lives créée par le serveur ; chat, spectateurs, historique et sanctions fermés sans compte ; accès vidéo refusé sans compte.

## Ce qui a changé

| Sujet | Avant | Maintenant | Fichiers |
|---|---|---|---|
| Accès vidéo | n'importe quelle salle, sans limite, code valable 3 h | salles Zembo seulement, live en cours, adulte, non suspendu, 60 demandes par 5 min, code valable 10 min | `functions/index.js` (`livekitToken`), `functions/live.js` |
| 18 ans | année vérifiée, date facultative, modifiable au départ sans contrôle | date obligatoire, au jour près, et vérifiée avant chaque action (live, message, publication, invitation) | `firestore.rules` |
| Compte suspendu | pouvait encore agir jusqu'à 1 h | bloqué tout de suite par les règles | `sanctions/{uid}` |
| Live arrêté par l'administration | relançable aussitôt | bloqué 1 h (réglable) | `adminStopLive` |
| Micro coupé | l'app de l'invité obéissait | live normal : le serveur retire le droit ; autres formats : le serveur coupe le micro | `liveStageChanged` |
| Chat et spectateurs | lisibles sans compte | membres connectés ; live d'abonnés : abonnés seulement | `firestore.rules` |
| Historique | tout était effacé | `liveSessions` : durée, pic, spectateurs différents, messages, invités, raison de fin | `openSession`, `closeSession` |
| Preuves | aucune | live signalé : messages gardés 180 jours, lus par la modération seulement. Autres lives : effacés à la fin, comme le promet la politique de confidentialité (`config/live.keepChat` pour activer 30 jours plus tard) | `liveSessions/{séance}/log` |
| Liste des lives | chaque live relu toutes les 15 s par chaque app | un seul document, relu quand il change | `feeds/lives`, `src/live/liveList.ts` |
| Spectateurs | +1 / −1, erreurs possibles | recompté une fois par groupe d'arrivées ; les absents sont retirés toutes les 5 minutes | `recountViewers`, `tidyRoom` |
| Coupure | écran figé | retour automatique pendant environ 3 minutes | `src/live/connection.ts` |
| Live relancé vite | la fin de l'ancien pouvait fermer le nouveau | le nouveau live est protégé | `liveEnded` |
| Alertes « en live » | 1 000 abonnés au plus, répétées à chaque relance | tous les abonnés, une fois par quart d'heure | `liveStarted` |
| Erreurs | invisibles | remontées sans nom ni message privé, dans Administration → Erreurs | `src/lib/errors.ts`, `clientError` |

Aucun format n'a été retiré ou modifié dans son fonctionnement. Aucun écran n'a été redessiné ; trois petits ajouts de texte : « Connexion perdue, on te reconnecte… », un écran de secours si l'app plante, et l'onglet Erreurs de l'administration.

## Tests faits

- `npm test` : 111 tests réussis (dont 24 nouveaux).
- `npm run test:serveur` : 33 tests réussis, cinq fois de suite, sur une fausse base locale avec un faux LiveKit. Il faut Java.
  Un premier passage avait montré un défaut du compteur quand beaucoup de personnes arrivent ensemble : corrigé.
- Les mêmes tests de règles, lancés sur les anciennes règles : 8 sur 11 échouent. Ils détectent bien les failles.
- Règles de la base compilées par Firebase, sans publication.
- Simulateur : accueil et Découvrir s'ouvrent, avec le serveur actuel.

## Pas testé

- Un vrai live avec plusieurs téléphones ; une vraie coupure de réseau ; la coupure du micro avec le vrai LiveKit.
- Un grand nombre de spectateurs (300 arrivées simultanées testées, en local).
- Android.

## Problèmes restants

1. Le dépôt GitHub est public. Le nouveau code n'y a pas été envoyé : il n'est sauvegardé que sur ce Mac.
2. Vérifier que les demandes viennent bien de l'app (Firebase App Check) demande un réglage dans Firebase et une nouvelle version de l'app.
3. Dans un live, chaque message et chaque signe de vie de l'hôte est encore lu par chaque spectateur.
4. Les plantages du code natif ne remontent pas.
5. Garder les messages de tous les lives 30 jours demande de changer la politique de confidentialité et de prévenir les membres d'abord.
6. Les messages gardés n'ont pas encore d'écran dans l'administration (phase 3).

## Ordre de publication

Index et règles de la base, puis fonctions, puis app. L'ancienne app marche avec le nouveau serveur, et la nouvelle app avec l'ancien serveur.
