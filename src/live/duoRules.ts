// Live à deux : les petites règles, sans réseau (vérifiées par des tests). Le serveur revérifie tout (functions/duo.js).

export const ASK_MS = 60_000;
export type DuoAsk = { from: string; to: string; pseudo: string; state: 'wait' | 'no'; expireAt: number };

/** Une invitation lue dans la base ; null si elle est abîmée */
export function readDuoAsk(d: Record<string, unknown>, toMs: (t: unknown) => number): DuoAsk | null {
  const expireAt = toMs(d.expireAt);
  if (typeof d.from !== 'string' || typeof d.to !== 'string' || !expireAt || (d.state !== 'wait' && d.state !== 'no')) return null;
  return { from: d.from, to: d.to, pseudo: String(d.pseudo || 'Un créateur'), state: d.state, expireAt };
}

/** L'invitation à montrer : la plus ancienne encore valable */
export const currentAsk = (asks: DuoAsk[], now: number) => asks.filter((a) => a.state === 'wait' && a.expireAt > now).sort((a, b) => a.expireAt - b.expireAt)[0] ?? null;

type Live = { uid: string; format: string; mode: string; audience: string; pseudo: string; name: string; viewers: number; busy?: boolean };
/** Les créateurs qu'on peut inviter : en live vidéo ouvert à tous ; ceux déjà à deux sont montrés en dernier */
export function duoCreators<T extends Live>(lives: T[], me: string, search: string, norm: (t: string) => string): T[] {
  const f = norm(search.trim());
  return lives
    .filter((l) => l.format === 'live' && l.mode === 'video' && l.audience === 'all' && l.uid !== me && (!f || norm(`${l.pseudo} ${l.name}`).includes(f)))
    .sort((a, b) => Number(!!a.busy) - Number(!!b.busy) || b.viewers - a.viewers);
}
