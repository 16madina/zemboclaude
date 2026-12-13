// Les mots de l'historique de modération et des durées. Sans accès au téléphone ni au réseau.

type Entry = { action: string; pseudo: string; reason: string; minutes: number | null };
const two = (n: number) => String(n).padStart(2, '0');

export const minutesText = (m: number) => (m === 0 ? 'jusqu’à la fin du LIVE' : m < 1 ? `${Math.round(m * 60)} secondes` : `${m} minute${m > 1 ? 's' : ''}`);

/** « a mis @lina en sourdine » ; le détail (durée, motif) à part */
export function logText(e: Entry): { text: string; detail: string } {
  const who = e.pseudo ? `@${e.pseudo}` : 'quelqu’un';
  const reason = e.reason ? `Motif : ${e.reason}` : '';
  switch (e.action) {
    case 'delete':
      return { text: `a supprimé un commentaire de ${who}`, detail: '' };
    case 'mute':
      return { text: `a mis ${who} en sourdine`, detail: [e.minutes !== null ? minutesText(e.minutes) : '', reason].filter(Boolean).join(' · ') };
    case 'unmute':
      return { text: `a retiré la sourdine de ${who}`, detail: '' };
    case 'ban':
      return { text: `a exclu ${who} du LIVE`, detail: reason };
    case 'unban':
      return { text: `a réintégré ${who}`, detail: '' };
    case 'pin':
      return { text: `a épinglé un commentaire de ${who}`, detail: '' };
    case 'unpin':
      return { text: 'a retiré le commentaire épinglé', detail: '' };
    case 'slow':
      return { text: 'a réglé le mode lent', detail: e.reason };
    case 'words':
      return { text: 'a changé les mots interdits', detail: e.reason };
    case 'spam':
      return { text: 'a réglé le filtre anti-spam', detail: e.reason };
    case 'comments':
      return { text: 'a réglé qui peut commenter', detail: e.reason };
    case 'accept':
      return { text: `a fait monter ${who}`, detail: '' };
    case 'decline':
      return { text: `a refusé la demande de ${who}`, detail: '' };
    case 'name':
      return { text: `a nommé ${who} modérateur`, detail: '' };
    case 'perms':
      return { text: `a changé les permissions de ${who}`, detail: '' };
    case 'unname':
      return { text: `a retiré ${who} des modérateurs`, detail: '' };
    default:
      return { text: e.action, detail: reason };
  }
}

/** Temps restant d'une sourdine : « 4 min 12 s » ; « jusqu'à la fin du LIVE » */
export function leftText(until: number, whole: boolean, now: number) {
  if (whole) return 'jusqu’à la fin du LIVE';
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  return s >= 60 ? `encore ${Math.floor(s / 60)} min ${two(s % 60)} s` : `encore ${s} s`;
}
export const hourText = (t: number) => {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
/** « aujourd'hui à 21:04 », sinon « 12/12 à 20:51 » */
export function whenText(t: number, now: number) {
  const a = new Date(t);
  const same = a.toDateString() === new Date(now).toDateString();
  return `${same ? 'aujourd’hui' : `${two(a.getDate())}/${two(a.getMonth() + 1)}`} à ${hourText(t)}`;
}
/** Mode lent : combien de secondes attendre encore avant d'écrire */
export const waitLeft = (lastAt: number, secs: number, now: number) => Math.max(0, Math.ceil((lastAt + secs * 1000 - now) / 1000));
