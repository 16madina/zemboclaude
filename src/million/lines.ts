// Ce que dit l'animateur du Million d'Or (Deena ou Yves : une voix, pas d'avatar).
// Ce fichier ne fait que fabriquer des phrases : la voix elle-même vient du narrateur de Zembo (src/champions/narrator.ts).
// Le jour où un agent vocal conversationnel remplace la voix actuelle, il lui suffira de recevoir ces mêmes moments
// (accueil, question, joker, bonne réponse…) à la place des phrases toutes faites.

import { isSafe, pointsOf } from './rules';

/** « 10 000 » écrit pour être bien lu à voix haute */
const say = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const pts = (n: number) => (n === 1_000_000 ? 'un million de points' : `${say(n)} points`);
const pick = <T,>(a: T[], rnd: () => number) => a[Math.floor(rnd() * a.length)];

const COUNT = ['zéro', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze'];
const ORDINAL = ['', 'Première', 'Deuxième', 'Troisième', 'Quatrième', 'Cinquième', 'Sixième', 'Septième', 'Huitième', 'Neuvième', 'Dixième', 'Onzième', 'Douzième', 'Treizième', 'Quatorzième', 'Quinzième'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const LETTERS = ['A', 'B', 'C', 'D'] as const;

export function makeLines(rnd: () => number = Math.random) {
  return {
    welcome: (name: string, total: number) =>
      total >= 15
        ? `Bienvenue ${name} dans Le Million d’Or ! Quinze questions te séparent du million. Tu disposes de trois jokers. Es-tu prêt ?`
        : `Bienvenue ${name} dans Le Million d’Or ! ${cap(COUNT[total] ?? String(total))} questions pour cet essai, et trois jokers. Es-tu prêt ?`,

    /** avant la lecture : le numéro et l'enjeu de la question */
    stake: (name: string, level: number, total: number) => {
      const p = pointsOf(level);
      if (level === 1) return `C’est parti ! Première question, pour ${pts(p)}.`;
      if (level === total && p === 1_000_000) return 'Nous y sommes ! La dernière question, pour un million de points !';
      if (level === total) return `Dernière question de cet essai, pour ${pts(p)} !`;
      if (isSafe(level)) return `Attention ${name}, cette question vaut maintenant ${pts(p)}. Et c’est un palier de sécurité !`;
      return pick([`${ORDINAL[level]} question, pour ${pts(p)}.`, `Passons maintenant à la question pour ${pts(p)}.`, `Voici la question à ${pts(p)}.`], rnd);
    },

    /** une proposition, dite seule : elle s'affiche à l'écran au moment où l'animateur la dit */
    choice: (i: number, text: string) => `${LETTERS[i]}, ${text}${/[.!?…]$/.test(text) ? '' : '.'}`,

    sure: (name: string) => pick([`${name}, tu confirmes ?`, `C’est ton choix, ${name} ?`, `${name}, on valide cette réponse ?`], rnd),

    right: (name: string, level: number) =>
      pick([`Excellente réponse ${name} ! Tu remportes ${pts(pointsOf(level))}.`, `Bonne réponse ! ${cap(pts(pointsOf(level)))} pour ${name}.`, `Oui ${name} ! Te voilà à ${pts(pointsOf(level))}.`], rnd),

    safe: (level: number, first: boolean) =>
      first ? 'Bravo ! Tu viens d’atteindre ton premier palier de sécurité.' : `Bravo ! Deuxième palier de sécurité : ${pts(pointsOf(level))} que tu ne peux plus perdre.`,

    jokersLeft: (n: number) => (n === 3 ? '' : n === 0 ? 'Tu n’as plus de joker. Réfléchis bien.' : `Il te reste encore ${n === 1 ? 'un joker' : 'deux jokers'}. Réfléchis bien.`),

    wrong: (name: string, answer: string, kept: number) =>
      `Aïe… Ce n’était pas la bonne réponse, ${name}. Il fallait répondre : ${answer}. ${kept ? `Tu repars avec ${pts(kept)}.` : 'Tu repars sans point cette fois, mais bravo d’avoir tenté.'}`,

    timeout: (name: string, answer: string, kept: number) =>
      `Le temps est écoulé, ${name}. La bonne réponse était : ${answer}. ${kept ? `Tu repars avec ${pts(kept)}.` : 'Tu repars sans point cette fois.'}`,

    walk: (name: string, kept: number, answer: string) => `${name} s’arrête là et repart avec ${pts(kept)}. Bravo ! Pour information, la bonne réponse était : ${answer}.`,

    won: (name: string) => `Incroyable ${name} ! Tu as répondu correctement aux quinze questions. Tu deviens officiellement un Millionnaire Zembo ! Félicitations !`,

    trialWon: (name: string, kept: number) => `Bravo ${name} ! Tu as réussi toutes les questions de cet essai : ${pts(kept)}.`,

    half: (name: string) => `Très bien ${name}, nous avons éliminé deux mauvaises réponses. Il ne te reste plus que deux possibilités.`,

    crowdOpen: (name: string) => `${name} souhaite demander l’aide du public ! Qui pourra l’aider ?`,
    friendOpen: (name: string) => `${name} appelle un ami en renfort !`,
    crowdJoined: (helper: string, name: string) => `${helper}, bienvenue sur scène ! Tu as 30 secondes pour aider ${name}. Quelle réponse lui conseilles-tu ?`,
    friendJoined: (helper: string, name: string) => `${helper}, ${name} a besoin de toi. Tu as 30 secondes pour l’aider !`,
    helpEnd: (helper: string, name: string) => `Merci ${helper} pour ton aide ! ${name}, à toi de prendre la décision finale.`,
  };
}

export type Lines = ReturnType<typeof makeLines>;
