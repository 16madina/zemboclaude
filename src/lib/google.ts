import { Platform, TurboModuleRegistry } from 'react-native';

// Connexion avec Google (projet Firebase « Zembo Claude »).
// Ces identifiants sont publics : ils disent seulement à Google quelle app demande la connexion.
const WEB_CLIENT_ID = '599076829604-67j3ralhsjqrflcaldq7lq8772fant7p.apps.googleusercontent.com';
const IOS_CLIENT_ID = '599076829604-q3p2bjthnbufrdi71dmendggbeouot21.apps.googleusercontent.com';

type Lib = typeof import('@react-native-google-signin/google-signin');
let lib: Lib | null | undefined;

// Le module natif n'existe que dans les versions de l'app construites après son ajout :
// sur une version plus ancienne (mise à jour reçue à distance), on cache simplement le bouton.
function load(): Lib | null {
  if (lib !== undefined) return lib;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- chargé seulement si le module natif est là
  lib = TurboModuleRegistry.get('RNGoogleSignin') ? (require('@react-native-google-signin/google-signin') as Lib) : null;
  lib?.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, iosClientId: IOS_CLIENT_ID || undefined });
  return lib;
}

export const googleAvailable = () => (Platform.OS === 'ios' && !IOS_CLIENT_ID ? false : !!load());

/** Ouvre la fenêtre Google. Renvoie le jeton à donner à Firebase, ou null si la personne a annulé. */
export async function googleIdToken(): Promise<string | null> {
  const l = load();
  if (!l) throw Object.assign(new Error('google'), { code: 'google/unavailable' });
  const { GoogleSignin, isSuccessResponse } = l;
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) return null;
  if (!res.data.idToken) throw Object.assign(new Error('google'), { code: 'google/no-token' });
  return res.data.idToken;
}

/** À la déconnexion : la prochaine fois, Google redemande quel compte utiliser */
export async function googleSignOut() {
  if (!lib) return;
  await lib.GoogleSignin.signOut().catch(() => {});
}

/** À la suppression du compte : Zembo n'a plus accès au compte Google */
export async function googleRevoke() {
  const l = load();
  if (!l) return;
  await l.GoogleSignin.revokeAccess().catch(() => {});
  await l.GoogleSignin.signOut().catch(() => {});
}
