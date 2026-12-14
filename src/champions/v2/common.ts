// Briques communes aux trois manches : ce que voit le public d'une question, la lecture mot à mot,
// le classement avec ex-æquo.

import type { Category } from '../questionBank';
import { WORDS_PER_SEC } from './rules';

/** Ce que tout le monde voit d'une question (jamais la réponse avant qu'elle soit révélée) */
export type PublicQ = { id: string; text: string; kind: 'oral' | 'qcm'; choices?: string[]; category: Category };

/** Une réponse jugée (la bonne réponse n'est rendue publique qu'ici) */
export type Result = {
  uid: string | null;
  ok: boolean;
  answer: string;
  given?: string;
  fact?: string;
  points?: number;
  /** pas de réponse dans le temps imparti */
  late?: boolean;
};

export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** Combien de mots sont lus à cet instant, si la lecture a repris au mot `from` à l'heure `at` */
export const wordsReadAt = (text: string, from: number, at: number, now: number) =>
  Math.min(wordsOf(text).length, from + Math.max(0, Math.floor(((now - at) / 1000) * WORDS_PER_SEC)));

/** Heure de fin de lecture (reprise au mot `from` à l'heure `at`) */
export const readEnd = (text: string, from: number, at: number) => at + Math.ceil(((wordsOf(text).length - from) / WORDS_PER_SEC) * 1000);

/**
 * Qualification au classement : les `slots` meilleurs scores passent.
 * S'il y a égalité à la limite, `tie` donne les ex-æquo et le nombre de places qu'ils se disputent
 * (départage par questions) ; `qualified` ne contient que ceux qui sont sûrs de passer.
 */
export function cut(
  players: string[],
  scores: Record<string, number>,
  slots: number,
): { qualified: string[]; tie: { players: string[]; slots: number } | null } {
  if (slots >= players.length) return { qualified: [...players], tie: null };
  if (slots <= 0) return { qualified: [], tie: null };
  const rank = [...players].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0));
  const limit = scores[rank[slots - 1]] ?? 0;
  const above = rank.filter((p) => (scores[p] ?? 0) > limit);
  const tied = rank.filter((p) => (scores[p] ?? 0) === limit);
  const left = slots - above.length;
  if (tied.length === left) return { qualified: [...above, ...tied], tie: null };
  return { qualified: above, tie: { players: tied, slots: left } };
}

/** Une clé de buzz ne sert qu'une fois (le serveur n'accepte que le premier buzz par clé) */
export const buzzKeyOf = (game: string, tag: string, n: number, id: string, attempt: number) => `${game}-${tag}-${n}-${id}-${attempt}`;

export const joinNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`);
