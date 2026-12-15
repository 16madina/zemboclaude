import { isFake } from '../live/essai/people';
import { useEffect, useMemo, useState } from 'react';
import { useHidden } from '../lib/safety';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { prepare } from '../lib/moderation';
import type { Post } from '../data/feed';
import { toPost } from './posts';

// Réactions des membres sur les publications :
// - j'aime : posts/{id}/likes/{uid} + users/{uid}/likes/{id}
// - enregistrer : users/{uid}/saved/{id}
// - republier : posts/{id}/reposts/{uid} + users/{uid}/reposts/{id} (le serveur tient aussi reposts/{uid}_{id}, lu par le fil « Suivis »)
// - pas intéressé(e) : users/{uid}/notInterested/{id} (retirée de mes fils)
// - commentaires : posts/{id}/comments/{cid}
// - abonnements : users/{cible}/followers/{moi} + users/{moi}/following/{cible}
// Les compteurs sont tenus par le serveur (functions/index.js).

/** Vrai si le document existe, en temps réel (null tant qu'on ne sait pas) */
function useExists(path: string | null) {
  const [state, setState] = useState<{ path: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(db, path),
      (s) => setState({ path, on: s.exists() }),
      () => setState({ path, on: false }),
    );
  }, [path]);
  return path && state?.path === path ? state.on : false;
}

// ── J'aime ──

export function useLiked(me: string | null | undefined, post: Post) {
  return useExists(me && post.uid ? `posts/${post.id}/likes/${me}` : null);
}

export async function setLike(me: string, postId: string, on: boolean) {
  const b = writeBatch(db);
  const a = doc(db, 'posts', postId, 'likes', me);
  const mine = doc(db, 'users', me, 'likes', postId);
  if (on) {
    b.set(a, { createdAt: serverTimestamp() });
    b.set(mine, { createdAt: serverTimestamp() });
  } else {
    b.delete(a);
    b.delete(mine);
  }
  await b.commit();
}

// ── Enregistrer ──

export function useSaved(me: string | null | undefined, post: Post) {
  return useExists(me && post.uid ? `users/${me}/saved/${post.id}` : null);
}

export async function setSaved(me: string, postId: string, on: boolean) {
  const ref = doc(db, 'users', me, 'saved', postId);
  if (on) {
    const b = writeBatch(db);
    b.set(ref, { createdAt: serverTimestamp() });
    await b.commit();
  } else await deleteDoc(ref);
}

// ── Republier ──

export function useReposted(me: string | null | undefined, post: Post) {
  return useExists(me && post.uid ? `posts/${post.id}/reposts/${me}` : null);
}

export async function setRepost(me: string, postId: string, on: boolean) {
  const b = writeBatch(db);
  const a = doc(db, 'posts', postId, 'reposts', me);
  const mine = doc(db, 'users', me, 'reposts', postId);
  if (on) {
    b.set(a, { createdAt: serverTimestamp() });
    b.set(mine, { createdAt: serverTimestamp() });
  } else {
    b.delete(a);
    b.delete(mine);
  }
  await b.commit();
}

// ── Pas intéressé(e) ──

export function setNotInterested(me: string, postId: string) {
  return setDoc(doc(db, 'users', me, 'notInterested', postId), { createdAt: serverTimestamp() });
}

/** Les publications que j'ai écartées (« Pas intéressé(e) ») */
export const useNotInterestedIds = (me: string | null | undefined) => useIdList(me, 'notInterested');

// ── Abonnements ──

export function useFollows(me: string | null | undefined, target: string | null | undefined) {
  return useExists(me && target && me !== target ? `users/${me}/following/${target}` : null);
}

export async function setFollow(me: string, target: string, on: boolean) {
  if (me === target || isFake(target)) return;
  const b = writeBatch(db);
  const theirs = doc(db, 'users', target, 'followers', me);
  const mine = doc(db, 'users', me, 'following', target);
  if (on) {
    b.set(theirs, { createdAt: serverTimestamp() });
    b.set(mine, { createdAt: serverTimestamp() });
  } else {
    b.delete(theirs);
    b.delete(mine);
  }
  await b.commit();
}

/** Les ids d'une sous-collection de users/{uid} (following, likes, saved, reposts, notInterested), plus récents d'abord */
function useIdList(uid: string | null | undefined, sub: 'following' | 'likes' | 'saved' | 'reposts' | 'notInterested') {
  const [state, setState] = useState<{ uid: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, 'users', uid, sub), orderBy('createdAt', 'desc'), limit(300)),
      (s) => setState({ uid, ids: s.docs.map((d) => d.id) }),
      () => setState({ uid, ids: [] }),
    );
  }, [uid, sub]);
  return useMemo(() => (uid && state?.uid === uid ? state.ids : []), [uid, state]);
}

export const useFollowingIds = (me: string | null | undefined) => useIdList(me, 'following');

/** Statistiques publiques d'un membre (tenues par le serveur) */
export type Stats = { followers: number; following: number; likes: number };
export function useStats(uid: string | null | undefined): Stats {
  const [state, setState] = useState<{ uid: string; s: Stats } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, 'profiles', uid),
      (snap) => {
        const d = snap.data() ?? {};
        setState({ uid, s: { followers: Math.max(0, d.followers ?? 0), following: Math.max(0, d.following ?? 0), likes: Math.max(0, d.likes ?? 0) } });
      },
      () => {},
    );
  }, [uid]);
  return uid && state?.uid === uid ? state.s : { followers: 0, following: 0, likes: 0 };
}

const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Publications dont l'id ou l'auteur est dans la liste (paquets de 30, limite de Firestore) */
function usePostsWhere(field: 'id' | 'uid', values: string[], keepOrder: boolean) {
  const key = values.join(',');
  const [state, setState] = useState<{ key: string; posts: Post[] } | null>(null);
  useEffect(() => {
    if (!values.length) return;
    const parts = chunks(values, 30);
    const found: Record<number, Post[]> = {};
    const push = () => {
      const all = Object.values(found).flat();
      if (keepOrder) {
        const at = new Map(values.map((v, i) => [v, i]));
        all.sort((a, b) => (at.get(field === 'id' ? a.id : a.uid ?? '') ?? 0) - (at.get(field === 'id' ? b.id : b.uid ?? '') ?? 0));
      } else all.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      setState({ key, posts: all });
    };
    const offs = parts.map((part, i) =>
      onSnapshot(
        query(collection(db, 'posts'), where(field === 'id' ? documentId() : 'uid', 'in', part), limit(field === 'id' ? 30 : 60)),
        (s) => {
          found[i] = s.docs.map((d) => toPost(d.id, d.data()));
          push();
        },
        () => {},
      ),
    );
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, field, keepOrder]);
  const hidden = useHidden();
  const posts = values.length && state?.key === key ? state.posts : null;
  return useMemo(() => (posts ? (hidden.size ? posts.filter((p) => !p.uid || !hidden.has(p.uid)) : posts) : []), [posts, hidden]);
}

/** Une republication d'un membre que je suis (reposts/{uid}_{postId}, tenu par le serveur) */
type RepostRow = { by: string; postId: string; postUid: string; at: number };

/** Les dernières republications des membres que je suis (les 90 premiers abonnements, paquets de 30) */
function useFollowedReposts(ids: string[]) {
  const some = ids.slice(0, 90);
  const key = some.join(',');
  const [state, setState] = useState<{ key: string; rows: RepostRow[] } | null>(null);
  useEffect(() => {
    if (!some.length) return;
    const found: Record<number, RepostRow[]> = {};
    const push = () => setState({ key, rows: Object.values(found).flat().sort((a, b) => b.at - a.at) });
    const offs = chunks(some, 30).map((part, i) =>
      onSnapshot(
        query(collection(db, 'reposts'), where('by', 'in', part), orderBy('createdAt', 'desc'), limit(30)),
        (s) => {
          found[i] = s.docs.map((d) => {
            const x = d.data();
            return { by: String(x.by ?? ''), postId: String(x.postId ?? ''), postUid: String(x.postUid ?? ''), at: x.createdAt?.toMillis?.() ?? Date.now() };
          });
          push();
        },
        () => {},
      ),
    );
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => (some.length && state?.key === key ? state.rows : []), [some.length, state, key]);
}

/** Fil « Suivis » : publications des membres que je suis, et celles qu'ils ont republiées (« 🔁 @x a republié »), les plus récentes d'abord */
export function useFollowingFeed(me: string | null | undefined) {
  const ids = useFollowingIds(me);
  const own = usePostsWhere('uid', ids, false);
  const hidden = useHidden();
  // republications : pas les miennes, pas celles d'un auteur que je suis déjà (sa vidéo est déjà dans le fil)
  const rows = useFollowedReposts(ids);
  const followed = useMemo(() => new Set(ids), [ids]);
  const wanted = useMemo(
    () => rows.filter((r) => r.postId && !hidden.has(r.by) && r.postUid !== me && !followed.has(r.postUid)),
    [rows, hidden, me, followed],
  );
  const repIds = useMemo(() => [...new Set(wanted.map((r) => r.postId))], [wanted]);
  const reposted = usePostsWhere('id', repIds, false);
  return useMemo(() => {
    if (!wanted.length) return own;
    const byId = new Map(reposted.map((p) => [p.id, p]));
    const seen = new Set(own.map((p) => p.id));
    const items: { p: Post; t: number }[] = own.map((p) => ({ p, t: p.createdAt ?? 0 }));
    wanted.forEach((r) => {
      const p = byId.get(r.postId);
      if (!p || seen.has(p.id)) return;
      seen.add(p.id);
      items.push({ p: { ...p, repostBy: r.by }, t: r.at });
    });
    return items.sort((a, b) => b.t - a.t).map((x) => x.p);
  }, [own, reposted, wanted]);
}

/** Onglets du profil : publications que j'ai aimées / enregistrées */
export function useMyLikedPosts(me: string | null | undefined) {
  return usePostsWhere('id', useIdList(me, 'likes'), true);
}
export function useMySavedPosts(me: string | null | undefined) {
  return usePostsWhere('id', useIdList(me, 'saved'), true);
}
/** Onglet « Republiés » d'un profil (le mien ou celui d'un autre membre) */
export function useRepostedPosts(uid: string | null | undefined) {
  return usePostsWhere('id', useIdList(uid, 'reposts'), true);
}

// ── Commentaires ──

export type RealComment = { id: string; uid: string; pseudo: string; name: string; text: string; createdAt: number };

export function useComments(post: Post | null) {
  const postId = post?.uid ? post.id : null;
  const [state, setState] = useState<{ postId: string; items: RealComment[]; ready: boolean } | null>(null);
  useEffect(() => {
    if (!postId) return;
    return onSnapshot(
      query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'desc'), limit(200)),
      (s) =>
        setState({
          postId,
          ready: true,
          items: s.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              uid: x.uid,
              pseudo: x.pseudo ?? '',
              name: x.name ?? '',
              text: x.text ?? '',
              createdAt: x.createdAt?.toMillis?.() ?? Date.now(),
            };
          }),
        }),
      () => setState({ postId, items: [], ready: true }),
    );
  }, [postId]);
  // les commentaires des comptes bloqués sont masqués
  const hidden = useHidden();
  const cur = postId && state?.postId === postId ? state : null;
  return useMemo(
    () => (cur ? { ...cur, items: hidden.size ? cur.items.filter((c) => !hidden.has(c.uid)) : cur.items } : { items: [] as RealComment[], ready: !postId }),
    [cur, hidden, postId],
  );
}

export async function addComment(postId: string, me: { uid: string; pseudo: string; name: string }, text: string) {
  // insultes masquées avant l'envoi
  const { text: t, filtered } = prepare(text.trim().slice(0, 500));
  await addDoc(collection(db, 'posts', postId, 'comments'), {
    uid: me.uid,
    pseudo: me.pseudo,
    name: me.name,
    text: t,
    ...(filtered ? { filtered } : {}),
    createdAt: serverTimestamp(),
  });
}

export function deleteComment(postId: string, cid: string) {
  return deleteDoc(doc(db, 'posts', postId, 'comments', cid));
}

/** « à l'instant », « 5 min », « 3 h », « 2 j », « 12/10 » */
export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} j`;
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}
