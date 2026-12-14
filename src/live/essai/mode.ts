import { useSyncExternalStore } from 'react';

// « Répétition » : les vrais écrans de live, avec un public fictif. Personne ne te voit et rien n'est envoyé.
// Quand elle est allumée, tout ce qui concerne MES lives passe par la mémoire du téléphone (voir ../db.ts).

let on = false;
const subs = new Set<() => void>();
export const essaiOn = () => on;
export function setEssai(v: boolean) {
  on = v;
  subs.forEach((f) => f());
}
const sub = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const useEssai = () => useSyncExternalStore(sub, essaiOn);
