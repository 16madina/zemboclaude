import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useHidden } from '../lib/safety';

// Messages privés entre deux membres.
// - chats/{a_b}/messages : les messages (a et b = les deux identifiants, dans l'ordre alphabétique)
// - users/{moi}/chats/{a_b} : ma liste de conversations (dernier message, non lus), tenue par le serveur
// Qui peut écrire à qui : voir firestore.rules (réglage « Qui peut m'envoyer des messages », blocages).

/** La conversation ouverte à l'écran en ce moment (pas de bandeau « nouveau message » pour elle) */
export const openChatWith: { uid: string | null } = { uid: null };

export const chatIdOf = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export type ChatRow = { id: string; with: string; last: string; lastFrom: string; at: number; unread: number };
export type ChatMsg = { id: string; from: string; text: string; at: number; pending?: boolean; share?: ShareCard };

/** Carte d'une vidéo ou d'un live envoyée dans un message (titre, miniature, pseudo de l'auteur ou de l'hôte) */
export type ShareCard = { type: 'post' | 'live'; id: string; title?: string; thumb?: string; by?: string };

/** La carte telle qu'elle est rangée (champs vides retirés, miniature en https seulement) */
function cleanCard(c: ShareCard): ShareCard {
  const out: ShareCard = { type: c.type, id: c.id.slice(0, 200) };
  const title = c.title?.trim().slice(0, 120);
  if (title) out.title = title;
  if (c.thumb?.startsWith('https://')) out.thumb = c.thumb;
  const by = c.by?.trim().slice(0, 40);
  if (by) out.by = by;
  return out;
}

/** Carte lue dans un message (absente si elle est mal formée) */
function readCard(x: unknown): ShareCard | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const c = x as Record<string, unknown>;
  if ((c.type !== 'post' && c.type !== 'live') || typeof c.id !== 'string' || !c.id) return undefined;
  return {
    type: c.type,
    id: c.id,
    title: typeof c.title === 'string' ? c.title : undefined,
    thumb: typeof c.thumb === 'string' && c.thumb.startsWith('https://') ? c.thumb : undefined,
    by: typeof c.by === 'string' ? c.by : undefined,
  };
}

const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : Date.now());

/** Mes conversations, la plus récente en haut (sans les comptes bloqués) */
export function useChatList(me: string | null) {
  const [rows, setRows] = useState<ChatRow[] | null>(null);
  const hidden = useHidden();
  useEffect(() => {
    if (!me) return setRows(null);
    return onSnapshot(
      query(collection(db, 'users', me, 'chats'), orderBy('at', 'desc'), limit(100)),
      (s) =>
        setRows(
          s.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              with: String(x.with ?? ''),
              last: String(x.last ?? ''),
              lastFrom: String(x.lastFrom ?? ''),
              at: ms(x.at),
              unread: Number(x.unread ?? 0),
            };
          }),
        ),
      () => setRows([]),
    );
  }, [me]);
  return useMemo(() => (rows ? rows.filter((r) => r.with && !hidden.has(r.with)) : null), [rows, hidden]);
}

/** Total des messages non lus (pour le badge de l'onglet Messages) */
export const unreadTotal = (rows: ChatRow[] | null) => (rows ?? []).reduce((n, r) => n + (r.unread > 0 ? r.unread : 0), 0);

/** Les messages d'une conversation, du plus ancien au plus récent */
export function useChatMessages(cid: string | null) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  useEffect(() => {
    if (!cid) return setMsgs(null);
    setMsgs(null);
    return onSnapshot(
      query(collection(db, 'chats', cid, 'messages'), orderBy('createdAt', 'desc'), limit(150)),
      (s) =>
        setMsgs(
          s.docs
            .map((d) => {
              const x = d.data();
              const share = readCard(x.share);
              return { id: d.id, from: String(x.from ?? ''), text: String(x.text ?? ''), at: ms(x.createdAt), pending: d.metadata.hasPendingWrites, ...(share ? { share } : {}) };
            })
            .reverse(),
        ),
      () => setMsgs([]),
    );
  }, [cid]);
  return msgs;
}

/** Envoie un message (avec, si besoin, la carte d'une vidéo ou d'un live) ; refusé (réglage de la personne, blocage) : l'erreur remonte */
export function sendChatMessage(cid: string, me: string, text: string, share?: ShareCard) {
  return addDoc(collection(db, 'chats', cid, 'messages'), {
    from: me,
    text: text.trim().slice(0, 1000),
    ...(share ? { share: cleanCard(share) } : {}),
    createdAt: serverTimestamp(),
  });
}

/** J'ai lu la conversation : mon compteur repasse à zéro */
export function markChatRead(me: string, cid: string) {
  return updateDoc(doc(db, 'users', me, 'chats', cid), { unread: 0 }).catch(() => {});
}
