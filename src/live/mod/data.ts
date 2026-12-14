import { useEffect, useMemo, useState } from 'react';
import { Timestamp, collection, doc, limit, onSnapshot, orderBy, query } from '../db';
import { auth, db } from '../../lib/firebase';
import { PERMS, type LogEntry, type Mod, type Perm } from './api';

// Ce que l'app écoute pour la modération (voir functions/livemod.js pour la place de chaque chose).

const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
const hostOf = (room: string) => room.slice(room.indexOf('-') + 1);

export type Pin = { id: string; uid: string; pseudo: string; text: string };
export type Control = { mods: ReadonlySet<string>; slow: number; pin: Pin | null; /** demandes pour monter en attente, dans l'ordre (uid) */ asks: string[] };
const NONE: Control = { mods: new Set(), slow: 0, pin: null, asks: [] };

// le mode lent, pour l'envoi d'un commentaire depuis n'importe quel format (voir onair.ts)
const slowIn = new Map<string, number>();
/** Secondes entre deux de mes messages dans ce live (0 : pas de mode lent pour moi) */
export const mySlow = (room: string) => slowIn.get(room) ?? 0;

/** Ce que tout le live suit : modérateurs, mode lent, commentaire épinglé */
export function useControl(room: string | null): Control {
  const [state, setState] = useState<{ room: string; c: Control } | null>(null);
  useEffect(() => {
    if (!room || !auth.currentUser) return;
    const stop = onSnapshot(
      doc(db, 'lives', room, 'control', 'state'),
      (s) => {
        const d = s.data() ?? {};
        const mods = new Set<string>(Array.isArray(d.mods) ? (d.mods as string[]) : []);
        const me = auth.currentUser?.uid ?? '';
        const slow = Number(d.slow) || 0;
        slowIn.set(room, me === hostOf(room) || mods.has(me) ? 0 : slow);
        setState({ room, c: { mods, slow, asks: Array.isArray(d.asks) ? (d.asks as string[]) : [], pin: d.pin ? { id: String(d.pin.id), uid: String(d.pin.uid), pseudo: String(d.pin.pseudo ?? ''), text: String(d.pin.text ?? '') } : null } });
      },
      () => {},
    );
    return () => {
      slowIn.delete(room);
      stop();
    };
  }, [room]);
  return state && state.room === room ? state.c : NONE;
}

const toMod = (uid: string, d: Record<string, unknown>): Mod => {
  const t = d.today as { day?: string; n?: number } | null | undefined;
  return {
    uid,
    pseudo: String(d.pseudo ?? ''),
    perms: PERMS.map((p) => p.id).filter((p) => Array.isArray(d.perms) && (d.perms as string[]).includes(p)),
    scope: d.scope === 'all' ? 'all' : 'live',
    room: String(d.room ?? ''),
    actions: Number(d.actions) || 0,
    today: t?.day === today() ? Number(t?.n) || 0 : 0,
  };
};

/** Mes droits dans ce live : tout si c'est le mien, mes permissions si j'y suis modérateur */
export function useMyPerms(room: string | null, isHost: boolean, isMod: boolean): ReadonlySet<Perm> {
  const [mine, setMine] = useState<Perm[]>([]);
  const on = !!room && !isHost && isMod;
  useEffect(() => {
    const me = auth.currentUser?.uid;
    if (!on || !room || !me) return;
    return onSnapshot(
      doc(db, 'liveMods', hostOf(room), 'mods', me),
      (s) => setMine(s.exists() ? toMod(me, s.data()).perms : []),
      () => setMine([]),
    );
  }, [on, room]);
  return useMemo(() => new Set(isHost ? PERMS.map((p) => p.id) : on ? mine : []), [isHost, on, mine]);
}

/** Mes modérateurs (créateur), les plus actifs d'abord ; null : pas encore lus */
export function useMods(on = true): Mod[] | null {
  const me = auth.currentUser?.uid;
  const [list, setList] = useState<Mod[] | null>(null);
  useEffect(() => {
    if (!on || !me) return;
    return onSnapshot(
      collection(db, 'liveMods', me, 'mods'),
      (s) => setList(s.docs.map((d) => toMod(d.id, d.data())).sort((a, b) => b.actions - a.actions || a.pseudo.localeCompare(b.pseudo))),
      () => setList([]),
    );
  }, [on, me]);
  return list;
}

/** Les dernières actions dans mes lives */
export function useModLog(on = true): LogEntry[] | null {
  const me = auth.currentUser?.uid;
  const [list, setList] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    if (!on || !me) return;
    return onSnapshot(
      query(collection(db, 'liveMods', me, 'log'), orderBy('at', 'desc'), limit(200)),
      (s) =>
        setList(
          s.docs.map((d) => {
            const x = d.data();
            const t = (k: string) => String(x[k] ?? '');
            return { id: d.id, action: t('action'), by: t('by'), byName: t('byName'), uid: t('uid'), pseudo: t('pseudo'), reason: t('reason'), minutes: typeof x.minutes === 'number' ? x.minutes : null, at: ms(x.at) || Date.now() };
          }),
        ),
      () => setList([]),
    );
  }, [on, me]);
  return list;
}

export type Held = { uid: string; pseudo: string; reason: string; byName: string; at: number; until: number; whole: boolean };
/** Les personnes en sourdine, ou exclues, dans ce live */
export function useHeld(room: string | null, what: 'silenced' | 'bans', on: boolean): Held[] {
  const [list, setList] = useState<Held[]>([]);
  useEffect(() => {
    if (!room || !on) return;
    return onSnapshot(
      collection(db, 'lives', room, what),
      (s) =>
        setList(
          s.docs
            .map((d) => {
              const x = d.data();
              return { uid: d.id, pseudo: String(x.pseudo ?? ''), reason: String(x.reason ?? ''), byName: String(x.byName ?? ''), at: ms(x.createdAt) || Date.now(), until: ms(x.until), whole: x.whole === true };
            })
            .sort((a, b) => b.at - a.at),
        ),
      () => setList([]),
    );
  }, [room, what, on]);
  return on ? list : [];
}

/** Les demandes pour monter, pour un modérateur qui peut y répondre */
export function useAsks(room: string | null, on: boolean) {
  const [list, setList] = useState<{ uid: string; pseudo: string }[]>([]);
  useEffect(() => {
    if (!room || !on) return;
    return onSnapshot(
      query(collection(db, 'lives', room, 'requests'), orderBy('createdAt', 'asc'), limit(50)),
      (s) => setList(s.docs.map((d) => ({ uid: d.id, pseudo: String(d.data().pseudo ?? '') }))),
      () => setList([]),
    );
  }, [room, on]);
  return on ? list : [];
}

/** Les filtres gardés du créateur */
export function useFilters(room: string | null, on: boolean) {
  const [f, setF] = useState<{ words: string[]; spam: boolean }>({ words: [], spam: true });
  useEffect(() => {
    if (!room || !on) return;
    return onSnapshot(
      doc(db, 'liveMods', hostOf(room)),
      (s) => setF({ words: ((s.data()?.words as string[]) ?? []).slice().sort((a, b) => a.localeCompare(b)), spam: s.data()?.spam !== false }),
      () => {},
    );
  }, [room, on]);
  return f;
}

/** Cette personne regarde-t-elle ce live en ce moment (null : on ne sait pas encore) */
export function usePresent(room: string | null, uid: string): boolean | null {
  const [here, setHere] = useState<boolean | null>(null);
  useEffect(() => {
    if (!room || !uid) return;
    return onSnapshot(
      doc(db, 'onAir', room, 'viewers', uid),
      (s) => setHere(s.exists()),
      () => setHere(null),
    );
  }, [room, uid]);
  return here;
}
