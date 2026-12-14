# Mise en magasin (TestFlight et Google Play)

- **Version des magasins** : profil `production` (canal `production`). `src/lib/edition.ts` (`STORE`) cache ce qui n'est pas fini : cadeaux et
  Zems, rediffusion, exemples du live à deux, Répétition, Zembo Meet. La version de Madina (canal `development`) garde tout.
- **La voir dans le simulateur** : `EXPO_PUBLIC_MAGASIN=1 npx expo start --dev-client --clear`.
- **Réglages natifs propres aux magasins** : `app.config.js` (variable `ZEMBO_MAGASIN`, posée par `eas.json`) : pas de mode « voip », pas de
  caméra en arrière-plan (le mini lecteur disparaît tout seul), pas d'autorisations de développement.
- **Numéros** : iPhone 2.0.0 (9), Android 2.0.0 (1001). À augmenter à chaque envoi.
- **Fiches** : `fiches-store-zembo.html`. Pages du site : `web/` (copie du contenu dans `web/_src/`).
- **Suppression du compte** (`wipeAccount`) : efface aussi messages privés, Hellos et rencontres, photos Zembo Meet, invitations, messages à l'équipe.
- Rien ne part chez Apple, chez Google ni en ligne sans le « oui » de Madina.
