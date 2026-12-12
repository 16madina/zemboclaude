import { RemoteKaraokeProvider } from './RemoteKaraokeProvider';

// Adaptateur KaraFun (https://business.karafun.com/fr/api-integrations).
// Préparé, éteint : il s'allumera quand Zembo aura les accès et le contrat de diffusion.
// À faire à ce moment-là, côté serveur (jamais dans l'app) : authentification, renouvellement des jetons,
// recherche, métadonnées, lecture sécurisée, paroles synchronisées, restrictions de pays, erreurs,
// limitation des requêtes et suivi de l'utilisation, d'après la documentation officielle de KaraFun.
export class KaraFunProvider extends RemoteKaraokeProvider {
  readonly id = 'karafun' as const;
  readonly label = 'KaraFun';
}
