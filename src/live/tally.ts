// Les likes et les partages d'un live, envoyés par petits paquets : toucher l'écran vingt fois ne fait qu'une écriture.

export type Tally = { likes: number; shares: number };
/** le serveur refuse plus que ça en une seule fois */
export const MAX_LIKES = 300;
export const MAX_SHARES = 20;

export function makeTally(send: (t: Tally) => Promise<unknown>, wait = 4000) {
  let waiting: Tally = { likes: 0, shares: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!waiting.likes && !waiting.shares) return;
    const pack = { likes: Math.min(MAX_LIKES, waiting.likes), shares: Math.min(MAX_SHARES, waiting.shares) };
    waiting = { likes: 0, shares: 0 };
    void send(pack).catch(() => {});
  };
  const add = (k: keyof Tally) => {
    waiting[k] += 1;
    timer ??= setTimeout(flush, wait);
  };
  return { add, flush };
}
