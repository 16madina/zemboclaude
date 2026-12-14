// L'accès à la caméra et au micro, demandé seulement au moment de jouer.

/** Chargé à l'usage : le module caméra n'est pas dans tous les builds */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const camera = () => (require('expo-camera') as typeof import('expo-camera')).Camera;

/** Déjà autorisés ? (ne demande rien) */
export async function cameraAccess() {
  try {
    const [c, m] = await Promise.all([camera().getCameraPermissionsAsync(), camera().getMicrophonePermissionsAsync()]);
    return c.granted && m.granted;
  } catch {
    return false;
  }
}
/** Demande l'accès si besoin ; faux si la personne refuse */
export async function askCamera() {
  try {
    const c = await camera().requestCameraPermissionsAsync();
    const m = await camera().requestMicrophonePermissionsAsync();
    return c.granted && m.granted;
  } catch {
    // build sans ce module (aperçu) : on laisse demander
    return true;
  }
}
