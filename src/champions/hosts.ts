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
  | 'roundEnd'
  | 'out'
  | 'final'
  | 'champion'
  | 'paused'
  | 'cancel';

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

// {name} : un candidat ; {names} : plusieurs ; {round}, {score}, {answer}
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
      buzz: ['{name} a buzzé ! Je t’écoute !', 'Oh ! {name} ! Vas-y, je t’écoute.', '{name}, la parole est à toi !'],
      good: ['Bonne réponse ! Bravo {name} !', 'Exactement ! {name}, tu m’impressionnes !', 'Oui ! C’était bien {answer}. Bravo !'],
      wrong: ['Ah non, désolée {name}… Les autres, à vous !', 'Raté ! Qui veut tenter sa chance ?'],
      resume: ['Je reprends…', 'Je continue la question…'],
      nobody: ['Personne ? La réponse était {answer}.', 'Dommage ! Il fallait répondre {answer}.'],
      timeout: ['Le temps est écoulé, {name} !'],
      roundEnd: ['Fin de la manche {round} !', 'Et c’est la fin de la manche {round} ! Voyons les scores…'],
      out: ['On dit au revoir à {names}. Merci pour ce beau parcours !', '{names}, c’est fini pour ce soir… mais quel parcours !'],
      final: ['La grande finale ! {names}, qui sera le champion ?', 'Finale ! {names}, tout se joue maintenant !'],
      champion: ['Notre champion ce soir : {name} ! Bravo !', 'Et le Défi des Champions est remporté par… {name} !'],
      paused: ['Petite pause ! On revient tout de suite.'],
      cancel: ['On passe cette question.'],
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
      buzz: ['{name} a buzzé ! Je t’écoute !', '{name}, rapide comme l’éclair ! Ta réponse ?', 'Vas-y {name} !'],
      good: ['Bonne réponse ! Bravo {name} !', 'Boum ! {name}, c’est ça !', 'Exact, c’était {answer} ! Trop fort !'],
      wrong: ['Aïe, non {name}… Les autres, c’est à vous !', 'Pas tout à fait ! Qui tente ?'],
      resume: ['Je reprends…', 'On continue…'],
      nobody: ['Personne ? C’était {answer} !', 'Il fallait dire {answer} !'],
      timeout: ['Trop tard, {name} !'],
      roundEnd: ['Fin de la manche {round} !', 'Manche {round} terminée ! Regardons les scores…'],
      out: ['Merci {names}, vous avez été géniaux !', '{names}, l’aventure s’arrête ici. On applaudit !'],
      final: ['La finale ! {names}, place aux champions !', 'Grande finale entre {names} !'],
      champion: ['Le champion du soir, c’est {name} ! Bravo !', '{name} remporte Le Défi des Champions !'],
      paused: ['Petite pause, on revient vite !'],
      cancel: ['On saute cette question.'],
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
  roundEnd: 'neutral',
  out: 'neutral',
  final: 'excited',
  champion: 'clap',
  paused: 'neutral',
  cancel: 'neutral',
};

export const joinNames = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`);

/** Une réplique de l'animateur pour cet événement */
export function lineFor(host: HostId, ev: HostEvent, vars: { name?: string; names?: string[]; round?: number; answer?: string } = {}, rnd = Math.random) {
  const list = HOSTS[host].lines[ev];
  const t = list[Math.floor(rnd() * list.length)] ?? '';
  return t
    .replace('{name}', vars.name ?? '')
    .replace('{names}', joinNames(vars.names ?? []))
    .replace('{round}', String(vars.round ?? ''))
    .replace('{answer}', vars.answer ?? '');
}
