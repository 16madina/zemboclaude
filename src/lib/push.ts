import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

// Notifications push : le téléphone donne une adresse (jeton Expo), rangée dans users/{uid}.pushTokens.
// Les fonctions Firebase envoient ensuite les alertes (abonné, j'aime, commentaire, live, demande de scène).
// Le module natif n'existe que dans les versions construites après son ajout : sinon, on ne fait rien.

type Lib = typeof import('expo-notifications');
let lib: Lib | null | undefined;
function load(): Lib | null {
  if (lib !== undefined) return lib;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- chargé seulement si le module natif est là
  lib = requireOptionalNativeModule('ExpoPushTokenManager') ? (require('expo-notifications') as Lib) : null;
  // app ouverte : pas de bandeau du téléphone, c'est le bandeau Zembo qui s'affiche (InAppBanner) ;
  // la notification reste dans le centre de notifications
  lib?.setNotificationHandler({
    handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: true }),
  });
  return lib;
}

/** Ce que contient une alerte : où aller quand on la touche */
export type PushData = {
  kind?: 'follow' | 'like' | 'comment' | 'live' | 'request' | 'accepted' | 'meet' | 'support' | 'report' | 'dm';
  /** la personne qui a déclenché la notification (et son pseudo) */
  from?: string;
  pseudo?: string;
  postId?: string;
  room?: string;
  uid?: string;
  /** Zembo Meet : onglet à ouvrir */
  tab?: 'hellos' | 'messages';
};

const ASKED = 'zembo.push.asked';
let myToken: string | null = null;

async function getToken(l: Lib): Promise<string | null> {
  if (Platform.OS === 'android') {
    await l.setNotificationChannelAsync('default', { name: 'Zembo', importance: l.AndroidImportance.HIGH, lightColor: '#D4AF37' });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data } = await l.getExpoPushTokenAsync({ projectId });
  return data;
}

/**
 * Une fois connecté (avec sa fiche Zembo) : demande la permission la première fois,
 * puis range l'adresse de ce téléphone. Toucher une alerte appelle `onOpen`.
 */
export function usePush(uid: string | null, onOpen: (d: PushData) => void) {
  const openRef = useRef(onOpen);
  useEffect(() => {
    openRef.current = onOpen;
  }, [onOpen]);

  // alerte touchée (app ouverte, en arrière-plan, ou lancée par l'alerte)
  useEffect(() => {
    const l = load();
    if (!l) return;
    const sub = l.addNotificationResponseReceivedListener((r) => openRef.current(r.notification.request.content.data as PushData));
    const last = l.getLastNotificationResponse();
    if (last) {
      openRef.current(last.notification.request.content.data as PushData);
      l.clearLastNotificationResponse();
    }
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const l = load();
    if (!l || !uid) return;
    let alive = true;
    // un petit délai : on ne demande pas la permission pendant l'animation d'ouverture
    const t = setTimeout(async () => {
      try {
        let { status } = await l.getPermissionsAsync();
        if (status === 'undetermined' && !(await AsyncStorage.getItem(ASKED))) {
          await AsyncStorage.setItem(ASKED, '1');
          status = (await l.requestPermissionsAsync()).status;
        }
        if (status !== 'granted' || !alive) return;
        const token = await getToken(l);
        if (!token || !alive) return;
        myToken = token;
        await updateDoc(doc(db, 'users', uid), { pushTokens: arrayUnion(token) });
      } catch {
        // simulateur, pas de réseau… on réessaiera à la prochaine ouverture
      }
    }, 4000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [uid]);
}

/** À la déconnexion : ce téléphone ne reçoit plus les alertes de ce compte */
export async function forgetPushToken(uid: string) {
  if (!myToken) return;
  await updateDoc(doc(db, 'users', uid), { pushTokens: arrayRemove(myToken) }).catch(() => {});
  myToken = null;
}
