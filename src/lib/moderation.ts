import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';

// Filtre automatique des insultes : le même fichier sert à l'app et au serveur (functions/moderation.js).
// L'app masque avant l'envoi (••••) ; le serveur revérifie et compte les récidives.

type Shared = {
  scan: (text: string) => { text: string; hits: number };
  badName: (name: string) => boolean;
  setExtraWords: (words: string[]) => void;
  dropLinks: (text: string) => { text: string; links: number };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const shared = require('../../functions/moderation') as Shared;

export const scan = shared.scan;
/** Un commentaire de live contient-il un lien (hors site Zembo) ? */
export const hasLink = (text: string) => shared.dropLinks(text).links > 0;
/** Pseudo, prénom ou nom inapproprié ? */
export const badName = shared.badName;

// textes déjà filtrés à l'écran (texte masqué → nombre de mots masqués), pour le dire au serveur à l'envoi
const recent = new Map<string, number>();

/** Masque les insultes d'un texte avant de l'afficher et de l'envoyer */
export function filterText(raw: string) {
  const r = scan(raw);
  if (r.hits) {
    recent.set(r.text, r.hits);
    if (recent.size > 30) recent.delete(recent.keys().next().value as string);
  }
  return r.text;
}

/** Texte à enregistrer + nombre de mots masqués (le serveur s'en sert pour repérer les récidives) */
export function prepare(raw: string) {
  const r = scan(raw);
  return { text: r.text, filtered: r.hits || recent.get(raw) || 0 };
}

/** Mots ajoutés par l'administration (config/moderation.words), suivis tant qu'on est connecté */
export function watchExtraWords() {
  return onSnapshot(
    doc(db, 'config', 'moderation'),
    (s) => shared.setExtraWords((s.data()?.words as string[]) ?? []),
    () => {},
  );
}
