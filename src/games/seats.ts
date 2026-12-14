// Qui prend les places d'un jeu. Les vraies personnes passent toujours avant les joueurs virtuels, qui ne font que compléter.
// Un joueur virtuel ne cède sa place qu'entre deux parties (ou en salle d'attente) : jamais pendant une manche.

/** Les vraies personnes d'abord, puis l'ordinateur ; l'ordre d'arrivée est gardé dans chaque groupe */
export const realFirst = <T>(list: readonly T[], isBot: (x: T) => boolean): T[] => [...list.filter((x) => !isBot(x)), ...list.filter(isBot)];

/**
 * Salle d'attente : chacun prend une place libre (`free` : places ouvertes à tous) ; quand tout est pris, une vraie personne
 * remplace un joueur virtuel. `may` : cette personne a le droit de s'asseoir sans attendre l'hôte ; `kept` : sa place lui est réservée.
 */
export function fillSeats<T>(stage: readonly T[], waiting: readonly T[], o: { size: number; free: number; isBot: (x: T) => boolean; may: (x: T) => boolean; kept: (x: T) => boolean }) {
  const seats = [...stage];
  const up: T[] = [];
  const out: T[] = [];
  let free = o.free;
  for (const p of realFirst(waiting, o.isBot)) {
    if (!o.may(p) && !o.kept(p)) continue;
    if (seats.length < o.size && (o.kept(p) || free > 0)) {
      if (!o.kept(p)) free -= 1;
      seats.push(p);
      up.push(p);
      continue;
    }
    const bot = o.isBot(p) ? -1 : seats.findIndex(o.isBot);
    if (bot < 0) continue;
    out.push(seats[bot]);
    seats[bot] = p;
    up.push(p);
  }
  return { seats, up, out };
}
