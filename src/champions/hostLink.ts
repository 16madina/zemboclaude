// Le lien entre le jeu (téléphone de l'hôte) et l'animateur 3D du plateau (avatar/ : rendu sur un serveur,
// diffusé dans le live comme le participant « animateur »).
// Les ordres partent sur le sujet LiveKit « zembo-host » ; le format est décrit dans avatar/src/protocol.ts.

import type { Mood } from './engine';

export const HOST_TOPIC = 'zembo-host';
/** identité LiveKit du plateau 3D dans la salle du live */
export const AVATAR_ID = 'animateur';

export type HostCmd =
  | { type: 'enter' }
  | {
      type: 'say';
      text: string;
      mood?: 'neutral' | 'happy' | 'sad' | 'surprised' | 'excited';
      gesture?: 'wave' | 'yes' | 'no' | 'thumbs_up' | 'clap' | 'jump' | 'point';
    }
  | { type: 'read'; text: string }
  | { type: 'stop'; seat?: number }
  | { type: 'look_at'; seat: number | null }
  | { type: 'react'; mood: 'neutral' | 'happy' | 'sad' | 'surprised' | 'excited' }
  | { type: 'celebrate' };

/** une réplique du jeu → l'ordre « dire » avec le geste qui va avec */
export function sayCmd(text: string, mood: Mood): HostCmd {
  switch (mood) {
    case 'happy':
      return { type: 'say', text, mood: 'happy', gesture: 'thumbs_up' };
    case 'sad':
      return { type: 'say', text, mood: 'sad' };
    case 'excited':
      return { type: 'say', text, mood: 'excited', gesture: 'wave' };
    case 'clap':
      return { type: 'say', text, mood: 'happy', gesture: 'clap' };
    case 'point':
      return { type: 'say', text, gesture: 'point' };
    default:
      return { type: 'say', text };
  }
}
