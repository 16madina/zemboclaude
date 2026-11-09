// Le buzzer du Défi des Champions, arbitré par le serveur.
//
// À chaque question (et à chaque nouvelle tentative après une mauvaise réponse), l'hôte ouvre une « clé de buzz ».
// Buzzer = créer le document lives/{salle}/buzz/{clé}. Firestore n'accepte qu'UNE création par document :
// le premier buzz reçu par le serveur gagne, les suivants sont refusés (même à quelques millisecondes près).
// Les règles du serveur vérifient aussi : candidat sur scène, clé ouverte en ce moment, candidat pas bloqué.
// L'heure du buzz est celle du serveur (request.time) : chaque buzz reste enregistré pour vérifier après coup.
//
// Départage : le premier buzz qui arrive au serveur l'emporte. Pas de compensation de latence
// (un téléphone ne peut pas prouver l'heure à laquelle il a buzzé sans pouvoir tricher).

import { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

export type BuzzResult = 'won' | 'late' | 'closed' | 'error';

/** Le candidat buzze ; « late » : quelqu'un a été plus rapide (ou les buzzers sont fermés) */
export async function sendBuzz(room: string, key: string, uid: string): Promise<BuzzResult> {
  try {
    await setDoc(doc(db, 'lives', room, 'buzz', key), { uid, at: serverTimestamp() });
    return 'won';
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    // refusé : le document existe déjà (quelqu'un a buzzé avant) ou la clé n'est plus ouverte
    if (code === 'permission-denied') return 'late';
    return 'error';
  }
}

/** L'hôte écoute la clé ouverte : il apprend qui le serveur a désigné (et à quelle heure serveur) */
export function useBuzzWinner(room: string | null, key: string | null, onWinner: (uid: string, at: number) => void) {
  const cb = useRef(onWinner);
  useEffect(() => {
    cb.current = onWinner;
  });
  useEffect(() => {
    if (!room || !key) return;
    return onSnapshot(
      doc(db, 'lives', room, 'buzz', key),
      (snap) => {
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        const d = snap.data();
        const at = d.at instanceof Timestamp ? d.at.toMillis() : Date.now();
        if (typeof d.uid === 'string') cb.current(d.uid, at);
      },
      () => {},
    );
  }, [room, key]);
}

/** Côté candidat : un seul appui compte (anti double-clic), et on sait si on a eu la main */
export function useBuzzButton(room: string | null, key: string | null, uid: string) {
  const [state, setState] = useState<'idle' | 'sending' | BuzzResult>('idle');
  const sentFor = useRef<string | null>(null);
  useEffect(() => {
    setState('idle');
  }, [key]);
  const press = async () => {
    if (!room || !key || !uid || sentFor.current === key) return state;
    sentFor.current = key;
    setState('sending');
    const r = await sendBuzz(room, key, uid);
    setState(r);
    return r;
  };
  return { state, press, canPress: !!key && sentFor.current !== key };
}
