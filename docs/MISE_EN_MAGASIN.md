# Mise en magasin (TestFlight et Google Play)

- **Version des magasins** : profil `production` (canal `production`). `src/lib/edition.ts` (`STORE`) cache ce qui n'est pas fini : cadeaux et
  Zems, rediffusion, exemples du live à deux, Répétition, Zembo Meet. La version de Madina (canal `development`) garde tout.
- **La voir dans le simulateur** : `EXPO_PUBLIC_MAGASIN=1 npx expo start --dev-client --clear`.
- **Réglages natifs propres aux magasins** : `app.config.js` (variable `ZEMBO_MAGASIN`, posée par `eas.json`) : pas de mode « voip », pas de
  caméra en arrière-plan (le mini lecteur disparaît tout seul), pas d'autorisations de développement.
- **Numéros** : iPhone 2.0.0 (9), Android 2.0.0 (1002). À augmenter à chaque envoi.
- **Fiches** : `fiches-store-zembo.html`. Pages du site : `web/` (copie du contenu dans `web/_src/`).
- **Suppression du compte** (`wipeAccount`) : efface aussi messages privés, Hellos et rencontres, photos Zembo Meet, invitations, messages à l'équipe.
- Rien ne part chez Apple, chez Google ni en ligne sans le « oui » de Madina.
- **Accord pour l'intelligence artificielle** (Apple 5.1.2(i), raison du refus de février 2026) : `src/champions/voiceConsent.tsx`. La première fois
  qu'on monte jouer au Défi, l'app dit ce qui part chez Microsoft Azure (quelques secondes de voix, le pseudo prononcé) et demande. Sans « oui » :
  l'hôte ne fait pas écouter la personne (`mayHear`) et le narrateur dit « Candidat 3 » (`spokenName`). Le choix se change dans les Paramètres.
  Toute nouvelle fonction qui envoie une donnée à une IA doit demander de la même façon.
