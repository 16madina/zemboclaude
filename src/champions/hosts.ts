// Deena et Yves, les animateurs IA du Défi des Champions.
//
// PHASE 1 (ici) : ce sont des répliques écrites à l'avance, choisies par le moteur de jeu selon ce qui se passe,
// et affichées en sous-titres. Il n'y a PAS encore de voix ni d'IA conversationnelle : elles arrivent en phase 3
// (agent LiveKit : reconnaissance vocale + modèle de langage + synthèse vocale), qui reprendra ces personnalités.
// L'animateur ne décide jamais des points ni des bonnes réponses : il annonce ce que le moteur a décidé.

import type { HostId, Mood } from './engine';

export type HostEvent =
  | 'intro'
  | 'welcome'
  | 'start'
  | 'question'
  | 'buzz'
  | 'good'
  | 'wrong'
  | 'resume'
  | 'nobody'
  | 'timeout'
  /** le dernier qui pouvait répondre s'est trompé (ou n'a rien dit) : on dit son nom et la bonne réponse */
  | 'wrongEnd'
  | 'timeoutEnd'
  | 'roundEnd'
  | 'out'
  | 'final'
  | 'champion'
  | 'paused'
  | 'cancel'
  // version 2 : les trois manches
  | 'round1'
  | 'round2'
  | 'round3'
  | 'qualified'
  | 'roundQualified'
  | 'tiebreak'
  | 'serieTurn'
  | 'serieEnd'
  | 'seriePick'
  | 'seriePickNext'
  | 'seriePicked'
  | 'serieLast'
  | 'definition'
  | 'handTo'
  | 'duelTheme'
  | 'handTake'
  | 'handLeave'
  | 'duelTimeout'
  | 'duelBothWrong'
  | 'duelGood'
  | 'streak';

export type HostInfo = {
  id: HostId;
  name: string;
  role: string;
  tagline: string;
  personality: string;
  /** extrait présenté sur la page de choix */
  sample: string;
  /** visuel de démonstration (en attendant l'avatar animé) */
  poster: number;
  /** entrée sur scène filmée (Yves) ; sinon l'image seule */
  entry?: number;
  accent: [string, string];
  lines: Record<HostEvent, string[]>;
};

// {name} : un candidat ; {names} : plusieurs ; {round}, {score}, {answer}, {theme}, {points}, {streak}
export const HOSTS: Record<HostId, HostInfo> = {
  deena: {
    id: 'deena',
    name: 'Deena',
    role: 'Animatrice IA',
    tagline: 'Élégante, chaleureuse et un brin taquine',
    personality: 'Charismatique, drôle, toujours bienveillante. Elle met les candidats à l’aise et pique gentiment les plus sûrs d’eux.',
    sample: 'Bonsoir Zembo ! Ici Deena. Installez-vous, respirez… et que le meilleur cerveau gagne !',
    poster: require('../../assets/champions/deena.jpg'),
    entry: require('../../assets/champions/deena.mp4'),
    accent: ['#F6DF94', '#B8862B'],
    lines: {
      intro: ['Bonsoir Zembo ! Bienvenue dans Le Défi des Champions !', 'Mesdames, messieurs… bienvenue sur le plateau du Défi des Champions !'],
      welcome: ['Accueillons nos candidats : {names} !', 'Ce soir, sur le plateau : {names}. On les applaudit !'],
      start: ['Manche {round} ! Doigts sur les buzzers…', 'Manche {round}, c’est parti ! Restez concentrés.'],
      question: ['Question !', 'Écoutez bien…', 'Attention…'],
      // au buzz : juste le prénom (comme à la télé), le candidat répond tout de suite après
      buzz: ['{name} ?', 'Oui, {name} ?', '{name}, je t’écoute.'],
      good: ['Bonne réponse ! Bravo {name} !', 'Exactement ! {name}, tu m’impressionnes !', 'Oui ! C’était bien {answer}. Bravo !'],
      wrong: ['Ah non, désolée {name}… Les autres, à vous !', 'Raté ! Qui veut tenter sa chance ?'],
      resume: ['Je reprends…', 'Je continue la question…'],
      nobody: ['Personne ? La réponse était {answer}.', 'Dommage ! Il fallait répondre {answer}.'],
      timeout: ['Je n’ai pas entendu ta réponse, {name}… Les autres, à vous !'],
      wrongEnd: ['Ah non, désolée {name}, c’est raté ! La bonne réponse était {answer}.', 'Raté, {name} ! Il fallait répondre {answer}.'],
      timeoutEnd: ['Je n’ai pas entendu ta réponse, {name}. La bonne réponse était {answer}.'],
      roundEnd: ['Fin de la manche {round} !', 'Et c’est la fin de la manche {round} ! Voyons les scores…'],
      out: ['On dit au revoir à {names}. Merci pour ce beau parcours !', '{names}, c’est fini pour ce soir… mais quel parcours !'],
      final: ['La grande finale ! {names}, qui sera le champion ?', 'Finale ! {names}, tout se joue maintenant !'],
      champion: ['Notre champion ce soir : {name} ! Bravo !', 'Et le Défi des Champions est remporté par… {name} !'],
      paused: ['Petite pause ! On revient tout de suite.'],
      cancel: ['On passe cette question.'],
      round1: ['Première manche : Le Grand Buzz ! Buzzez dès que vous savez. Un point par bonne réponse, les trois premiers à {target} points sont qualifiés !'],
      round2: [
        'Deuxième manche : La Série d’Or ! Le mieux classé choisit son thème en premier. Puis chacun son tour, {seconds} secondes pour répondre au maximum de questions. Les deux meilleurs vont en finale !',
      ],
      round3: [
        'La grande finale : Le Face-à-face ! Une définition se lit en vingt secondes : 4 points au début, puis 3, 2 et 1. La main alterne, et une erreur vous bloque pour la définition. Le premier à {target} points est champion !',
      ],
      qualified: ['{name} atteint les {target} points : qualifié !', 'Et de {target} pour {name} ! Direction la manche suivante !'],
      roundQualified: ['Bravo à {names}, vous êtes qualifiés !', '{names} : vous continuez l’aventure !'],
      tiebreak: ['Égalité ! {names}, on vous départage : la première bonne réponse l’emporte !'],
      serieTurn: ['{name}, à toi ! Ton thème : {theme}. Tes {seconds} secondes commencent… maintenant !', 'Place à {name} ! Thème : {theme}. C’est parti !'],
      serieEnd: ['Temps écoulé ! {name} termine avec {score} bonnes réponses.', 'Stop ! {score} pour {name}, bravo !'],
      seriePick: ['{name}, tu as fait le meilleur score : à toi de choisir ton thème ! {theme}…', '{name}, premier choix pour toi ! {theme} : lequel veux-tu ?'],
      seriePickNext: ['{name}, à toi de choisir : {theme} ?', 'À ton tour {name} : {theme} ?'],
      seriePicked: ['{name} prend {theme} !', 'Ce sera {theme} pour {name} !'],
      serieLast: ['Et {name}, il te reste {theme}.', '{name}, pour toi ce sera {theme}.'],
      definition: ['Nouvelle définition !', 'Écoutez bien cette définition…'],
      handTo: ['Non, ce n’est pas la bonne réponse. {name}, la main est à toi !', 'Raté ! {name}, la main est à toi.'],
      duelTheme: ['Notre prochaine définition concerne : {theme}. {name}, tu prends la main ou tu la laisses à {names} ?'],
      handTake: ['{name} prend la main ! Attention… TOP !'],
      handLeave: ['{name} laisse la main à {names} ! Attention… TOP !'],
      duelTimeout: ['Le temps de réponse est écoulé. {name}, la main est à toi !'],
      duelBothWrong: ['Toujours pas ! Il fallait trouver : {answer}.'],
      duelGood: ['Oui ! C’était {answer} ! {points} points pour {name} !', 'Bravo {name} ! {answer}, {points} points !'],
      streak: ['{name} remporte sa {streak}e victoire d’affilée ! Quel règne !'],
    },
  },
  yves: {
    id: 'yves',
    name: 'Yves',
    role: 'Animateur IA',
    tagline: 'Élégant, dynamique et plein d’humour',
    personality: 'Enthousiaste, énergique, toujours une blague en réserve. Il met l’ambiance et fait monter la pression.',
    sample: 'Salut la famille Zembo ! C’est Yves. Ce soir, on joue, on rit… et on couronne un champion !',
    poster: require('../../assets/champions/yves.jpg'),
    entry: require('../../assets/champions/yves.mp4'),
    accent: ['#F6DF94', '#B8862B'],
    lines: {
      intro: ['Salut la famille Zembo ! Bienvenue dans Le Défi des Champions !', 'Ça va Zembo ? On est en direct pour Le Défi des Champions !'],
      welcome: ['Nos candidats ce soir : {names} ! Faites du bruit !', 'Je vous présente {names}. Ils sont chauds !'],
      start: ['Manche {round} ! Mains sur les buzzers !', 'Manche {round}, on y va !'],
      question: ['Question !', 'Ouvrez grand les oreilles…', 'Attention, attention…'],
      // au buzz : juste le prénom (comme à la télé), le candidat répond tout de suite après
      buzz: ['{name} ?', 'Oui, {name} ?', 'Vas-y {name} !'],
      good: ['Bonne réponse ! Bravo {name} !', 'Boum ! {name}, c’est ça !', 'Exact, c’était {answer} ! Trop fort !'],
      wrong: ['Aïe, non {name}… Les autres, c’est à vous !', 'Pas tout à fait ! Qui tente ?'],
      resume: ['Je reprends…', 'On continue…'],
      nobody: ['Personne ? C’était {answer} !', 'Il fallait dire {answer} !'],
      timeout: ['Je n’ai rien entendu, {name} ! Qui tente ?'],
      wrongEnd: ['Aïe, non {name}, c’est raté ! C’était {answer}.', 'Pas tout à fait, {name} ! Il fallait dire {answer}.'],
      timeoutEnd: ['Je n’ai rien entendu, {name} ! C’était {answer}.'],
      roundEnd: ['Fin de la manche {round} !', 'Manche {round} terminée ! Regardons les scores…'],
      out: ['Merci {names}, vous avez été géniaux !', '{names}, l’aventure s’arrête ici. On applaudit !'],
      final: ['La finale ! {names}, place aux champions !', 'Grande finale entre {names} !'],
      champion: ['Le champion du soir, c’est {name} ! Bravo !', '{name} remporte Le Défi des Champions !'],
      paused: ['Petite pause, on revient vite !'],
      cancel: ['On saute cette question.'],
      round1: [
        'Manche 1 : Le Grand Buzz ! Vous buzzez quand vous voulez, même pendant que je lis. Un point par bonne réponse : les trois premiers à {target} points passent !',
      ],
      round2: [
        'Manche 2 : La Série d’Or ! Le premier de la manche choisit son thème, puis le deuxième, et le dernier prend ce qui reste. Ensuite, {seconds} secondes chrono chacun pour enchaîner un maximum de bonnes réponses. Les deux meilleurs vont en finale !',
      ],
      round3: [
        'C’est la finale : Le Face-à-face ! Vingt secondes par définition : 4 points au début, puis 3, 2, 1. Seul celui qui a la main peut buzzer, et une erreur, c’est bloqué pour la définition ! Premier à {target} points, champion !',
      ],
      qualified: ['{target} points pour {name} ! Qualifié !', '{name} passe la barre des {target} : qualifié !'],
      roundQualified: ['{names}, vous êtes qualifiés ! Bravo !', 'Félicitations {names}, on continue !'],
      tiebreak: ['Égalité parfaite ! {names}, question de départage : premier qui trouve, gagne !'],
      serieTurn: ['{name}, c’est ton tour ! Thème : {theme}. Top chrono !', 'À toi {name} ! Thème : {theme}. Go !'],
      serieEnd: ['Terminé ! {score} bonnes réponses pour {name} !', 'Fin du chrono : {name} fait {score} !'],
      seriePick: ['{name}, meilleur score de la manche : tu choisis ton thème ! {theme}…', '{name}, c’est toi qui choisis en premier ! {theme} ?'],
      seriePickNext: ['{name}, à toi de choisir : {theme} ?', '{name}, il en reste deux : {theme} ?'],
      seriePicked: ['{name} choisit {theme} !', 'Va pour {theme}, {name} !'],
      serieLast: ['{name}, pas de choix pour toi : ce sera {theme} !', 'Et pour {name}, il reste {theme} !'],
      definition: ['Nouvelle définition !', 'Attention, définition !'],
      handTo: ['Non, ce n’est pas ça ! {name}, la main est à toi !', 'Mauvaise réponse ! {name}, à toi la main !'],
      duelTheme: ['Prochaine définition, thème : {theme} ! {name}, tu prends la main ou tu la laisses à {names} ?'],
      handTake: ['{name} prend la main ! Attention… TOP !'],
      handLeave: ['{name} laisse la main à {names} ! Attention… TOP !'],
      duelTimeout: ['Trop tard, le temps de réponse est écoulé ! {name}, la main est à toi !'],
      duelBothWrong: ['Raté pour les deux ! C’était : {answer}.'],
      duelGood: ['{answer} ! {points} points pour {name} !', 'Exact, {answer} ! {name} prend {points} points !'],
      streak: ['{name} : {streak} victoires de suite ! Qui va l’arrêter ?'],
    },
  },
};

export const MOOD_OF: Record<HostEvent, Mood> = {
  intro: 'excited',
  welcome: 'clap',
  start: 'excited',
  question: 'point',
  buzz: 'point',
  good: 'happy',
  wrong: 'sad',
  resume: 'point',
  nobody: 'neutral',
  timeout: 'sad',
  wrongEnd: 'sad',
  timeoutEnd: 'sad',
  roundEnd: 'neutral',
  out: 'neutral',
  final: 'excited',
  champion: 'clap',
  paused: 'neutral',
  cancel: 'neutral',
  round1: 'excited',
  round2: 'excited',
  round3: 'excited',
  qualified: 'happy',
  roundQualified: 'clap',
  tiebreak: 'excited',
  serieTurn: 'point',
  serieEnd: 'clap',
  seriePick: 'point',
  seriePickNext: 'point',
  seriePicked: 'happy',
  serieLast: 'point',
  definition: 'point',
  handTo: 'point',
  duelTheme: 'point',
  handTake: 'excited',
  handLeave: 'point',
  duelTimeout: 'sad',
  duelBothWrong: 'neutral',
  duelGood: 'happy',
  streak: 'clap',
};

export const joinNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`);

/** Une réplique de l'animateur pour cet événement */
export function lineFor(
  host: HostId,
  ev: HostEvent,
  vars: { name?: string; names?: string[]; round?: number; answer?: string; theme?: string; score?: number; points?: number; streak?: number; target?: number; seconds?: number } = {},
  rnd = Math.random,
) {
  const list = HOSTS[host].lines[ev];
  const t = list[Math.floor(rnd() * list.length)] ?? '';
  return t
    .replace('{name}', vars.name ?? '')
    .replace('{names}', joinNames(vars.names ?? []))
    .replace('{round}', String(vars.round ?? ''))
    .replace('{answer}', vars.answer ?? '')
    .replace('{theme}', vars.theme ?? '')
    .replace('{score}', String(vars.score ?? 0))
    .replace('{points}', String(vars.points ?? 0))
    .replace('{streak}', String(vars.streak ?? 0))
    .replace('{target}', String(vars.target ?? ''))
    .replace('{seconds}', String(vars.seconds ?? ''));
}
