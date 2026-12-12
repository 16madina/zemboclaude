// Les questions du Million d'Or : tirées de la banque vérifiée de Zembo, de plus en plus difficiles.
// La bonne réponse voyage à part (`answer`) : seul l'arbitre la garde, elle n'est pas dans la question montrée au live.

import { QUESTIONS, type Category, type Difficulty, type Question } from '../champions/questionBank';
import type { Asked } from './engine';

export type Drawn = { q: Asked; answer: number; /** courte explication dite après la réponse */ fact?: string };

export const CATEGORY_NAME: Record<Category, string> = {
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

/** Difficulté d'un niveau : 1 à 5 faciles, 6 à 10 intermédiaires, 11 et plus difficiles */
export const difficultyOf = (level: number): Difficulty => (level <= 5 ? 1 : level <= 10 ? 2 : 3);

const usable = (q: Question) => q.choices.length === 4 && q.choices.includes(q.answer) && new Set(q.choices).size === 4;

/**
 * Une question pour ce niveau, jamais déjà posée dans l'émission, et si possible pas dans la même catégorie que la
 * précédente. S'il n'en reste plus à cette difficulté, on prend la difficulté la plus proche.
 */
export function drawQuestion(level: number, asked: string[], rnd: () => number = Math.random, bank: Question[] = QUESTIONS): Drawn | null {
  const seen = new Set(asked);
  const lastCat = bank.find((q) => q.id === asked[asked.length - 1])?.category;
  const want = difficultyOf(level);
  const free = bank.filter((q) => usable(q) && !seen.has(q.id));
  for (const d of [want, want - 1, want + 1, want - 2, want + 2]) {
    let pool = free.filter((q) => q.difficulty === d);
    if (!pool.length) continue;
    const other = pool.filter((q) => q.category !== lastCat);
    if (other.length) pool = other;
    const q = pool[Math.floor(rnd() * pool.length)];
    return {
      q: { id: q.id, text: q.text, choices: q.choices, category: CATEGORY_NAME[q.category] },
      answer: q.choices.indexOf(q.answer),
      fact: q.fact,
    };
  }
  return null;
}
