import { useEffect, useMemo } from 'react';
import { doc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { makeTally, type Tally } from './tally';

/**
 * Mes likes et mes partages dans ce live (onAir/{salle}/reacts/{moi}). Le serveur les additionne à la fin, pour le bilan
 * de l'hôte, puis efface le détail : personne ne voit qui a aimé ou partagé.
 */
export function useReacts(room: string | null) {
  const tally = useMemo(() => {
    const uid = auth.currentUser?.uid;
    const ref = room && uid ? doc(db, 'onAir', room, 'reacts', uid) : null;
    return makeTally(async ({ likes, shares }: Tally) => {
      if (!ref) return;
      const more = { likes: increment(likes), shares: increment(shares) };
      // la première fois, la fiche n'existe pas encore
      await updateDoc(ref, more).catch(() => setDoc(ref, { likes, shares, createdAt: serverTimestamp() }));
    });
  }, [room]);
  useEffect(() => () => tally.flush(), [tally]);
  return tally;
}
