import { useEffect, useRef, useState } from 'react';
import { Timestamp, doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { goneIds } from './chatText';

// Les commentaires d'un live, vus par celui qui regarde : ma sourdine éventuelle (lives/{salle}/silenced/{uid}, posée par le
// serveur : voir mod/), et les commentaires effacés, à retirer des copies gardées par les jeux.

const untilOf = (d: Record<string, unknown> | undefined) => (d?.until instanceof Timestamp ? d.until.toMillis() : 0);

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
