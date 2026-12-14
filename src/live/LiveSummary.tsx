import { useEffect, useRef } from 'react';

// Ce qui s'est passé dans une partie (joueurs, tournois, manches, bonnes réponses), noté côté hôte pendant le live,
// puis ajouté au bilan commun à tous les lives (LiveReport).

export type Recap = {
  startedAt: number;
  /** le plus de spectateurs en même temps */
  peakViewers: number;
  /** joueurs passés sur scène (moi exclu) */
  players: Set<string>;
  realPlayers: Set<string>;
  messages: number;
  /** manches (Lettres d'Or) ou mots (Mot d'Or) */
  rounds: number;
  roundsWon: number;
  /** tournois / parties complètes */
  games: number;
  gamesWon: number;
  answers: number;
  goodAnswers: number;
  /** points gagnés par l'hôte */
  points: number;
};

const fresh = (): Recap => ({
  startedAt: 0,
  peakViewers: 0,
  players: new Set(),
  realPlayers: new Set(),
  messages: 0,
  rounds: 0,
  roundsWon: 0,
  games: 0,
  gamesWon: 0,
  answers: 0,
  goodAnswers: 0,
  points: 0,
});

/**
 * Côté hôte : on note ce qui se passe pendant le live.
 * `live` : le live est en direct ; `viewers` : spectateurs en ce moment ; `stage` : joueurs sur scène.
 */
export function useLiveRecap(live: boolean, viewers: number, stage: { id: string; me?: boolean; real?: boolean }[]) {
  const r = useRef<Recap>(fresh());
  useEffect(() => {
    if (live && !r.current.startedAt) r.current.startedAt = Date.now();
  }, [live]);
  useEffect(() => {
    if (live) r.current.peakViewers = Math.max(r.current.peakViewers, viewers);
  }, [live, viewers]);
  const stageKey = stage.map((p) => p.id).join(',');
  useEffect(() => {
    if (!live) return;
    for (const p of stage) {
      if (p.me) continue;
      r.current.players.add(p.id);
      if (p.real) r.current.realPlayers.add(p.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, stageKey]);
  return r;
}

/** Les chiffres de la partie, pour le bilan commun à tous les lives (LiveReport) */
export const recapRows = (r: Recap, roundsLabel: string, answers = true) => {
  const bots = r.players.size - r.realPlayers.size;
  return [
    { label: bots > 0 ? `Joueurs (dont ${bots} IA)` : 'Joueurs, toi compris', value: String(r.players.size + 1) },
    { label: 'Tournois gagnés', value: `${r.gamesWon}/${r.games}` },
    { label: roundsLabel, value: `${r.roundsWon}/${r.rounds}` },
    ...(answers ? [{ label: 'Bonnes réponses', value: `${r.goodAnswers}/${r.answers}` }] : []),
    { label: 'Points gagnés', value: String(r.points) },
  ];
};
