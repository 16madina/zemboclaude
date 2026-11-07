import { useEffect, useMemo, useState } from 'react';
import { collection, doc, documentId, getDoc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useHidden } from '../lib/safety';
import type { Post } from '../data/feed';
import { toPost } from './posts';
import type { TagCount } from './hashtags';

// Onglet Découvrir : uniquement des données réelles (publications, hashtags, membres)

/** Les dernières publications, avec `ready` pour ne pas montrer « vide » avant la réponse du serveur */
export function useDiscoverPosts(max = 40) {
  const [state, setState] = useState<{ posts: Post[]; ready: boolean }>({ posts: [], ready: false });
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(max)),
        (snap) => setState({ posts: snap.docs.map((s) => toPost(s.id, s.data())), ready: true }),
        () => setState((s) => ({ ...s, ready: true })),
      ),
    [max],
  );
  // pas de publications des comptes bloqués
  const hidden = useHidden();
  const posts = useMemo(() => (hidden.size ? state.posts.filter((p) => !p.uid || !hidden.has(p.uid)) : state.posts), [state.posts, hidden]);
  return { posts, ready: state.ready };
}

const toTags = (docs: { id: string; data: () => { count?: number } }[]) =>
  docs.map((d) => ({ tag: d.id, count: Math.max(0, d.data().count ?? 0) })).filter((t) => t.count > 0);

/** Hashtags les plus utilisés */
export function useTrendingTags(max = 10) {
  const [tags, setTags] = useState<TagCount[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'hashtags'), orderBy('count', 'desc'), limit(max)),
        (s) => setTags(toTags(s.docs)),
        () => {},
      ),
    [max],
  );
  return tags;
}

/** Hashtags qui commencent par `prefix` (les plus utilisés d'abord) */
export function useTagSearch(prefix: string) {
  const p = prefix.toLowerCase();
  const [state, setState] = useState<{ p: string; tags: TagCount[] } | null>(null);
  useEffect(() => {
    if (!p) return;
    return onSnapshot(
      query(collection(db, 'hashtags'), orderBy(documentId()), where(documentId(), '>=', p), where(documentId(), '<=', `${p}\uf8ff`), limit(30)),
      (s) =>
        setState({
          p,
          tags: toTags(s.docs)
            .sort((a, b) => b.count - a.count)
            .slice(0, 8),
        }),
      () => setState({ p, tags: [] }),
    );
  }, [p]);
  return p && state?.p === p ? state.tags : [];
}

export type FoundMember = { uid: string; pseudo: string };

/** Le membre qui porte exactement ce pseudo (usernames/{pseudo}), cherché après une courte pause de frappe */
export function useMemberByPseudo(pseudo: string) {
  const [state, setState] = useState<{ pseudo: string; member: FoundMember | null } | null>(null);
  useEffect(() => {
    if (pseudo.length < 3) return;
    let off = false;
    const t = setTimeout(() => {
      getDoc(doc(db, 'usernames', pseudo))
        .then((s) => {
          const uid = s.exists() ? String(s.data().uid ?? '') : '';
          if (!off) setState({ pseudo, member: uid ? { uid, pseudo } : null });
        })
        .catch(() => !off && setState({ pseudo, member: null }));
    }, 300);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [pseudo]);
  // les comptes bloqués (dans un sens ou dans l'autre) n'apparaissent pas
  const hidden = useHidden();
  const member = pseudo.length >= 3 && state?.pseudo === pseudo ? state.member : null;
  return member && !hidden.has(member.uid) ? member : null;
}
