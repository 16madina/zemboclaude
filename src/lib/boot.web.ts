import { registerRootComponent } from 'expo';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

/** Démarrage sur le web : Skia (la table de Zembo Table) doit être chargé avant l'app.
 *  Le fichier canvaskit.wasm est servi depuis public/.
 *  Dans un fichier à part : sur téléphone, Metro n'arrive pas à lire canvaskit (il demande « fs »). */
export function boot() {
  LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(() => {
    registerRootComponent(require('../../App').default);
  });
}
