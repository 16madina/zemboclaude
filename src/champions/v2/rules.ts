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
    /** thèmes proposés au choix (le meilleur choisit en premier, le dernier prend celui qui reste) */
    themes: number;
    /** secondes pour choisir son thème ; ensuite on choisit pour lui */
    pickSec: number;
  };
  /** Manche 3 — Le Face-à-face */
  duel: {
    /** points pour gagner la finale */
    target: number;
    /** points de chaque zone du chronomètre (4, 3, 2, 1) */
    points: [number, number, number, number];
    /** durée de chaque zone en secondes : 8 + 6 + 4 + 2 = 20 s de lecture par définition */
    zones: [number, number, number, number];
    /** secondes pour choisir « Prendre la main » ou « Laisser la main » (sinon il la prend) */
    chooseSec: number;
    /** après un buzz : secondes pour commencer à répondre, puis pour finir sa réponse */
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
    /** Série d'Or : les thèmes choisis restent affichés (l'animateur les annonce) avant la première série */
    picksShown: number;
    /** Face-à-face : annonce du thème, avant le décompte du choix de la main */
    theme: number;
    /** Face-à-face : « Attention… TOP ! » */
    top: number;
    /** Face-à-face : « Moussa a buzzé ! On t'écoute » (le délai de réponse commence après) */
    floor: number;
    /** Face-à-face : « Aïcha, la main est à toi ! » avant la reprise du chronomètre */
    handover: number;
  };
};

export const MATCH_RULES: MatchRules = {
  buzz: { target: 9, qualify: 3, startSec: 5, answerSec: 10, openSec: 10, maxQuestions: 45 },
  serie: { seconds: 40, qualify: 2, themes: 3, pickSec: 12 },
  duel: { target: 12, points: [4, 3, 2, 1], zones: [8, 6, 4, 2], chooseSec: 5, startSec: 5, answerSec: 10 },
  tiebreak: { maxQuestions: 10 },
  // le jeu attend que le narrateur ait fini chaque phrase (hold) : ces durées sont le silence laissé APRÈS sa phrase
  pace: { intro: 1.5, roundIntro: 1.5, reveal: 2.5, roundEnd: 2.5, turnIntro: 1.2, turnEnd: 2, picksShown: 2, theme: 1.5, top: 2.6, floor: 0.5, handover: 1 },
};

/**
 * Un candidat qui disparaît de la scène (coupure de réseau, app en arrière-plan) a ce délai pour revenir
 * avant d'être sorti de la partie. La partie continue pendant ce temps.
 */
export const REJOIN_GRACE_SEC = 15;

/** vitesse de lecture de l'animateur (mots par seconde) : les textes s'affichent au rythme de sa voix */
export const WORDS_PER_SEC = 3.1;

/** avant de lire une question : la partie attend que la voix commence (hold), puis le texte part avec elle */
export const VOICE_LEAD_MS = 100;
