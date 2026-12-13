import { useEffect, useRef, useState } from 'react';
import { Timestamp, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { goneIds } from './chatText';

// Les outils de l'hôte sur les commentaires de son live, valables dans tous les formats :
// - supprimer un commentaire : il disparaît chez tout le monde ;
// - sourdine (lives/{salle}/silenced/{uid}) : la personne regarde toujours, mais ne peut plus écrire jusqu'à `until`.
// Les règles Firebase vérifient la même chose ; le serveur pose aussi des sourdines de 5 minutes contre le spam.

/** Jusqu'à la fin du live (aucun live ne dure une journée ; tout est effacé à la fin) */
export const WHOLE_LIVE = 24 * 60;

export const deleteLiveMessage = (room: string, id: string) => deleteDoc(doc(db, 'onAir', room, 'chat', id));

export const silence = (room: string, uid: string, pseudo: string, minutes: number) =>
  setDoc(doc(db, 'lives', room, 'silenced', uid), {
    pseudo: pseudo.slice(0, 40),
    until: Timestamp.fromMillis(Date.now() + minutes * 60_000),
    createdAt: serverTimestamp(),
  });
export const unsilence = (room: string, uid: string) => deleteDoc(doc(db, 'lives', room, 'silenced', uid));

const untilOf = (d: Record<string, unknown> | undefined) => (d?.until instanceof Timestamp ? d.until.toMillis() : 0);

/** L'hôte : qui est en sourdine, et jusqu'à quand (à comparer avec l'heure au moment où on s'en sert) */
export function useSilenced(room: string | null | undefined, isHost: boolean): ReadonlyMap<string, number> {
  const [list, setList] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    if (!room || !isHost) return;
    return onSnapshot(
      collection(db, 'lives', room, 'silenced'),
      (s) => setList(new Map(s.docs.map((d) => [d.id, untilOf(d.data())]))),
      () => {},
    );
  }, [room, isHost]);
  return list;
}

/** Suis-je en sourdine dans ce live ? L'heure de fin, ou 0 */
export function useMySilence(room: string | null | undefined, off = false): number {
  const uid = auth.currentUser?.uid;
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (!room || !uid || off) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = onSnapshot(
      doc(db, 'lives', room, 'silenced', uid),
      (s) => {
        clearTimeout(t);
        const end = untilOf(s.data());
        const left = end - Date.now();
        setUntil(left > 0 ? end : 0);
        if (left > 0) t = setTimeout(() => setUntil(0), Math.min(left + 1000, 2 ** 31 - 1));
      },
      () => {},
    );
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [room, uid, off]);
  return room && !off ? until : 0;
}
/** Les jeux gardent leur propre copie des commentaires : `drop` en retire ceux que l'hôte a effacés */
export function useGone(feed: { id: string; at: number }[], drop: (ids: string[]) => void) {
  const before = useRef<{ id: string; at: number }[]>([]);
  const cb = useRef(drop);
  useEffect(() => {
    cb.current = drop;
  });
  useEffect(() => {
    const gone = goneIds(before.current, feed);
    before.current = feed;
    if (gone.length) cb.current(gone);
  }, [feed]);
}
