import { useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth, db } from '../lib/firebase';
import { currentAsk, readDuoAsk, type DuoAsk } from './duoRules';

// Live à deux (sans battle), côté téléphone de l'hôte : inviter un créateur en direct, répondre, arrêter.
// Tout est décidé par le serveur (fonction liveDuo) ; ici on lit les invitations et on envoie les gestes.

type Action = 'invite' | 'cancel' | 'accept' | 'decline' | 'stop' | 'hush' | 'sync';
const callDuo = httpsCallable<{ action: Action; to?: string; on?: boolean }, { ok: boolean; joined?: boolean }>(getFunctions(app, 'europe-west1'), 'liveDuo');
export const duoAct = async (action: Action, more: { to?: string; on?: boolean } = {}) => (await callDuo({ action, ...more })).data;
/** Le message du serveur, s'il est fait pour être lu */
export const duoError = (e: unknown) => {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  return message && code && !['functions/internal', 'functions/not-found', 'functions/deadline-exceeded'].includes(code) ? message : 'Action impossible pour le moment';
};

const toMs = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0);

/** Les invitations reçues et envoyées, pendant mon live */
export function useDuoAsks(active: boolean) {
  const me = auth.currentUser?.uid ?? '';
  const [got, setGot] = useState<DuoAsk[]>([]);
  const [sent, setSent] = useState<DuoAsk[]>([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !me) return;
    const listen = (field: 'from' | 'to', set: (l: DuoAsk[]) => void) =>
      onSnapshot(
        query(collection(db, 'duoAsks'), where(field, '==', me)),
        (s) => {
          setNow(Date.now());
          set(s.docs.flatMap((d) => readDuoAsk(d.data(), toMs) ?? []));
        },
        () => set([]),
      );
    const offs = [listen('to', setGot), listen('from', setSent)];
    return () => {
      offs.forEach((f) => f());
      setGot([]);
      setSent([]);
    };
  }, [active, me]);
  // le temps qui passe : une invitation disparaît au bout d'une minute
  const ticking = got.length + sent.length > 0;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const ask = currentAsk(got, now);
  return {
    ask,
    left: ask ? Math.max(0, Math.ceil((ask.expireAt - now) / 1000)) : 0,
    waiting: sent.filter((a) => a.state === 'wait' && a.expireAt > now).map((a) => a.to),
    refused: sent.filter((a) => a.state === 'no' && a.expireAt > now).map((a) => a.to),
  };
}

/** L'autre créateur a disparu de ma salle vidéo (coupure, appel) : on demande au serveur de refaire la liaison */
export function useDuoRepair(partner: string | null, here: boolean | null) {
  const missing = !!partner && here === false;
  const busy = useRef(false);
  useEffect(() => {
    if (!missing) return;
    const fix = () => {
      if (busy.current) return;
      busy.current = true;
      duoAct('sync')
        .catch(() => {})
        .finally(() => {
          busy.current = false;
        });
    };
    const first = setTimeout(fix, 6000);
    const again = setInterval(fix, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [missing, partner]);
}
