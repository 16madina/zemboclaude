// Date de naissance : Zembo est réservé aux 18 ans et plus.
// Saisie « JJ/MM/AAAA », enregistrée « AAAA-MM-JJ » dans la fiche du compte (users/{uid}.naissance).

export const MIN_AGE = 18;

/** Met les « / » pendant la saisie : 12031995 → 12/03/1995 */
export function formatBirth(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** « JJ/MM/AAAA » → « AAAA-MM-JJ », ou null si la date n'existe pas */
export function parseBirth(v: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim());
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (year < 1900 || date > new Date()) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Âge en années pour une date « AAAA-MM-JJ » */
export function ageOf(iso: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]))) age--;
  return age;
}

/** Message d'aide sous le champ pendant la saisie */
export function birthHint(v: string): { text: string; ok: boolean } | undefined {
  if (v.length < 10) return undefined;
  const iso = parseBirth(v);
  if (!iso) return { text: 'Date invalide', ok: false };
  const age = ageOf(iso) ?? 0;
  if (age < MIN_AGE) return { text: `Zembo est réservé aux ${MIN_AGE} ans et plus`, ok: false };
  return { text: `✓ ${age} ans`, ok: true };
}
