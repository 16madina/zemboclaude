import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { deleteObject, getStorage, ref } from 'firebase/storage';
import { app, db } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useHidden } from '../lib/safety';
import { filterText, prepare } from '../lib/moderation';
import { upload } from '../post/posts';
import {
  DEFAULT_FILTERS,
  EMPTY_PROFILE,
  isOnlinePhoto,
  matchOf,
  matchesFilters,
  pairId,
  personOf,
  type Filters,
  type WorldMatch,
  type WorldPerson,
  type WorldProfile,
} from './data';

// État partagé de Zembo Meet, branché sur Firestore :
// - worldProfiles/{uid}       : les profils (photos dans le stockage world/{uid}/…)
// - worldHellos/{de}_{à}      : les Hellos envoyés
// - worldMatches/{paire}      : Hello mutuel → rencontre 60 s → décisions → connexion (tenu par le serveur)
// - worldMatches/{paire}/messages : la conversation, une fois connectés
// - users/{moi}/meetPassed    : les profils passés (on ne les remontre pas pendant 30 jours)

const storage = getStorage(app);
const PASS_DAYS = 30;
const ms = (t: unknown) => (t as Timestamp | undefined)?.toMillis?.() ?? 0;

export type HelloItem = { person: WorldPerson; at: number };
export type MatchItem = { match: WorldMatch; person: WorldPerson };
export type MeetMsg = { id: string; me: boolean; text: string; at: number };

type Ctx = {
  me: string | null;
  profile: WorldProfile;
  /** le profil enregistré a fini de charger */
  loaded: boolean;
  /** le profil est enregistré mais ses photos sont restées sur le téléphone (ancienne version) */
  needsPhotos: boolean;
  setProfile: (p: WorldProfile | ((p: WorldProfile) => WorldProfile)) => void;
  /** enregistre le profil (photos envoyées en ligne, pseudo World unique) */
  saveProfile: (p: WorldProfile) => Promise<void>;
  setPaused: (paused: boolean) => Promise<void>;
  resetProfile: () => Promise<void>;
  /** signal « je suis là » pendant que Zembo Meet est ouvert */
  touch: () => void;
  // découverte
  people: WorldPerson[];
  peopleLoading: boolean;
  refreshPeople: () => void;
  filters: Filters;
  setFilters: (f: Filters) => void;
  passedCount: number;
  clearPassed: () => Promise<void>;
  pass: (uid: string) => void;
  /** profils déjà chargés (Hellos, connexions…) */
  persons: Record<string, WorldPerson | null>;
  // Hellos et connexions
  pending: HelloItem[];
  sent: HelloItem[];
  receivedCount: number;
  mutual: MatchItem[];
  connections: MatchItem[];
  matchWith: (uid: string) => WorldMatch | undefined;
  sendHello: (uid: string) => Promise<void>;
  cancelHello: (uid: string) => Promise<void>;
  ignoreHello: (uid: string) => Promise<void>;
  setReady: (matchId: string, on: boolean) => Promise<void>;
  decide: (matchId: string, d: 'connect' | 'pass') => Promise<void>;
  sendMessage: (matchId: string, text: string) => Promise<boolean>;
  markRead: (matchId: string) => void;
  /** Hello mutuel tout juste arrivé (identifiant de l'autre personne) */
  celebrate: string | null;
  clearCelebrate: () => void;
  toast: string | null;
  showToast: (t: string) => void;
};

const WorldCtx = createContext<Ctx | null>(null);

export const tap = () => void Haptics.selectionAsync().catch(() => {});

const contentTypeOf = (uri: string) => (/\.png$/i.test(uri) ? 'image/png' : /\.heic$/i.test(uri) ? 'image/heic' : 'image/jpeg');

/** Chemin d'une photo dans le stockage, à partir de son lien */
const storagePathOf = (url: string) => {
  const m = url.match(/\/o\/([^?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};

export function WorldProvider({ children }: { children: React.ReactNode }) {
  const { user, profile: account } = useSession();
  const me = user?.uid ?? null;
  const hidden = useHidden();
  const [profile, setProfile] = useState<WorldProfile>(EMPTY_PROFILE);
  const [stored, setStored] = useState<{ photos: string[]; completed: boolean }>({ photos: [], completed: false });
  const [loaded, setLoaded] = useState(false);

  // ── mon profil World ──
  useEffect(() => {
    let active = true;
    setLoaded(false);
    if (!me) {
      setProfile(EMPTY_PROFILE);
      setStored({ photos: [], completed: false });
      setLoaded(true);
      return;
    }
    getDoc(doc(db, 'worldProfiles', me))
      .then((snap) => {
        if (!active) return;
        const p = snap.exists() ? { ...EMPTY_PROFILE, ...(snap.data() as Partial<WorldProfile>) } : EMPTY_PROFILE;
        setProfile(p);
        setStored({ photos: p.photos, completed: p.completed });
      })
      .catch(() => active && setProfile(EMPTY_PROFILE))
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, [me]);

  const needsPhotos = stored.completed && (stored.photos.length < 2 || !stored.photos.every(isOnlinePhoto));

  const saveProfile = useCallback(
    async (p: WorldProfile) => {
      if (!me) throw new Error('non-connecte');
      const name = p.username.trim();
      // 1. photos : celles du téléphone partent dans le stockage
      const photos: string[] = [];
      for (const [i, uri] of p.photos.entries()) {
        if (isOnlinePhoto(uri)) photos.push(uri);
        else {
          try {
            photos.push(await upload(`world/${me}/${Date.now()}-${i}.jpg`, uri, contentTypeOf(uri)));
          } catch (e) {
            console.warn('[world] envoi photo', e);
            throw new Error('photo-envoi');
          }
        }
      }
      const clean: WorldProfile = {
        ...p,
        username: name,
        photos,
        bio: filterText(p.bio).slice(0, 120),
        answerSunday: filterText(p.answerSunday).slice(0, 90),
        answerRedFlag: filterText(p.answerRedFlag).slice(0, 90),
        answerEscape: filterText(p.answerEscape).slice(0, 90),
        city: filterText(p.city).slice(0, 40),
      };
      // 2. profil + réservation du pseudo, ensemble
      await runTransaction(db, async (tx) => {
        const profRef = doc(db, 'worldProfiles', me);
        const old = await tx.get(profRef);
        const oldName = old.exists() ? (old.data().username as string | undefined) : undefined;
        const nameRef = doc(db, 'worldUsernames', name);
        const owner = await tx.get(nameRef);
        if (owner.exists() && owner.data().uid !== me) throw new Error('pseudo-world-pris');
        if (!owner.exists()) tx.set(nameRef, { uid: me });
        if (oldName && oldName !== name) tx.delete(doc(db, 'worldUsernames', oldName));
        tx.set(profRef, {
          ...clean,
          visible: clean.completed && !clean.paused,
          activeAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      // 3. les anciennes photos retirées sont effacées du stockage
      for (const old of stored.photos) {
        if (isOnlinePhoto(old) && !photos.includes(old)) {
          const path = storagePathOf(old);
          if (path) deleteObject(ref(storage, path)).catch(() => {});
        }
      }
      setProfile(clean);
      setStored({ photos, completed: clean.completed });
    },
    [me, stored.photos],
  );

  const setPaused = useCallback(
    async (paused: boolean) => {
      if (!me) return;
      await updateDoc(doc(db, 'worldProfiles', me), { paused, visible: profile.completed && !paused, activeAt: serverTimestamp() });
      setProfile((p) => ({ ...p, paused }));
    },
    [me, profile.completed],
  );

  // quitter Zembo Meet : le serveur efface ensuite Hellos, connexions, messages et photos
  const resetProfile = useCallback(async () => {
    const name = profile.username;
    setProfile(EMPTY_PROFILE);
    setStored({ photos: [], completed: false });
    if (!me) return;
    await Promise.allSettled([deleteDoc(doc(db, 'worldProfiles', me)), name ? deleteDoc(doc(db, 'worldUsernames', name)) : Promise.resolve()]);
  }, [me, profile.username]);

  const lastTouch = useRef(0);
  const touch = useCallback(() => {
    if (!me || !stored.completed || needsPhotos || Date.now() - lastTouch.current < 60_000) return;
    lastTouch.current = Date.now();
    updateDoc(doc(db, 'worldProfiles', me), { activeAt: serverTimestamp() }).catch(() => {});
  }, [me, stored.completed, needsPhotos]);

  // ── profils chargés à la demande ──
  const [persons, setPersons] = useState<Record<string, WorldPerson | null>>({});
  const asked = useRef(new Set<string>());
  const need = useCallback((uids: string[]) => {
    for (const uid of uids) {
      if (!uid || asked.current.has(uid)) continue;
      asked.current.add(uid);
      getDoc(doc(db, 'worldProfiles', uid))
        .then((s) => setPersons((x) => ({ ...x, [uid]: s.exists() ? personOf(uid, s.data()) : null })))
        .catch(() => setPersons((x) => ({ ...x, [uid]: null })));
    }
  }, []);
  useEffect(() => {
    asked.current = new Set();
    setPersons({});
  }, [me]);

  // ── Hellos, connexions et profils passés (en direct) ──
  const [helloIn, setHelloIn] = useState<{ from: string; at: number; ignored: boolean }[]>([]);
  const [helloOut, setHelloOut] = useState<{ to: string; at: number }[]>([]);
  const [matches, setMatches] = useState<WorldMatch[]>([]);
  const [passed, setPassed] = useState<Record<string, number>>({});
  const [celebrate, setCelebrate] = useState<string | null>(null);

  useEffect(() => {
    if (!me) {
      setHelloIn([]);
      setHelloOut([]);
      setMatches([]);
      setPassed({});
      return;
    }
    const opened = Date.now();
    const subs = [
      onSnapshot(
        query(collection(db, 'worldHellos'), where('to', '==', me)),
        (s) => setHelloIn(s.docs.map((d) => ({ from: String(d.data().from), at: ms(d.data().createdAt), ignored: !!d.data().ignored }))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'worldHellos'), where('from', '==', me)),
        (s) => setHelloOut(s.docs.map((d) => ({ to: String(d.data().to), at: ms(d.data().createdAt) || Date.now() }))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'worldMatches'), where('users', 'array-contains', me)),
        (s) => {
          setMatches(s.docs.map((d) => matchOf(d.id, d.data(), me)));
          for (const c of s.docChanges()) {
            if (c.type !== 'added') continue;
            const m = matchOf(c.doc.id, c.doc.data(), me);
            if (m.state === 'mutual' && m.createdAt > opened - 60_000 && Date.now() - m.createdAt < 120_000) {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              setCelebrate(m.other);
            }
          }
        },
        () => {},
      ),
      onSnapshot(
        collection(db, 'users', me, 'meetPassed'),
        (s) => setPassed(Object.fromEntries(s.docs.map((d) => [d.id, ms(d.data().createdAt) || Date.now()]))),
        () => {},
      ),
    ];
    return () => subs.forEach((u) => u());
  }, [me]);

  useEffect(() => {
    need([...helloIn.map((h) => h.from), ...helloOut.map((h) => h.to), ...matches.map((m) => m.other)]);
  }, [helloIn, helloOut, matches, need]);

  // ── découverte ──
  const [pool, setPool] = useState<WorldPerson[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const refreshPeople = useCallback(() => {
    if (!me) return;
    setPeopleLoading(true);
    getDocs(query(collection(db, 'worldProfiles'), where('completed', '==', true), where('visible', '==', true), orderBy('activeAt', 'desc'), limit(200)))
      .then((s) => {
        const list = s.docs.map((d) => personOf(d.id, d.data())).filter((p) => p.photo && p.name);
        setPool(list);
        setPersons((x) => ({ ...x, ...Object.fromEntries(list.map((p) => [p.id, p])) }));
        list.forEach((p) => asked.current.add(p.id));
      })
      .catch((e) => console.warn('[world] découverte', e))
      .finally(() => setPeopleLoading(false));
  }, [me]);

  const matched = useMemo(() => new Set(matches.map((m) => m.other)), [matches]);
  const helloed = useMemo(() => new Set(helloOut.map((h) => h.to)), [helloOut]);
  const recentPass = useMemo(() => {
    const limitAt = Date.now() - PASS_DAYS * 86400000;
    return new Set(
      Object.entries(passed)
        .filter(([, at]) => at > limitAt)
        .map(([u]) => u),
    );
  }, [passed]);
  const myCountry = profile.country;
  const people = useMemo(
    () =>
      pool.filter(
        (p) => p.id !== me && !hidden.has(p.id) && !matched.has(p.id) && !helloed.has(p.id) && !recentPass.has(p.id) && matchesFilters(p, filters, myCountry),
      ),
    [pool, me, hidden, matched, helloed, recentPass, filters, myCountry],
  );

  const pass = useCallback(
    (uid: string) => {
      if (!me) return;
      setPassed((x) => ({ ...x, [uid]: Date.now() }));
      setDoc(doc(db, 'users', me, 'meetPassed', uid), { createdAt: serverTimestamp() }).catch(() => {});
    },
    [me],
  );
  const clearPassed = useCallback(async () => {
    if (!me) return;
    const ids = Object.keys(passed);
    setPassed({});
    for (let i = 0; i < ids.length; i += 400) {
      const b = writeBatch(db);
      ids.slice(i, i + 400).forEach((u) => b.delete(doc(db, 'users', me, 'meetPassed', u)));
      await b.commit().catch(() => {});
    }
  }, [me, passed]);

  // ── listes affichées ──
  const visibleUid = useCallback((uid: string) => !hidden.has(uid) && persons[uid] !== null, [hidden, persons]);
  const pending = useMemo(
    () =>
      helloIn
        .filter((h) => !h.ignored && !matched.has(h.from) && visibleUid(h.from) && persons[h.from])
        .sort((a, b) => b.at - a.at)
        .map((h) => ({ person: persons[h.from]!, at: h.at })),
    [helloIn, matched, visibleUid, persons],
  );
  const sent = useMemo(
    () =>
      helloOut
        .filter((h) => !matched.has(h.to) && visibleUid(h.to) && persons[h.to])
        .sort((a, b) => b.at - a.at)
        .map((h) => ({ person: persons[h.to]!, at: h.at })),
    [helloOut, matched, visibleUid, persons],
  );
  const live = useMemo(() => matches.filter((m) => visibleUid(m.other) && persons[m.other]), [matches, visibleUid, persons]);
  const mutual = useMemo(
    () =>
      live
        .filter((m) => m.state === 'mutual')
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((m) => ({ match: m, person: persons[m.other]! })),
    [live, persons],
  );
  const connections = useMemo(
    () =>
      live
        .filter((m) => m.state === 'connected')
        .sort((a, b) => (b.last?.at || b.createdAt) - (a.last?.at || a.createdAt))
        .map((m) => ({ match: m, person: persons[m.other]! })),
    [live, persons],
  );
  const matchWith = useCallback((uid: string) => matches.find((m) => m.other === uid), [matches]);

  // ── actions ──
  const sendHello = useCallback(
    async (uid: string) => {
      if (!me || uid === me) return;
      await setDoc(doc(db, 'worldHellos', `${me}_${uid}`), { from: me, to: uid, createdAt: serverTimestamp() });
    },
    [me],
  );
  const cancelHello = useCallback(
    async (uid: string) => {
      if (!me) return;
      await deleteDoc(doc(db, 'worldHellos', `${me}_${uid}`));
    },
    [me],
  );
  const ignoreHello = useCallback(
    async (uid: string) => {
      if (!me) return;
      await updateDoc(doc(db, 'worldHellos', `${uid}_${me}`), { ignored: true });
    },
    [me],
  );
  const setReady = useCallback(
    async (matchId: string, on: boolean) => {
      if (!me) return;
      await updateDoc(doc(db, 'worldMatches', matchId), { [`ready.${me}`]: on ? serverTimestamp() : deleteField() });
    },
    [me],
  );
  const decide = useCallback(
    async (matchId: string, d: 'connect' | 'pass') => {
      if (!me) return;
      await updateDoc(doc(db, 'worldMatches', matchId), { [`decisions.${me}`]: d, [`ready.${me}`]: deleteField() });
    },
    [me],
  );
  const sendMessage = useCallback(
    async (matchId: string, raw: string) => {
      if (!me) return false;
      const { text, filtered } = prepare(raw.trim().slice(0, 1000));
      if (!text) return false;
      try {
        await addDoc(collection(db, 'worldMatches', matchId, 'messages'), { from: me, text, createdAt: serverTimestamp(), ...(filtered ? { filtered } : {}) });
        return true;
      } catch (e) {
        console.warn('[world] message', e);
        return false;
      }
    },
    [me],
  );
  const markRead = useCallback(
    (matchId: string) => {
      if (!me) return;
      updateDoc(doc(db, 'worldMatches', matchId), { [`seen.${me}`]: serverTimestamp() }).catch(() => {});
    },
    [me],
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((t: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  // pays par défaut : celui du compte Zembo s'il est dans la liste
  useEffect(() => {
    if (loaded && !profile.country && account?.pays) setProfile((p) => (p.country ? p : { ...p, country: account.pays ?? '' }));
  }, [loaded, profile.country, account?.pays]);

  const value = useMemo<Ctx>(
    () => ({
      me,
      profile,
      loaded,
      needsPhotos,
      setProfile,
      saveProfile,
      setPaused,
      resetProfile,
      touch,
      people,
      peopleLoading,
      refreshPeople,
      filters,
      setFilters,
      passedCount: Object.keys(passed).length,
      clearPassed,
      pass,
      persons,
      pending,
      sent,
      receivedCount: helloIn.length,
      mutual,
      connections,
      matchWith,
      sendHello,
      cancelHello,
      ignoreHello,
      setReady,
      decide,
      sendMessage,
      markRead,
      celebrate,
      clearCelebrate: () => setCelebrate(null),
      toast,
      showToast,
    }),
    [
      me,
      profile,
      loaded,
      needsPhotos,
      saveProfile,
      setPaused,
      resetProfile,
      touch,
      people,
      peopleLoading,
      refreshPeople,
      filters,
      passed,
      clearPassed,
      pass,
      persons,
      pending,
      sent,
      helloIn.length,
      mutual,
      connections,
      matchWith,
      sendHello,
      cancelHello,
      ignoreHello,
      setReady,
      decide,
      sendMessage,
      markRead,
      celebrate,
      toast,
      showToast,
    ],
  );

  return <WorldCtx.Provider value={value}>{children}</WorldCtx.Provider>;
}

export function useWorld() {
  const c = useContext(WorldCtx);
  if (!c) throw new Error('useWorld hors de WorldProvider');
  return c;
}

/** Conversation d'une connexion, en direct (les 200 derniers messages) */
export function useMeetThread(matchId: string | null) {
  const { user } = useSession();
  const me = user?.uid;
  const [msgs, setMsgs] = useState<MeetMsg[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!matchId || !me) return;
    setReady(false);
    return onSnapshot(
      query(collection(db, 'worldMatches', matchId, 'messages'), orderBy('createdAt', 'desc'), limit(200)),
      (s) => {
        setMsgs(s.docs.map((d) => ({ id: d.id, me: d.data().from === me, text: String(d.data().text ?? ''), at: ms(d.data().createdAt) || Date.now() })));
        setReady(true);
      },
      () => setReady(true),
    );
  }, [matchId, me]);
  return { msgs, ready };
}

export { pairId };
