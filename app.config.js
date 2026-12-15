// La configuration de l'app reste dans app.json. Ici, seulement ce qui change pour la version des magasins
// (profil « production » dans eas.json, qui pose ZEMBO_MAGASIN=1) :
// - pas de mode « voip » ni de caméra en arrière-plan : ils ne servaient qu'au mini lecteur pendant le partage d'écran,
//   et Apple réserve ce mode aux appels (règle 2.5.4). `floatAvailable` devient faux tout seul ;
// - pas de textes ni d'autorisations qui ne servent qu'aux versions de développement.
const { withInfoPlist } = require('expo/config-plugins');

const withoutDevNetwork = (config) =>
  withInfoPlist(config, (c) => {
    delete c.modResults.NSLocalNetworkUsageDescription;
    delete c.modResults.NSBonjourServices;
    return c;
  });

module.exports = ({ config }) => {
  if (process.env.ZEMBO_MAGASIN !== '1') return config;
  const plugins = config.plugins.map((p) => {
    if (Array.isArray(p) && p[0] === '@livekit/react-native-expo-plugin') return [p[0], { ...p[1], ios: { ...p[1].ios, enableMultitaskingCameraAccess: false } }];
    // expo-audio ajoute par défaut un service Android « lecture en arrière-plan » (FOREGROUND_SERVICE_MEDIA_PLAYBACK)
    // que Zembo n'utilise jamais (pas de commandes sur l'écran verrouillé) ; Google exige une vidéo pour chaque service : on le retire
    if (p === 'expo-audio') return ['expo-audio', { enableBackgroundPlayback: false }];
    return p;
  });
  return {
    ...config,
    ios: { ...config.ios, infoPlist: { ...config.ios.infoPlist, UIBackgroundModes: ['audio'] } },
    android: { ...config.android, blockedPermissions: [...config.android.blockedPermissions, 'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'] },
    // Le canal des mises à jour. Les constructions EAS le posent elles-mêmes ; une construction faite ailleurs
    // (Android Studio sur Windows, docs/NOTE-CLAUDE-WINDOWS-ANDROID.md) en a besoin pour recevoir la branche « production ».
    updates: { ...config.updates, requestHeaders: { ...config.updates?.requestHeaders, 'expo-channel-name': 'production' } },
    // en premier : les corrections s'appliquent après tous les autres plugins
    plugins: [withoutDevNetwork, ...plugins],
  };
};
