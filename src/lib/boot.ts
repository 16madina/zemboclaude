import { registerRootComponent } from 'expo';

import App from '../../App';

/** Démarrage sur téléphone : l'app tout de suite. (La version web est dans boot.web.ts.) */
export function boot() {
  registerRootComponent(App);
}
