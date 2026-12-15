import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';

import { installErrorReports } from './src/lib/errors';

installErrorReports();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
if (Platform.OS === 'web') {
  // Sur le web, Skia (la table de Zembo Table) doit être chargé avant l'app.
  // Le fichier canvaskit.wasm est servi depuis public/.
  const { LoadSkiaWeb } = require('@shopify/react-native-skia/lib/module/web');
  LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(() => {
    registerRootComponent(require('./App').default);
  });
} else {
  registerRootComponent(require('./App').default);
}
