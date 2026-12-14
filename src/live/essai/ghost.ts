import { createContext, useContext } from 'react';
import type { Fake } from './people';

// Quand je répète en spectateur, un animateur fictif fait tourner la vraie partie, hors de l'écran, sur mon téléphone.
// Tout ce qui se trouve dans ce contexte agit en son nom : sa salle, ses demandes, son pseudo ; jamais les miens.

export const GhostContext = createContext<Fake | null>(null);
/** L'animateur fictif au nom duquel cet écran agit ; null : c'est bien moi */
export const useGhost = () => useContext(GhostContext);
