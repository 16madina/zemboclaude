// Comparer une réponse orale (ou tapée) à la réponse officielle.
// Sert d'aide : l'hôte garde le dernier mot (bouton « Bonne » / « Mauvaise »), et pourra corriger
// quand la reconnaissance vocale sera branchée (prononciations, accents, articles).

import type { Question } from './questionBank';

const ARTICLES = /^(le|la|les|l|un|une|des|du|de|d|en|au|aux|the)\s+/;

/** minuscules, sans accents ni ponctuation, sans article au début */
export function normalize(s: string) {
  let t = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’'`´-]/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // « c'est le Nil », « je dirais le Nil »
  t = t.replace(/^(c est|je dirais|je pense que c est|je pense|reponse|euh|alors)\s+/, '');
  while (ARTICLES.test(t)) t = t.replace(ARTICLES, '');
  return t;
}

function distance(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

export type Verdict = 'ok' | 'close' | 'no';

/** chiffres et numéros (1969, XIV) : ils doivent être dits exactement, pas « à peu près » */
const strictOf = (raw: string) =>
  raw
    .split(/[\s-]+/)
    // « L’Égypte » : le L de l'article n'est pas un chiffre romain
    .filter((t) => !/^[LlDdJjMmNnSsTtCc][’']/.test(t))
    .filter((t) => /^\d+$/.test(t) || /^[IVXLCDM]+$/.test(t) || /^(I|[IVXLCDM]{2,})(er|re|e)$/.test(t))
    .map((t) => t.toLowerCase());
const looksNumeric = (t: string) => /^\d+$/.test(t) || /^[ivxlcdm]{1,6}(er|re|e)?$/.test(t);

const RANK: Record<Verdict, number> = { no: 0, close: 1, ok: 2 };

/** ok : réponse acceptée ; close : presque (l'hôte tranche) ; no : différente */
export function check(given: string, q: Pick<Question, 'answer' | 'accept'>): Verdict {
  const g = normalize(given);
  if (!g) return 'no';
  const words = g.split(' ');
  let best: Verdict = 'no';
  for (const raw of [q.answer, ...q.accept]) {
    const a = normalize(raw);
    if (!a) continue;
    let v: Verdict;
    if (a === g || (a.length >= 3 && ` ${g} `.includes(` ${a} `))) v = 'ok';
    else {
      // petites fautes de prononciation ou d'orthographe
      const d = distance(g, a) / Math.max(a.length, 1);
      v = d <= 0.15 ? 'ok' : d <= 0.34 ? 'close' : 'no';
    }
    const strict = strictOf(raw);
    // « Louis quatorze » : le nom est juste, le numéro est dit en toutes lettres → l'hôte tranche
    if (strict.length && v === 'no' && !words.some(looksNumeric)) {
      const base = a
        .split(' ')
        .filter((w) => !strict.includes(w))
        .join(' ');
      if (base.length >= 3 && ` ${g} `.includes(` ${base} `)) v = 'close';
    } else if (strict.length && v !== 'no') {
      const all = strict.every((t) => words.includes(t));
      // un autre nombre ou numéro a été dit (« Louis XV » pour « Louis XIV », 1961 pour 1969) : c'est faux
      if (!all && words.some((w) => looksNumeric(w) && !strict.includes(w))) v = 'no';
      // le nombre a été dit en toutes lettres (« Louis quatorze ») : l'hôte tranche
      else if (!all) v = 'close';
    }
    if (RANK[v] > RANK[best]) best = v;
  }
  return best;
}
