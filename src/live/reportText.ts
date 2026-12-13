// Les mots du bilan de fin de live : nombres, durée, date. Sans accès au téléphone ni au réseau.

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const two = (n: number) => String(n).padStart(2, '0');

/** 12480 → « 12 480 » */
export const grouped = (n: number) => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
export function lasted(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${two(m % 60)} min`;
}
/** « 11 déc. 2026 • 19:02 – 20:26 » */
export function airedOn(from: number, to: number) {
  const a = new Date(from);
  const b = new Date(to);
  const hour = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
  return `${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()} • ${hour(a)} – ${hour(b)}`;
}
/** Une moyenne courte : 3,4 ; 12 */
export const average = (n: number, by: number) => {
  if (!by) return '0';
  const v = n / by;
  return v < 10 ? v.toFixed(1).replace('.0', '').replace('.', ',') : grouped(v);
};
