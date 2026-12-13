// Les catégories de la page Découvrir : le sujet choisi par l'hôte, ou le genre du live (jeux, tables, musique…).

type Live = { format: string; category: string };
const BY_FORMAT: Record<string, string> = { lettres: 'Jeux', motdor: 'Jeux', champions: 'Jeux', table: 'Tables', slam: 'Musique', openmic: 'Musique', karaoke: 'Musique' };
/** Un live de jeu (Lettres d'Or, Mot d'Or, Défi des Champions) : ceux de l'onglet Zembo Game */
export const isGame = (l: { format: string }) => BY_FORMAT[l.format] === 'Jeux';
export const ALL = 'Tous';
export const categoryOf = (l: Live) => BY_FORMAT[l.format] ?? (l.category || 'Discussion');

/** Les catégories à proposer : seulement celles qui ont un live en ce moment, les plus remplies d'abord */
export function liveCategories(lives: Live[]): string[] {
  const n = new Map<string, number>();
  for (const l of lives) n.set(categoryOf(l), (n.get(categoryOf(l)) ?? 0) + 1);
  return [ALL, ...[...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([c]) => c)];
}
export const inCategory = <T extends Live>(lives: T[], c: string) => (c === ALL ? lives : lives.filter((l) => categoryOf(l) === c));
