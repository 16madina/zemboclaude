import { useSyncExternalStore } from 'react';
import { STORE } from '../../lib/edition';

// « Répétition » : les vrais écrans de live, avec un public fictif. Personne ne te voit et rien n'est envoyé.
// Quand elle est allumée, tout ce qui concerne MES lives passe par la mémoire du téléphone (voir ../db.ts).

let on = false;
const subs = new Set<() => void>();
export const essaiOn = () => on;
export function setEssai(v: boolean) {
  // pas de public fictif dans la version des magasins
  on = v && !STORE;
  subs.forEach((f) => f());
}
const sub = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
/** Dans la répétition, je suis l'hôte, ou je regarde (et je demande à monter) */
export type EssaiRole = 'host' | 'viewer';
let role: EssaiRole = 'host';
export function setEssaiRole(r: EssaiRole) {
  role = r;
  subs.forEach((f) => f());
}
export const useEssaiRole = () => useSyncExternalStore(sub, () => role);
export const useEssai = () => useSyncExternalStore(sub, essaiOn);
