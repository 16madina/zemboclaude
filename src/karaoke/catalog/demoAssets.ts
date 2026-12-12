import type { DemoAssets } from './MockKaraokeProvider';

// Les pistes de démonstration embarquées dans l'app (générées par scripts/karaoke-demo-tracks.py).
// Séparé du fournisseur pour que le catalogue se teste sans l'app.

export const DEMO_ASSETS: DemoAssets = {
  'lumiere-abidjan': {
    instrumental: require('../../../assets/karaoke/demo-lumiere-abidjan.m4a'),
    guide: require('../../../assets/karaoke/demo-lumiere-abidjan-guide.m4a'),
  },
  'reste-encore': { instrumental: require('../../../assets/karaoke/demo-reste-encore.m4a') },
  'chemin-du-retour': { instrumental: require('../../../assets/karaoke/demo-chemin-du-retour.m4a') },
  'plus-haut': { instrumental: require('../../../assets/karaoke/demo-plus-haut.m4a') },
  'dis-leur': { instrumental: require('../../../assets/karaoke/demo-dis-leur.m4a') },
  'golden-night': { instrumental: require('../../../assets/karaoke/demo-golden-night.m4a') },
};
