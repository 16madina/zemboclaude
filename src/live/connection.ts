import { finalReason, mediaIsBack, refused, retryDelay } from './reconnect';

// Rester dans la salle vidéo : entrer, et revenir tout seul après une coupure.
// Ne connaît ni le téléphone ni LiveKit : on lui donne de quoi créer une salle et demander un accès (voir media.tsx),
// ce qui permet de tester chaque cas de coupure.

export type LinkStatus = 'connecting' | 'on' | 'error';
export type LinkState = {
  status: LinkStatus;
  /** on était dans la salle et on essaie de revenir */
  lost: boolean;
  error: string | null;
  /** pourquoi on ne peut pas (ou plus) entrer, en clair ; null si c'est une simple panne */
  why: string | null;
};
/** Ce qu'on demande à une salle vidéo */
export type RoomLike = {
  on: (event: 'reconnecting' | 'reconnected' | 'disconnected', cb: (reason?: number) => void) => unknown;
  removeAllListeners: () => unknown;
  disconnect: () => unknown;
};
export type LinkDeps<R extends RoomLike, T> = {
  /** une salle neuve, avec ses écoutes */
  create: () => R;
  /** juste avant la première entrée (son du téléphone) */
  prepare?: () => Promise<void>;
  /** accès donné par le serveur */
  token: () => Promise<T>;
  connect: (room: R, access: T) => Promise<void>;
  /** la salle en cours (null : plus aucune) */
  onRoom: (room: R | null) => void;
  onState: (s: LinkState) => void;
  report?: (e: unknown) => void;
};

export const STEADY_MS = 30_000;

export function keepConnected<R extends RoomLike, T>(d: LinkDeps<R, T>) {
  let alive = true;
  let room: R | null = null;
  let ready = false;
  let wasOn = false; // déjà entré : une coupure se dit « reconnexion », pas « impossible »
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let calm: ReturnType<typeof setTimeout> | undefined;

  const say = (status: LinkStatus, more: Partial<LinkState> = {}) => d.onState({ status, lost: false, error: null, why: null, ...more });
  /** Raccroche et oublie cette salle : elle ne nous parle plus */
  const hangUp = () => {
    const old = room;
    room = null;
    if (!old) return;
    old.removeAllListeners();
    void old.disconnect();
    d.onRoom(null);
  };
  const stopFor = (why: string | null, error: string) => {
    hangUp();
    say('error', { why, error });
  };
  const again = (error: string) => {
    hangUp();
    clearTimeout(timer);
    clearTimeout(calm);
    const wait = retryDelay(tries++);
    if (wait === null) return stopFor(null, error);
    // première entrée ratée : on le dit tout de suite et on continue d'essayer en silence
    say(wasOn ? 'connecting' : 'error', { lost: wasOn, error });
    timer = setTimeout(join, wait);
  };
  const join = async () => {
    timer = undefined;
    const cur = d.create();
    room = cur;
    d.onRoom(cur);
    const mine = () => alive && room === cur;
    // petite coupure : LiveKit revient tout seul, l'image reste figée un instant
    cur.on('reconnecting', () => mine() && say('on', { lost: true }));
    cur.on('reconnected', () => {
      if (!mine()) return;
      say('on');
      mediaIsBack();
    });
    // vraie coupure : on redemande un accès et on entre de nouveau (pendant la première entrée, `connect` échoue lui-même)
    let entered = false;
    cur.on('disconnected', (reason) => {
      if (!mine() || !entered) return;
      const final = finalReason(reason);
      if (!final) return again('Connexion perdue');
      stopFor(final === 'ailleurs' ? 'Ton compte est entré dans ce live depuis un autre appareil' : 'Tu n’es plus dans ce live', final);
    });
    try {
      if (!ready) {
        ready = true;
        await d.prepare?.();
      }
      const access = await d.token();
      if (!mine()) return;
      await d.connect(cur, access);
      // on est sorti du live pendant la connexion : on raccroche tout de suite (sinon le son continue)
      if (!mine()) return void cur.disconnect();
      entered = true;
      const back = wasOn;
      wasOn = true;
      say('on');
      if (back) mediaIsBack();
      // connexion restée bonne 30 s : la prochaine coupure repart du premier essai
      calm = setTimeout(() => (tries = 0), STEADY_MS);
    } catch (e: unknown) {
      if (!mine()) return;
      const message = e instanceof Error ? e.message : String(e);
      if (refused(e)) return stopFor(message, message);
      if (tries === 0) d.report?.(e);
      again(message);
    }
  };

  say('connecting');
  void join();
  return {
    /** retour dans l'app pendant une attente : on n'attend pas la fin du délai */
    hurry: () => {
      if (!alive || timer === undefined) return;
      clearTimeout(timer);
      tries = Math.min(tries, 2);
      void join();
    },
    stop: () => {
      alive = false;
      clearTimeout(timer);
      clearTimeout(calm);
      hangUp();
    },
    /** le son du téléphone a été réservé : il faudra le rendre */
    get prepared() {
      return ready;
    },
  };
}
