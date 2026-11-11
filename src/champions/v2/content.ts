// D'où viennent les questions et les définitions d'une partie : jamais deux fois la même,
// difficulté qui monte avec les manches, un thème par Série d'Or.

import { QUESTIONS, type Category, type Question } from '../questionBank';
import { DEFINITIONS, type Definition } from '../definitions';
import type { Content } from './director';
import type { Match } from './match';

export const CATEGORY_LABEL: Record<Category, string> = {
  culture: 'Culture générale',
  afrique: 'Afrique',
  geo: 'Géographie',
  histoire: 'Histoire',
  sciences: 'Sciences',
  sport: 'Sport',
  musique: 'Musique',
  cinema: 'Cinéma',
  langue: 'Langue française',
};

const shuffle = <T>(a: T[], rnd: () => number) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Le thème de la série d'un candidat (Série d'Or) : un thème différent pour chacun */
export function serieTheme(m: Match, themes: Category[]): Category {
  const turn = m.play?.kind === 'serie' ? m.play.turn : 0;
  return themes[turn % themes.length];
}

/**
 * Les questions d'une partie. `category` : la catégorie choisie par l'hôte ('all' : toutes).
 * `used` : les questions déjà posées (dans cette émission, et plus tard l'historique de l'hôte).
 */
export function makeContent(category: Category | 'all', used = new Set<string>(), rnd = Math.random): Content & { themes: Category[]; used: Set<string> } {
  const all = Object.keys(CATEGORY_LABEL) as Category[];
  const themes = category === 'all' ? shuffle(all, rnd) : [category];
  const defsUsed = new Set<string>();

  const pick = (pool: Question[]) => {
    let fresh = pool.filter((q) => !used.has(q.id));
    if (!fresh.length) {
      // tout a été posé : on recommence cette partie de la banque
      for (const q of pool) used.delete(q.id);
      fresh = pool;
    }
    const q = fresh[Math.floor(rnd() * fresh.length)] ?? null;
    if (q) used.add(q.id);
    return q;
  };

  const inCategory = (q: Question) => category === 'all' || q.category === category;

  return {
    themes,
    used,
    question(m) {
      // Grand Buzz : plutôt facile ; départages : tout
      const pool = QUESTIONS.filter((q) => inCategory(q) && (m.stage === 'tiebreak' || q.difficulty <= 2));
      return pick(pool.length ? pool : QUESTIONS.filter(inCategory));
    },
    serieQuestion(m) {
      // questions courtes du thème de la série
      const theme = serieTheme(m, themes);
      const short = QUESTIONS.filter((q) => q.category === theme && q.text.length <= 90);
      return pick(short.length ? short : QUESTIONS.filter((q) => q.category === theme));
    },
    definition() {
      let fresh = DEFINITIONS.filter((d) => !defsUsed.has(d.id) && (category === 'all' || d.category === category));
      if (!fresh.length) fresh = DEFINITIONS.filter((d) => !defsUsed.has(d.id));
      if (!fresh.length) {
        defsUsed.clear();
        fresh = DEFINITIONS;
      }
      const d = fresh[Math.floor(rnd() * fresh.length)] ?? null;
      if (d) defsUsed.add(d.id);
      return d;
    },
    questionById: (id) => QUESTIONS.find((q) => q.id === id) ?? null,
    definitionById: (id): Definition | null => DEFINITIONS.find((d) => d.id === id) ?? null,
  };
}
