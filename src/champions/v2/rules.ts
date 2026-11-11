// Le Défi des Champions — toutes les règles chiffrées, au même endroit.
// Modifier un chiffre ici change le jeu partout (téléphone en démo, arbitre sur le serveur).

export type MatchRules = {
  /** Manche 1 — Le Grand Buzz */
  buzz: {
    /** points pour être qualifié */
    target: number;
    /** qualifiés à la fin de la manche (4 candidats → 3) */
    qualify: number;
    /** secondes pour COMMENCER à répondre après avoir buzzé */
    startSec: number;
    /** secondes pour donner toute sa réponse */
    answerSec: number;
    /** secondes laissées pour buzzer une fois la question entièrement lue */
    openSec: number;
    /** au-delà, on qualifie au classement (puis départage des ex-æquo) */
    maxQuestions: number;
  };
  /** Manche 2 — La Série d'Or */
  serie: {
    /** durée de la série de chaque candidat */
    seconds: number;
    /** qualifiés pour la finale (3 → 2) */
    qualify: number;
    /** une question sans réponse passe toute seule au bout de ce temps */
    perQuestionSec: number;
  };
  /** Manche 3 — Le Face-à-face */
  duel: {
    /** points pour gagner la finale */
    target: number;
    /** points d'une bonne réponse selon l'indice atteint (1er indice → 4, … 4e → 1) */
    points: [number, number, number, number];
    /** après la lecture d'un indice, temps laissé au candidat qui a la main pour buzzer */
    waitSec: number;
    /** temps pour commencer à répondre, puis pour répondre */
    startSec: number;
    answerSec: number;
  };
  /** Départages (égalités) : questions de rapidité, la première bonne réponse prend la place */
  tiebreak: {
    maxQuestions: number;
  };
  /** Rythme de l'émission (secondes) : le temps laissé à l'animateur pour parler entre deux étapes */
  pace: {
    /** accueil des candidats */
    intro: number;
    /** annonce d'une manche (nom, règles) */
    roundIntro: number;
    /** affichage de la bonne réponse avant la question suivante */
    reveal: number;
    /** annonce des qualifiés et de l'éliminé */
    roundEnd: number;
    /** Série d'Or : l'animateur appelle le candidat suivant */
    turnIntro: number;
    /** Série d'Or : annonce du score d'une série */
    turnEnd: number;
  };
};

export const MATCH_RULES: MatchRules = {
  buzz: { target: 9, qualify: 3, startSec: 5, answerSec: 10, openSec: 6, maxQuestions: 45 },
  serie: { seconds: 40, qualify: 2, perQuestionSec: 8 },
  duel: { target: 12, points: [4, 3, 2, 1], waitSec: 5, startSec: 5, answerSec: 10 },
  tiebreak: { maxQuestions: 10 },
  pace: { intro: 7, roundIntro: 6, reveal: 3.5, roundEnd: 7, turnIntro: 3.5, turnEnd: 3 },
};

/** vitesse de lecture de l'animateur (mots par seconde) : les textes s'affichent au rythme de sa voix */
export const WORDS_PER_SEC = 2.6;
