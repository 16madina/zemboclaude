// Les ordres que le jeu (téléphone de l'hôte, ou l'agent IA) envoie à l'animateur 3D.
// Ils voyagent dans la salle LiveKit sur le sujet « zembo-host » (messages de données), en JSON.
// L'animateur n'invente rien : il dit ce qu'on lui donne et fait les gestes demandés.

export const HOST_TOPIC = 'zembo-host';

export type HostId = 'deena' | 'yves';
export type Mood = 'neutral' | 'happy' | 'sad' | 'surprised' | 'excited';
export type Gesture = 'wave' | 'yes' | 'no' | 'thumbs_up' | 'clap' | 'jump' | 'point';

export type HostCommand =
  /** entrée sur scène : il arrive du côté, marche jusqu'au centre, s'arrête, regarde la caméra et salue */
  | { type: 'enter' }
  /** marcher jusqu'à une position du plateau (-1 = gauche, 0 = centre, 1 = vers les candidats) */
  | { type: 'walk_to'; x: number }
  /** dire une réplique (les répliques s'enchaînent dans l'ordre) */
  | { type: 'say'; text: string; mood?: Mood; gesture?: Gesture }
  /** lire une question : peut être coupée net par un buzz */
  | { type: 'read'; text: string }
  /** un candidat a buzzé : se taire immédiatement (la file des répliques est vidée) et se tourner vers lui */
  | { type: 'stop'; seat?: number }
  /** regarder un candidat (0 à 3, colonne de droite) ou la caméra (null) */
  | { type: 'look_at'; seat: number | null }
  | { type: 'gesture'; name: Gesture }
  | { type: 'react'; mood: Mood }
  /** victoire : il célèbre le champion */
  | { type: 'celebrate' };

export function parseCommand(raw: unknown): HostCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as { type?: unknown };
  const types = ['enter', 'walk_to', 'say', 'read', 'stop', 'look_at', 'gesture', 'react', 'celebrate'];
  return typeof c.type === 'string' && types.includes(c.type) ? (raw as HostCommand) : null;
}
