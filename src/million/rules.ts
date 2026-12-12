// Le Million d'Or : tous les chiffres du jeu, au même endroit.
// Les points sont des points de jeu : ni argent, ni Zems. Ils servent au classement, aux records et aux trophées.

/** Points de chaque question (question 1 en premier). Ils ne s'additionnent pas : on « vaut » le dernier niveau réussi. */
export const LADDER = [100, 300, 500, 1000, 2000, 5000, 10000, 15000, 25000, 50000, 100000, 150000, 300000, 500000, 1000000] as const;

/** Paliers de sécurité : une fois réussis, ces points ne se perdent plus pendant la partie */
export const SAFE_LEVELS = [5, 10] as const;

export const MILLION_RULES = {
  /** nombre de questions d'une partie complète, et de l'essai */
  full: 15,
  trial: 5,
  /** secondes pour répondre (le chronomètre part quand l'animateur a fini de lire) */
  answerSec: 30,
  /** rythme de lecture de la question (mots par seconde) : la voix et le texte vont à cette vitesse */
  readWps: 3.5,
  /** rythme de toutes les autres phrases de l'animateur : vif, comme un présentateur de jeu télé */
  voiceWps: 3.5,
  /** les dernières secondes où l'on prévient le candidat */
  warnSec: 5,
  /** jokers avec un invité : choix et invitation (au total), réponse à une invitation, intervention sur scène */
  helpPickSec: 60,
  inviteSec: 15,
  helpSec: 30,
  /** durées des moments de l'émission (secondes) ; la voix de l'animateur peut les allonger */
  pace: { intro: 2, suspense: 2.6, reveal: 2.4, climb: 1.6 },
  /** au plus, combien de temps la partie attend la voix de l'animateur (secondes) */
  voiceWaitSec: 40,
} as const;

export const isSafe = (level: number) => (SAFE_LEVELS as readonly number[]).includes(level);

/** Points d'un niveau (0 avant la première question) */
export const pointsOf = (level: number) => (level <= 0 ? 0 : LADDER[Math.min(level, LADDER.length) - 1]);

/** Points gardés après une erreur quand `passed` questions ont été réussies : le dernier palier atteint */
export function safePoints(passed: number) {
  let lvl = 0;
  for (const s of SAFE_LEVELS) if (passed >= s) lvl = s;
  return pointsOf(lvl);
}

/** « 10 000 » : les milliers séparés par une espace */
export const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
