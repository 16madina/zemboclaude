import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { deleteDoc, doc, getDoc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from './firebase';
import { googleIdToken, googleSignOut } from './google';
import { appleSignIn } from './apple';
import { forgetPushToken } from './push';
import { badName } from './moderation';

// Compte Zembo (Firebase Auth) + fiche utilisateur (Firestore : users/{uid})

export type ZemboProfile = {
  uid: string;
  nom: string;
  prenom: string;
  pseudo: string;
  email: string;
  pays: string;
  telephone: string;
  /** suspendu par l'administration */
  banned?: boolean;
};

// MODE TEST : permet d'entrer dans l'app sans compte, pour essayer.
// À mettre sur false avant la mise en ligne sur l'App Store.
export const TEST_MODE = true;

const GUEST_PROFILE: ZemboProfile = { uid: 'invite', nom: 'Test', prenom: 'Invité', pseudo: 'invite', email: '', pays: '', telephone: '' };

export type SignUpData = Omit<ZemboProfile, 'uid'> & { password: string };
/** Ce qu'on demande après une connexion Google (l'email vient de Google) */
export type ProfileData = Omit<ZemboProfile, 'uid' | 'email'>;

type Ctx = {
  user: User | null;
  profile: ZemboProfile | null;
  loading: boolean;
  signUp: (d: SignUpData) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** Connexion avec Google. Renvoie false si la personne a fermé la fenêtre Google. */
  signInGoogle: () => Promise<boolean>;
  /** Connexion avec Apple (iPhone). Renvoie false si la personne a fermé la fenêtre Apple. */
  signInApple: () => Promise<boolean>;
  /** Prénom et nom donnés par Apple à la première connexion (pour préremplir le profil) */
  nameHint: { prenom: string; nom: string } | null;
  /** Connecté (avec Google) mais pas encore de fiche Zembo : il faut choisir un pseudo */
  needsProfile: boolean;
  completeProfile: (d: ProfileData) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  /** Ouvre l'écran de connexion si besoin, puis lance `then` une fois connecté */
  requireAuth: (reason: string, then?: () => void) => void;
  authPrompt: { reason: string } | null;
  closeAuth: (success: boolean) => void;
  /** mode test : connecté sans compte */
  guest: boolean;
  enterGuest: () => void;
};

const SessionCtx = createContext<Ctx | null>(null);

export const normalizePseudo = (v: string) =>
  v
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 20);

/** Message en français pour une erreur Firebase */
export function authError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const msg = (e as { message?: string })?.message ?? '';
  if (msg === 'pseudo-pris') return 'Ce pseudo est déjà pris. Choisis-en un autre.';
  if (msg === 'pseudo-interdit') return 'Ce pseudo n’est pas autorisé sur Zembo. Choisis-en un autre.';
  if (msg === 'nom-interdit') return 'Ce prénom ou ce nom n’est pas autorisé sur Zembo.';
  if (code === 'google/unavailable') return 'Mets Zembo à jour pour te connecter avec Google.';
  if (code === 'google/no-token' || code === 'DEVELOPER_ERROR' || code === '10') return 'La connexion Google ne marche pas encore sur cette version. Utilise ton email.';
  if (code === 'apple/unavailable') return 'Mets Zembo à jour pour te connecter avec Apple.';
  if (code === 'apple/no-token' || code === 'ERR_REQUEST_FAILED' || code === 'ERR_REQUEST_UNKNOWN') return 'La connexion Apple n’a pas abouti. Réessaie ou utilise ton email.';
  if (code === 'IN_PROGRESS') return 'La connexion Google est déjà en cours.';
  if (code === 'PLAY_SERVICES_NOT_AVAILABLE') return 'Les services Google Play sont absents ou à mettre à jour sur ce téléphone.';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Cet email est déjà utilisé. Connecte-toi plutôt.';
    case 'auth/invalid-email':
      return "Cette adresse email n'est pas valide.";
    case 'auth/weak-password':
      return 'Mot de passe trop court (6 caractères minimum).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email ou mot de passe incorrect.';
    case 'auth/user-disabled':
      return 'Ce compte a été suspendu par la modération Zembo.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives. Réessaie dans quelques minutes.';
    case 'auth/network-request-failed':
      return 'Pas de connexion internet.';
    case 'auth/requires-recent-login':
      return 'Pour des raisons de sécurité, reconnecte-toi puis réessaie.';
    case 'auth/account-exists-with-different-credential':
      return 'Un compte Zembo existe déjà avec cet email. Connecte-toi avec ton mot de passe.';
    case 'auth/missing-email':
      return 'Indique ton adresse email.';
    default:
      return "Une erreur est survenue. Réessaie.";
  }
}

/** Pseudo, prénom et nom : pas d'insultes */
function checkNames(d: { pseudo: string; prenom: string; nom: string }) {
  if (badName(normalizePseudo(d.pseudo))) throw new Error('pseudo-interdit');
  if (badName(d.prenom) || badName(d.nom)) throw new Error('nom-interdit');
}

/** Réserve le pseudo et crée la fiche users/{uid} (d'un seul coup, pour qu'aucun pseudo ne soit pris deux fois) */
async function createProfile(uid: string, d: ProfileData & { email: string }) {
  const pseudo = normalizePseudo(d.pseudo);
  await runTransaction(db, async (tx) => {
    const nameRef = doc(db, 'usernames', pseudo);
    if ((await tx.get(nameRef)).exists()) throw new Error('pseudo-pris');
    tx.set(nameRef, { uid });
    tx.set(doc(db, 'users', uid), {
      nom: d.nom.trim(),
      prenom: d.prenom.trim(),
      pseudo,
      email: d.email.trim(),
      pays: d.pays,
      telephone: d.telephone.trim(),
      createdAt: serverTimestamp(),
      // case cochée à l'inscription : conditions d'utilisation + politique de confidentialité
      termsAcceptedAt: serverTimestamp(),
    });
  });
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [profile, setProfile] = useState<ZemboProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authPrompt, setAuthPrompt] = useState<{ reason: string } | null>(null);
  const after = useRef<(() => void) | null>(null);
  const [guest, setGuest] = useState(false);
  const guestRef = useRef(false);
  const [nameHint, setNameHint] = useState<{ prenom: string; nom: string } | null>(null);
  const needsProfileRef = useRef(false);

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        if (!u) {
          setProfile(null);
          setLoading(false);
        }
      }),
    [],
  );

  // fiche utilisateur en temps réel
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        setProfile(snap.exists() ? ({ uid: user.uid, ...snap.data() } as ZemboProfile) : null);
        setLoading(false);
      },
      () => setLoading(false),
    );
  }, [user]);

  const signUp = useCallback(async (d: SignUpData) => {
    checkNames(d);
    const pseudo = normalizePseudo(d.pseudo);
    // vérification rapide avant de créer le compte
    const taken = await getDoc(doc(db, 'usernames', pseudo));
    if (taken.exists()) throw new Error('pseudo-pris');

    const cred = await createUserWithEmailAndPassword(auth, d.email.trim(), d.password);
    try {
      await createProfile(cred.user.uid, d);
      await updateProfile(cred.user, { displayName: `${d.prenom.trim()} ${d.nom.trim()}` });
    } catch (e) {
      // le pseudo a été pris entre-temps : on annule le compte créé
      await deleteUser(cred.user).catch(() => {});
      throw e;
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signInGoogle = useCallback(async () => {
    const idToken = await googleIdToken();
    if (!idToken) return false;
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return true;
  }, []);

  const signInApple = useCallback(async () => {
    const r = await appleSignIn();
    if (!r) return false;
    if (r.prenom || r.nom) setNameHint({ prenom: r.prenom, nom: r.nom });
    const cred = new OAuthProvider('apple.com').credential({ idToken: r.idToken, rawNonce: r.rawNonce });
    await signInWithCredential(auth, cred);
    return true;
  }, []);

  const completeProfile = useCallback(async (d: ProfileData) => {
    const u = auth.currentUser;
    if (!u) return;
    checkNames(d);
    const pseudo = normalizePseudo(d.pseudo);
    const taken = await getDoc(doc(db, 'usernames', pseudo));
    if (taken.exists()) throw new Error('pseudo-pris');
    await createProfile(u.uid, { ...d, email: u.email ?? '' });
    await updateProfile(u, { displayName: `${d.prenom.trim()} ${d.nom.trim()}` }).catch(() => {});
  }, []);

  const signOut = useCallback(async () => {
    guestRef.current = false;
    setGuest(false);
    if (auth.currentUser) {
      await forgetPushToken(auth.currentUser.uid);
      await fbSignOut(auth);
    }
    await googleSignOut();
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  // Suppression complète du compte (exigée par l'App Store)
  const deleteAccount = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) return;
    // Firebase n'accepte la suppression que si la connexion date de moins de 5 minutes :
    // on le vérifie avant d'effacer quoi que ce soit.
    const last = Date.parse(u.metadata.lastSignInTime ?? '');
    if (!last || Date.now() - last > 4.5 * 60 * 1000) throw Object.assign(new Error('recent'), { code: 'auth/requires-recent-login' });
    const snap = await getDoc(doc(db, 'users', u.uid));
    const pseudo = snap.exists() ? (snap.data().pseudo as string) : null;
    const world = await getDoc(doc(db, 'worldProfiles', u.uid));
    const worldName = world.exists() ? (world.data().username as string | undefined) : undefined;
    // les données d'abord (il faut encore être connecté pour les effacer), puis le compte
    await Promise.allSettled([
      deleteDoc(doc(db, 'worldProfiles', u.uid)),
      worldName ? deleteDoc(doc(db, 'worldUsernames', worldName)) : Promise.resolve(),
      pseudo ? deleteDoc(doc(db, 'usernames', pseudo)) : Promise.resolve(),
    ]);
    await deleteDoc(doc(db, 'users', u.uid)).catch(() => {});
    await deleteUser(u);
  }, []);

  const requireAuth = useCallback((reason: string, then?: () => void) => {
    if ((auth.currentUser && !needsProfileRef.current) || guestRef.current) {
      then?.();
      return;
    }
    after.current = then ?? null;
    setAuthPrompt({ reason });
  }, []);

  const closeAuth = useCallback((success: boolean) => {
    setAuthPrompt(null);
    const fn = after.current;
    after.current = null;
    if (success && fn) setTimeout(fn, 450);
  }, []);

  const enterGuest = useCallback(() => {
    guestRef.current = true;
    setGuest(true);
    closeAuth(true);
  }, [closeAuth]);

  const shownProfile = user ? profile : guest ? GUEST_PROFILE : null;
  const needsProfile = !!user && !loading && !profile;
  useEffect(() => {
    needsProfileRef.current = needsProfile;
  }, [needsProfile]);
  const value = useMemo<Ctx>(
    () => ({ user, profile: shownProfile, loading, signUp, signIn, signInGoogle, signInApple, nameHint, needsProfile, completeProfile, signOut, resetPassword, deleteAccount, requireAuth, authPrompt, closeAuth, guest, enterGuest }),
    [user, shownProfile, loading, signUp, signIn, signInGoogle, signInApple, nameHint, needsProfile, completeProfile, signOut, resetPassword, deleteAccount, requireAuth, authPrompt, closeAuth, guest, enterGuest],
  );
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession hors de SessionProvider');
  return c;
}
