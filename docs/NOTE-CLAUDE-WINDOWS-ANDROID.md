# Note pour Claude sur le Windows de Madina : construire Zembo Android et l'envoyer sur Google Play

Écrite le 2026-12-14 par Claude sur le Mac. Madina parle français : réponds-lui en français simple, sans jargon.

## Pourquoi cette note
Les 15 constructions Android gratuites d'Expo de décembre sont épuisées. Les deux dernières (7dbcaf14, 8aca8cde) ont échoué
parce que l'ordinateur d'Expo manquait de mémoire en compilant `@shopify/react-native-skia` (« Killed »), pas à cause du code.
Il faut donc construire la version Android **2.0.0 (versionCode 1002)** sur ce Windows, puis l'envoyer sur Google Play.

## Règles de Madina (à respecter)
- **Rien n'est envoyé à Google sans son « Oui, publie »** clair pour cet envoi. Montre-lui avant ce qui va partir.
- Elle a choisi **« Directement en public »** : piste **Production**, pas de tests internes.
- Le problème de suppression d'appli dans la Play Console est **déjà réglé** par elle : Google demande juste une nouvelle version.
  N'en reparle pas, sauf si la Play Console bloque vraiment l'ajout de la version.
- La clé de signature, les mots de passe et les clés ne passent **jamais** dans la discussion ni dans Git. Elle les tape elle-même.
- Ne crée pas de compte, ne paie rien, ne remplis pas de mot de passe à sa place.
- Les téléchargements (Android Studio, JDK…) : demande-lui d'abord (nom, source, taille).
- Commits avec la ligne `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Le dépôt doit rester **privé**.

## Ce qu'il faut
- Branche **`defi-v2-en-cours`** (pas `main`).
- Node 20 ou plus récent (le Mac a Node 24), `npm` (le projet a `package-lock.json`).
- Android Studio (il apporte le JDK 17 et le SDK). Le NDK et CMake 3.22.1 se téléchargent pendant la première construction.
- Au moins 16 Go de mémoire conseillés et environ 15 Go de place libre.

## Étapes
1. `git clone` puis `git checkout defi-v2-en-cours`, puis `npm ci`.
2. Générer le dossier Android **en mode magasin** (PowerShell) :
   ```powershell
   $env:ZEMBO_MAGASIN = "1"; $env:EXPO_PUBLIC_MAGASIN = "1"
   npx expo prebuild --platform android --clean
   ```
   `ZEMBO_MAGASIN=1` est indispensable : `app.config.js` retire alors les autorisations de développement et
   pose le canal de mises à jour **`production`** (`expo-channel-name`). Sans lui, l'app ne reçoit pas les mises à jour.
   Vérifie dans `android/app/src/main/AndroidManifest.xml` la ligne `UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY`
   avec `production`, et `versionCode 1002` / `versionName "2.0.0"` dans `android/app/build.gradle`.
   Le dossier `android/` est généré : ne le mets pas dans Git (il est dans `.gitignore`).
3. Moins de mémoire : dans `android/gradle.properties`, mets
   `reactNativeArchitectures=armeabi-v7a,arm64-v8a` (les téléphones ; pas besoin de x86).
4. **La clé de signature** : Google Play attend la clé d'envoi gardée chez Expo (« Build Credentials EA_MGR41Jy (default) »).
   Madina la télécharge elle-même : `npx eas-cli@latest credentials -p android` → profil production →
   « Keystore » → « Download ». Elle obtient le fichier `.jks` et ses mots de passe. Elle les garde hors du dépôt.
   Dans Android Studio : *Build → Generate Signed App Bundle* → Android App Bundle → elle choisit le `.jks` et tape
   les mots de passe → variante **release**. (Ou `gradlew :app:bundleRelease` avec la signature réglée dans
   `%USERPROFILE%\.gradle\gradle.properties`, jamais dans le dépôt.)
5. Le fichier obtenu : `android/app/release/app-release.aab` (ou `android/app/build/outputs/bundle/release/`).
   Vérifie qu'il fait plusieurs dizaines de Mo et qu'il est signé (`keytool -printcert -jarfile app-release.aab`).
6. Si possible, installe-le sur un téléphone Android pour un essai rapide (bundletool ou un APK release) :
   l'app doit s'ouvrir sur l'accueil « Pour toi », et au 2ᵉ lancement recevoir la mise à jour `production`.

## Envoi dans la Play Console (avec Madina, et seulement après son « Oui, publie »)
- Appli « Zembo », id `com.zembo.app`. **Production → Créer une version** → déposer le `.aab`.
  Si Google refuse la clé (« signée avec la mauvaise clé »), arrête et explique-le-lui : ne change rien d'autre.
- La fiche du magasin parle encore de l'ancienne appli de rencontres. Tout est prêt dans le dépôt :
  - `fiches-store-zembo.html` : nom, catégorie **Réseaux sociaux**, description courte et complète, réponses à toutes les déclarations ;
  - `images-google-play/` : cinq captures 1080×1920 et `presentation-1024x500.jpg`.
  Remplacer aussi les anciennes captures téléphone et tablettes, et les mots-clés « Rencontres ».
- **À faire par Madina elle-même** : la déclaration « Statut de commerçant au niveau de l'appli » et un **compte de test**
  pour les vérificateurs de Google (créé dans Zembo, mot de passe tapé par elle dans la Play Console).
- **Connexion Google (SHA-1)** : `google-services.json` connaît deux empreintes, `6c8fc7d78bfb5a370ea253e6b00e129d3e853572`
  et `8e1087ab21aeb15193e266fbf33a53af9ce2db82`. Dans la Play Console, page **Intégrité de l'application**, compare
  l'empreinte SHA-1 de la clé de signature d'appli de Google. Si elle manque, dis à Madina de l'ajouter dans Firebase
  (projet `zembo-claude`, appli Android `com.zembo.app`), sinon « Se connecter avec Google » échouera.
- Avant l'examen par Google : la page `web/privacy.html` (phrase sur l'accord pour la voix) doit être mise en ligne sur
  https://zembo-claude.web.app. C'est le Mac qui s'en occupe, avec l'accord de Madina.

## Solution de secours
La version **1001** est déjà construite chez Expo (construction `19f2a3c4-d4cf-4195-a651-b5e86cde55df`).
Même partie native ; elle reçoit les nouveautés au 2ᵉ lancement. À n'utiliser que si Madina le choisit.

## À la fin
Dis à Madina ce qui est parti, sur quelle piste, et ce qui reste. Écris un court résumé dans `docs/MISE_EN_MAGASIN.md`.
