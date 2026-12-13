import { useEffect, useState } from 'react';
import { Timestamp, collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from './firebase';

// Les décisions de la modération sur un compte (sanctions/{uid}/history) : écrites par le serveur,
// lues par la personne (Paramètres → Statut de mon compte) et par l'administration.

export type SanctionKind = 'warn' | 'live' | 'ban' | 'content' | 'lift';
export type Sanction = {
  id: string;
  kind: SanctionKind;
  reason: string;
  /** fin de la suspension (0 : pas de durée) */ until: number;
  /** posée par le filtre automatique */ auto: boolean;
  at: number;
  appeal: { text: string; status: 'open' | 'accepted' | 'refused'; answer: string } | null;
};
export const SANCTION: Record<SanctionKind, { emoji: string; label: string }> = {
  warn: { emoji: '⚠️', label: 'Avertissement' },
  live: { emoji: '🚫', label: 'Live arrêté ou suspendu' },
  ban: { emoji: '⛔', label: 'Compte suspendu' },
  content: { emoji: '🗑', label: 'Contenu retiré' },
  lift: { emoji: '✅', label: 'Sanction levée' },
};
/** Où contester quand on ne peut plus se connecter */
export const APPEAL_SITE = 'https://zembo-claude.web.app/support#contester';

const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0);

/** L'historique d'un compte, le plus récent d'abord (null : pas encore lu) */
export function useSanctions(uid: string | null): Sanction[] | null {
  const [list, setList] = useState<Sanction[] | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, 'sanctions', uid, 'history'), orderBy('at', 'desc'), limit(50)),
      (s) =>
        setList(
          s.docs.map((d) => {
            const x = d.data();
            const a = x.appeal as { text?: string; status?: string; answer?: string } | null | undefined;
            return {
              id: d.id,
              kind: (x.kind in SANCTION ? x.kind : 'warn') as SanctionKind,
              reason: String(x.reason ?? ''),
              until: ms(x.until),
              auto: x.auto === true,
              at: ms(x.at),
              appeal: a ? { text: String(a.text ?? ''), status: a.status === 'accepted' || a.status === 'refused' ? a.status : 'open', answer: String(a.answer ?? '') } : null,
            };
          }),
        ),
      () => setList([]),
    );
  }, [uid]);
  return list;
}

/** Jusqu'à quand mes lives sont suspendus (0 : je peux en lancer) */
export function useLiveBlock(uid: string | null) {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, 'sanctions', uid),
      (s) => {
        const t = ms(s.data()?.liveBlockedUntil);
        setUntil(t > Date.now() ? t : 0);
      },
      () => {},
    );
  }, [uid]);
  return until;
}

export async function appeal(id: string, text: string) {
  await httpsCallable<{ id: string; text: string }, { ok: boolean }>(getFunctions(app, 'europe-west1'), 'appealSanction')({ id, text });
}

/** « 13 décembre à 21:05 » */
export const dateHour = (t: number) => (t ? new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');
