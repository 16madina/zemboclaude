import { createElement, useEffect, useRef, useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { type ImageStyle, type StyleProp } from 'react-native';
import { Image } from 'expo-image';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { app, auth, db } from './firebase';
import { fakeOf, fakePhoto, isFake } from '../live/essai/people';
import { upload } from '../post/posts';
import { Initial } from '../components/Initial';

// Fiche publique d'un membre (profiles/{uid}) : sa photo, sa petite bio et son nom affiché,
// plus les compteurs tenus par le serveur (abonnés, abonnements, j'aime).
// La photo est dans le stockage : avatars/{uid}/… (visible par tout le monde, envoyée seulement par la personne).

export type PublicProfile = { photo?: string | null; bio?: string; name?: string; pseudo?: string; /** déjà dans la recherche (version de l'index) */ searchV?: number };

// une seule écoute par membre, partagée par tous les écrans qui l'affichent
const cache = new Map<string, PublicProfile | null>();
const subs = new Map<string, { n: number; stop: () => void; cbs: Set<(p: PublicProfile | null) => void> }>();

function listen(uid: string, cb: (p: PublicProfile | null) => void) {
  // public fictif d'une répétition : sa fiche est dans l'app
  if (isFake(uid)) {
    const pseudo = fakeOf(uid)?.pseudo ?? '';
    cb({ photo: fakePhoto(uid), name: pseudo, pseudo, bio: '' });
    return () => {};
  }
  let s = subs.get(uid);
  if (!s) {
    const cbs = new Set<(p: PublicProfile | null) => void>();
    const stop = onSnapshot(
      doc(db, 'profiles', uid),
      (snap) => {
        const d = snap.data();
        const p = d
          ? {
              photo: typeof d.photo === 'string' ? d.photo : null,
              bio: typeof d.bio === 'string' ? d.bio : '',
              name: typeof d.name === 'string' ? d.name : '',
              pseudo: typeof d.pseudo === 'string' ? d.pseudo : '',
              searchV: typeof d.searchV === 'number' ? d.searchV : 0,
            }
          : null;
        cache.set(uid, p);
        cbs.forEach((f) => f(p));
      },
      () => {},
    );
    s = { n: 0, stop, cbs };
    subs.set(uid, s);
  }
  s.n += 1;
  s.cbs.add(cb);
  return () => {
    const cur = subs.get(uid);
    if (!cur) return;
    cur.cbs.delete(cb);
    cur.n -= 1;
    if (cur.n <= 0) {
      cur.stop();
      subs.delete(uid);
    }
  };
}

/** La fiche publique d'un membre, en direct (null : pas encore de fiche) */
export function usePublicProfile(uid: string | null | undefined) {
  const [p, setP] = useState<PublicProfile | null>(() => (uid ? (cache.get(uid) ?? null) : null));
  useEffect(() => {
    if (!uid) return setP(null);
    setP(cache.get(uid) ?? null);
    return listen(uid, setP);
  }, [uid]);
  return p;
}

/** Rond avec la photo du membre, ou son initiale s'il n'en a pas */
export function Avatar({ uid, name, size, style }: { uid?: string | null; name: string; size: number; style?: StyleProp<ImageStyle> }) {
  const p = usePublicProfile(uid);
  if (p?.photo) return createElement(Image, { source: p.photo, style: [{ width: size, height: size, borderRadius: size / 2 }, style], contentFit: 'cover', transition: 150 });
  return createElement(Initial, { name, size });
}

/** Envoie ma nouvelle photo de profil et renvoie son lien */
export async function uploadAvatar(localUri: string) {
  const me = auth.currentUser?.uid;
  if (!me) throw new Error('non-connecte');
  return upload(`avatars/${me}/${Date.now()}.jpg`, localUri, 'image/jpeg');
}

/** Met à jour ma fiche publique (photo, bio, nom affiché) */
export async function saveMyPublicProfile(p: PublicProfile) {
  const me = auth.currentUser?.uid;
  if (!me) throw new Error('non-connecte');
  await setDoc(doc(db, 'profiles', me), p, { merge: true });
}

/** Mon pseudo et mon nom sur ma fiche publique (pour qu'on me trouve dans les listes d'amis et d'invitations) */
export function useEnsurePublicIdentity(uid: string | null | undefined, pseudo: string | undefined, name: string) {
  const p = usePublicProfile(uid);
  // pas encore dans la recherche (compte créé avant elle) : le serveur m'y ajoute
  const asked = useRef('');
  useEffect(() => {
    if (!uid || !p || p.searchV || asked.current === uid) return;
    const t = setTimeout(() => {
      asked.current = uid;
      httpsCallable(getFunctions(app, 'europe-west1'), 'indexMe')().catch(() => {
        asked.current = '';
      });
    }, 3000);
    return () => clearTimeout(t);
  }, [uid, p]);
  useEffect(() => {
    if (!uid || !pseudo) return;
    if (p && p.pseudo === pseudo && (p.name || !name)) return;
    // la fiche n'existe pas encore (p === null) ou il lui manque le pseudo ou le nom
    const t = setTimeout(() => {
      saveMyPublicProfile({ pseudo, ...(p?.name ? {} : { name: name.slice(0, 60) }) }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [uid, pseudo, name, p]);
}
