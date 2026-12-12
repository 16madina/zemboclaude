import type { JoinPolicy, QueueEntry, Singer, SongRef } from '../types';

// La file d'attente du karaoké, tenue par le téléphone de l'hôte.
// Fonctions pures : chacune rend une nouvelle file, sans toucher à l'ancienne.

export const QUEUE_MAX = 30;

const has = (q: QueueEntry[], uid: string) => q.some((e) => e.uid === uid);
/** Modifie l'entrée d'une personne ; rend la même file si rien ne change */
const patch = (q: QueueEntry[], uid: string, f: (e: QueueEntry) => QueueEntry) => {
  let changed = false;
  const n = q.map((e) => {
    if (e.uid !== uid) return e;
    const x = f(e);
    if (x !== e) changed = true;
    return x;
  });
  return changed ? n : q;
};

/** Un spectateur a-t-il le droit de demander à chanter ? */
export function canAsk(policy: JoinPolicy, who: { isFollower: boolean; invited: boolean }): boolean {
  if (policy === 'all') return true;
  if (policy === 'followers') return who.isFollower || who.invited;
  return who.invited;
}

/** « Je veux chanter » : la demande attend la réponse de l'hôte (une seule par personne) */
export function ask(q: QueueEntry[], who: Singer, song: SongRef, at: number): QueueEntry[] {
  if (has(q, who.uid)) {
    // déjà dans la file : la personne peut seulement changer de chanson tant qu'elle n'est pas appelée
    return patch(q, who.uid, (e) => (e.status === 'requested' || e.status === 'accepted' ? { ...e, song } : e.status === 'invited' ? { ...e, song, status: 'accepted' } : e));
  }
  if (q.length >= QUEUE_MAX) return q;
  return [...q, { uid: who.uid, pseudo: who.pseudo, song, status: 'requested', at }];
}

/** L'hôte accepte une demande : la personne entre dans la file, à la suite */
export function accept(q: QueueEntry[], uid: string): QueueEntry[] {
  const e = q.find((x) => x.uid === uid);
  if (!e || e.status !== 'requested') return q;
  const rest = q.filter((x) => x.uid !== uid);
  // derrière les personnes déjà acceptées, devant les autres demandes en attente
  const i = rest.findIndex((x) => x.status === 'requested');
  const at = i < 0 ? rest.length : i;
  return [...rest.slice(0, at), { ...e, status: 'accepted' }, ...rest.slice(at)];
}

/** L'hôte refuse une demande, ou retire quelqu'un de la file ; la personne peut aussi se retirer elle-même */
export function remove(q: QueueEntry[], uid: string): QueueEntry[] {
  return q.filter((e) => e.uid !== uid);
}

/** L'hôte invite directement quelqu'un : il entre dans la file et choisit sa chanson */
export function invite(q: QueueEntry[], who: Singer, at: number, song: SongRef | null = null): QueueEntry[] {
  if (has(q, who.uid)) return patch(q, who.uid, (e) => (e.status === 'requested' ? { ...e, status: 'accepted' } : e));
  if (q.length >= QUEUE_MAX) return q;
  const entry: QueueEntry = { uid: who.uid, pseudo: who.pseudo, song, status: song ? 'accepted' : 'invited', at };
  const i = q.findIndex((x) => x.status === 'requested');
  const pos = i < 0 ? q.length : i;
  return [...q.slice(0, pos), entry, ...q.slice(pos)];
}

/** Une personne invitée a choisi sa chanson */
export function chooseSong(q: QueueEntry[], uid: string, song: SongRef): QueueEntry[] {
  return patch(q, uid, (e) => (e.status === 'invited' ? { ...e, song, status: 'accepted' } : e.status === 'requested' || e.status === 'accepted' ? { ...e, song } : e));
}

/** L'hôte réorganise : déplace une personne d'un cran vers le haut (-1) ou vers le bas (+1), parmi celles qui attendent */
export function move(q: QueueEntry[], uid: string, dir: -1 | 1): QueueEntry[] {
  const i = q.findIndex((e) => e.uid === uid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= q.length) return q;
  // on ne mélange pas la file et les demandes en attente
  if ((q[i].status === 'requested') !== (q[j].status === 'requested')) return q;
  const n = [...q];
  [n[i], n[j]] = [n[j], n[i]];
  return n;
}

/** Les personnes qui attendent leur tour, dans l'ordre (sans les demandes pas encore acceptées) */
export const waiting = (q: QueueEntry[]) => q.filter((e) => e.status !== 'requested');
/** Les demandes en attente de l'hôte */
export const pending = (q: QueueEntry[]) => q.filter((e) => e.status === 'requested');

/** La prochaine personne qui peut monter : la première de la file qui a une chanson */
export function nextUp(q: QueueEntry[]): QueueEntry | null {
  return waiting(q).find((e) => !!e.song) ?? null;
}

/** L'hôte appelle le prochain : il est prévenu et doit confirmer qu'il est prêt */
export function callNext(q: QueueEntry[], uid?: string): { queue: QueueEntry[]; called: QueueEntry | null } {
  const target = uid ? q.find((e) => e.uid === uid && e.status !== 'requested' && !!e.song) : nextUp(q);
  if (!target) return { queue: q, called: null };
  // une seule personne appelée à la fois : les autres « appelés » repassent dans la file
  const queue = q.map((e) => (e.uid === target.uid ? { ...e, status: e.status === 'ready' ? ('ready' as const) : ('next' as const) } : e.status === 'next' || e.status === 'ready' ? { ...e, status: 'accepted' as const } : e));
  return { queue, called: queue.find((e) => e.uid === target.uid) ?? null };
}

/** La personne appelée confirme qu'elle est prête (micro vérifié) */
export function confirmReady(q: QueueEntry[], uid: string): QueueEntry[] {
  return patch(q, uid, (e) => (e.status === 'next' ? { ...e, status: 'ready' } : e));
}

/** La personne monte sur scène : elle quitte la file */
export function toStage(q: QueueEntry[], uid: string): { queue: QueueEntry[]; entry: QueueEntry | null } {
  const entry = q.find((e) => e.uid === uid && e.status !== 'requested' && !!e.song) ?? null;
  return entry ? { queue: q.filter((e) => e.uid !== uid), entry } : { queue: q, entry: null };
}

/** Place dans la file (1 = prochain) ; 0 si la personne n'attend pas */
export function positionOf(q: QueueEntry[], uid: string): number {
  return waiting(q).findIndex((e) => e.uid === uid) + 1;
}

export const STATUS_LABEL: Record<QueueEntry['status'], string> = {
  requested: 'En attente de l’hôte',
  accepted: 'Dans la file',
  invited: 'Invité · choisit sa chanson',
  next: 'C’est son tour',
  ready: 'Prêt',
};
