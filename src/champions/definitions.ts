// Banque de définitions du Face-à-face : 4 indices, du plus difficile (4 points) au plus facile (1 point).
// Chaque fait est vérifié ; en cas de doute, la définition n'est pas ajoutée.
// Le moteur juge la réponse (answer.ts) ; l'animateur ne fait que l'annoncer.

import type { Category, Difficulty } from './questionBank';

export type Definition = {
  /** stable, unique, ex. 'def-001' */
  id: string;
  category: Category;
  difficulty: Difficulty;
  /** réponse officielle, telle qu'affichée */
  answer: string;
  /** autres façons acceptées de dire la bonne réponse */
  accept: string[];
  /** 4 indices, du plus difficile au plus facile */
  clues: [string, string, string, string];
  /** courte anecdote dite après la réponse */
  fact?: string;
};

export const DEFINITIONS: Definition[] = [
  {
    id: 'def-001',
    category: 'histoire',
    difficulty: 2,
    answer: 'Le Titanic',
    accept: ['titanic', 'rms titanic'],
    clues: [
      'Je suis une réalisation emblématique du début du XXe siècle.',
      'J’étais considéré comme une prouesse technique et un symbole de luxe.',
      'Mon premier voyage devait se terminer à New York.',
      'J’ai sombré dans l’Atlantique en avril 1912.',
    ],
    fact: 'Le paquebot avait quitté Southampton le 10 avril 1912.',
  },
  {
    id: 'def-002',
    category: 'musique',
    difficulty: 1,
    answer: 'Le saxophone',
    accept: ['saxophone', 'sax', 'saxo'],
    clues: [
      'Mon inventeur m’a fait breveter à Paris en 1846.',
      'Je suis fait de métal, mais j’appartiens à la famille des bois.',
      'On me retrouve dans les fanfares, les orchestres et le jazz.',
      'Je porte le nom de mon inventeur belge, Adolphe Sax.',
    ],
    fact: 'Si je suis un « bois », c’est parce que le son naît d’une anche, comme pour la clarinette.',
  },
  {
    id: 'def-003',
    category: 'geo',
    difficulty: 2,
    answer: 'Le Kilimandjaro',
    accept: ['kilimandjaro', 'kilimanjaro', 'mont kilimandjaro', 'mont kilimanjaro'],
    clues: [
      'Je suis un volcan formé de trois cônes : Kibo, Mawenzi et Shira.',
      'Hans Meyer et Ludwig Purtscheller ont atteint mon sommet en 1889.',
      'Je me trouve en Tanzanie, près de la frontière avec le Kenya.',
      'Je suis la plus haute montagne d’Afrique.',
    ],
    fact: 'Mon point culminant, le pic Uhuru, s’élève à 5 895 mètres.',
  },
  {
    id: 'def-004',
    category: 'afrique',
    difficulty: 1,
    answer: 'Nelson Mandela',
    accept: ['mandela', 'madiba', 'nelson mandela'],
    clues: [
      'Je suis né en 1918 dans le village de Mvezo.',
      'On m’appelait aussi Madiba, du nom de mon clan.',
      'J’ai passé 27 ans en prison, notamment sur l’île de Robben Island.',
      'Prix Nobel de la paix en 1993, je suis devenu le premier président noir de l’Afrique du Sud.',
    ],
  },
  {
    id: 'def-005',
    category: 'culture',
    difficulty: 1,
    answer: 'La tour Eiffel',
    accept: ['tour eiffel'],
    clues: [
      'On m’a construite pour l’Exposition universelle de 1889.',
      'Des artistes ont publié une protestation contre moi avant même la fin de ma construction.',
      'Je mesure environ 330 mètres et je suis faite de fer puddlé.',
      'Je porte le nom de l’ingénieur Gustave Eiffel et je domine Paris.',
    ],
  },
  {
    id: 'def-006',
    category: 'geo',
    difficulty: 1,
    answer: 'Le Nil',
    accept: ['nil', 'fleuve nil'],
    clues: [
      'Ma crue annuelle rythmait l’agriculture d’une grande civilisation antique.',
      'Je suis formé de deux branches, l’une blanche et l’autre bleue, qui se rejoignent à Khartoum.',
      'Je me jette dans la mer Méditerranée par un grand delta.',
      'Je traverse l’Égypte et je suis souvent présenté comme le plus long fleuve d’Afrique.',
    ],
  },
  {
    id: 'def-007',
    category: 'afrique',
    difficulty: 3,
    answer: 'Soundiata Keïta',
    accept: ['soundiata', 'sundiata', 'soundiata keita', 'sundiata keita', 'soundjata', 'soundjata keita'],
    clues: [
      'Mon histoire est racontée de génération en génération par les griots.',
      'Enfant, je ne pouvais pas marcher, puis je me suis levé en m’appuyant sur une barre de fer.',
      'J’ai remporté la bataille de Kirina, vers 1235.',
      'Je suis le fondateur de l’Empire du Mali.',
    ],
  },
  {
    id: 'def-008',
    category: 'histoire',
    difficulty: 2,
    answer: 'La pyramide de Khéops',
    accept: ['kheops', 'pyramide de kheops', 'grande pyramide', 'grande pyramide de gizeh', 'pyramide de gizeh'],
    clues: [
      'Je suis restée le plus haut monument construit par l’homme pendant plus de 3 800 ans.',
      'On m’a bâtie pour un pharaon de la IVe dynastie.',
      'Je suis la seule des Sept Merveilles du monde antique encore debout.',
      'Je me dresse sur le plateau de Gizeh, en Égypte.',
    ],
  },
  {
    id: 'def-009',
    category: 'sciences',
    difficulty: 1,
    answer: 'Le baobab',
    accept: ['baobab', 'baobabs'],
    clues: [
      'Mon tronc peut stocker des milliers de litres d’eau.',
      'Mon fruit, riche en vitamine C, est parfois appelé « pain de singe ».',
      'Je suis l’un des emblèmes du Sénégal et de Madagascar.',
      'On me surnomme l’« arbre à l’envers », car mes branches ressemblent à des racines.',
    ],
  },
  {
    id: 'def-010',
    category: 'culture',
    difficulty: 1,
    answer: 'Le Petit Prince',
    accept: ['petit prince'],
    clues: [
      'Mon histoire a été publiée pour la première fois en 1943, à New York.',
      'Je rencontre un renard qui me demande de l’apprivoiser.',
      'Je viens de l’astéroïde B 612, où j’ai laissé une rose.',
      'Je suis le héros du livre le plus célèbre d’Antoine de Saint-Exupéry.',
    ],
  },
  {
    id: 'def-011',
    category: 'sport',
    difficulty: 1,
    answer: 'Usain Bolt',
    accept: ['bolt', 'usain bolt'],
    clues: [
      'Je suis né en 1986 à Sherwood Content, en Jamaïque.',
      'Mon geste de victoire imite un éclair.',
      'J’ai remporté huit titres olympiques en sprint.',
      'Je détiens depuis 2009 le record du monde du 100 mètres, en 9 secondes 58.',
    ],
  },
  {
    id: 'def-012',
    category: 'culture',
    difficulty: 2,
    answer: 'La Joconde',
    accept: ['joconde', 'mona lisa', 'la gioconda', 'gioconda'],
    clues: [
      'J’ai été volée en 1911, puis retrouvée deux ans plus tard à Florence.',
      'Mon peintre est mort en France, à Amboise.',
      'Je suis exposée au musée du Louvre, derrière une vitre protectrice.',
      'Mon célèbre sourire a été peint par Léonard de Vinci.',
    ],
  },
];
