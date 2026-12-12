import { RemoteKaraokeProvider } from './RemoteKaraokeProvider';

// Adaptateur Stingray Karaoke (https://karaoke-api-doc.stingray.com/).
// Préparé, éteint : il s'allumera quand Zembo aura les accès et le contrat de diffusion.
// À faire à ce moment-là, côté serveur (jamais dans l'app) : authentification, renouvellement des jetons,
// recherche, métadonnées, lecture sécurisée, paroles synchronisées, restrictions de pays, erreurs,
// limitation des requêtes et suivi de l'utilisation, d'après la documentation officielle de Stingray.
export class StingrayProvider extends RemoteKaraokeProvider {
  readonly id = 'stingray' as const;
  readonly label = 'Stingray Karaoke';
}
