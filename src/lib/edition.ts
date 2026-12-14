import * as Updates from 'expo-updates';

// La version des magasins (TestFlight, App Store, Google Play) est construite avec le profil « production », donc sur ce canal.
// Apple et Google refusent ce qui n'est pas fini : elle cache les cadeaux et les Zems (« Bientôt »), la rediffusion, les exemples
// du live à deux, la Répétition et Zembo Meet. La version de Madina (canal development) garde tout.
// Pour la voir dans le simulateur : EXPO_PUBLIC_MAGASIN=1 npx expo start --dev-client
export const STORE = Updates.channel === 'production' || process.env.EXPO_PUBLIC_MAGASIN === '1';
