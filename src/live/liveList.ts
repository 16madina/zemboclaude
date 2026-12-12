// Une seule écoute de la liste des lives pour toute l'app, quel que soit le nombre d'écrans qui l'affichent.
// On écoute la liste du serveur ; si elle n'existe pas (serveur pas encore à jour), on passe à l'ancien chemin.

type Stop = () => void;
export type ListSource<T> = {
  feed: (next: (l: T[]) => void, fail: () => void) => Stop;
  direct: (next: (l: T[]) => void) => Stop;
};

type Shared = { last: unknown[] | null; subs: Set<(l: never[]) => void>; stop: Stop };
let shared: Shared | null = null;

export function watchLiveList<T>(source: ListSource<T>, cb: (l: T[]) => void): Stop {
  if (!shared) {
    const me: Shared = { last: null, subs: new Set(), stop: () => {} };
    shared = me;
    const emit = (l: T[]) => {
      me.last = l;
      me.subs.forEach((f) => (f as unknown as (l: T[]) => void)(l));
    };
    let direct = false;
    let stopFeed: Stop = () => {};
    const fail = () => {
      if (direct || shared !== me) return;
      direct = true;
      stopFeed();
      const stop = source.direct(emit);
      me.stop = stop;
    };
    me.subs.add(cb as never);
    stopFeed = source.feed(emit, fail);
    if (!direct) me.stop = stopFeed;
    else stopFeed();
  } else {
    shared.subs.add(cb as never);
    if (shared.last) cb(shared.last as T[]);
  }
  const mine = shared;
  return () => {
    mine.subs.delete(cb as never);
    if (mine.subs.size) return;
    mine.stop();
    if (shared === mine) shared = null;
  };
}
