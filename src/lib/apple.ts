import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

// Connexion avec Apple (iPhone seulement). Apple l'exige dès qu'une app propose « Continuer avec Google ».
// Les modules ne sont chargés que s'ils existent dans la version installée : sur une version plus
// ancienne (mise à jour reçue à distance), le bouton reste simplement caché.

type AppleLib = typeof import('expo-apple-authentication');
type CryptoLib = typeof import('expo-crypto');

function libs(): { apple: AppleLib; crypto: CryptoLib } | null {
  if (Platform.OS !== 'ios') return null;
  if (!requireOptionalNativeModule('ExpoAppleAuthentication') || !requireOptionalNativeModule('ExpoCrypto')) return null;
  /* eslint-disable @typescript-eslint/no-require-imports -- chargés seulement si les modules natifs sont là */
  return { apple: require('expo-apple-authentication') as AppleLib, crypto: require('expo-crypto') as CryptoLib };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/** Vrai quand « Continuer avec Apple » peut s'afficher sur ce téléphone */
export function useAppleAvailable() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const l = libs();
    if (!l) return;
    l.apple
      .isAvailableAsync()
      .then(setOk)
      .catch(() => setOk(false));
  }, []);
  return ok;
}

export type AppleResult = { idToken: string; rawNonce: string; prenom: string; nom: string; authorizationCode: string | null };

/** Ouvre la fenêtre Apple. Renvoie null si la personne a annulé. */
export async function appleSignIn(): Promise<AppleResult | null> {
  const l = libs();
  if (!l) throw Object.assign(new Error('apple'), { code: 'apple/unavailable' });
  const { apple, crypto } = l;
  // un code à usage unique : Firebase vérifie qu'il correspond à celui donné à Apple
  const rawNonce = crypto.randomUUID() + crypto.randomUUID();
  const nonce = await crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    const c = await apple.signInAsync({
      requestedScopes: [apple.AppleAuthenticationScope.FULL_NAME, apple.AppleAuthenticationScope.EMAIL],
      nonce,
    });
    if (!c.identityToken) throw Object.assign(new Error('apple'), { code: 'apple/no-token' });
    // Apple ne donne le nom qu'à la toute première connexion
    return { idToken: c.identityToken, rawNonce, prenom: c.fullName?.givenName ?? '', nom: c.fullName?.familyName ?? '', authorizationCode: c.authorizationCode };
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}
