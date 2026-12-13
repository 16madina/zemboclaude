import { useEffect, useRef, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

// « Inviter à monter » : l'hôte appelle une personne qui regarde son live (lives/{salle}/calls/{uid}).
// Elle accepte (elle envoie alors une demande normale, que l'hôte accepte automatiquement) ou refuse (elle efface l'appel).
// Sans réponse, l'appel disparaît au bout d'une minute. Le temps se compte sur chaque téléphone, depuis l'arrivée de l'appel.

export const CALL_MS = 60_000;
const at = (room: string, uid: string) => doc(db, 'lives', room, 'calls', uid);

/** Côté hôte : qui j'ai appelé. `onRefused` : la personne a dit non */
export function useHostCalls(room: string | null, active: boolean, onRefused: (name: string) => void) {
  const [called, setCalled] = useState<ReadonlyMap<string, string>>(new Map());
  const list = useRef(new Map<string, { name: string; sent: boolean; timer: ReturnType<typeof setTimeout> }>());
  const refused = useRef(onRefused);
  useEffect(() => {
    refused.current = onRefused;
  });
  const show = () => setCalled(new Map([...list.current].map(([u, c]) => [u, c.name])));
  const forget = (uid: string) => {
    clearTimeout(list.current.get(uid)?.timer);
    if (list.current.delete(uid)) show();
  };

  useEffect(() => {
    if (!room || !active) return;
    const mine = list.current;
    // les appels d'un live d'avant ne comptent plus
    getDocs(collection(db, 'lives', room, 'calls'))
      .then((s) => s.docs.forEach((d) => !mine.has(d.id) && void deleteDoc(d.ref).catch(() => {})))
      .catch(() => {});
    const off = onSnapshot(
      collection(db, 'lives', room, 'calls'),
      (s) =>
        s.docChanges().forEach((c) => {
          const call = c.type === 'removed' ? mine.get(c.doc.id) : undefined;
          // effacé par la personne (pas un envoi refusé par la base)
          if (!call?.sent) return;
          forget(c.doc.id);
          refused.current(call.name);
        }),
      () => {},
    );
    return () => {
      off();
      mine.forEach((c, uid) => {
        clearTimeout(c.timer);
        void deleteDoc(at(room, uid)).catch(() => {});
      });
      mine.clear();
      setCalled(new Map());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, active]);

  /** L'appel est fini (accepté, annulé, ou la minute est passée) */
  const endCall = (uid: string) => {
    forget(uid);
    if (room) void deleteDoc(at(room, uid)).catch(() => {});
  };
  const call = async (uid: string, name: string) => {
    if (!room) return;
    clearTimeout(list.current.get(uid)?.timer);
    list.current.set(uid, { name, sent: false, timer: setTimeout(() => endCall(uid), CALL_MS) });
    show();
    await setDoc(at(room, uid), { createdAt: serverTimestamp() }).catch((e) => {
      forget(uid);
      throw e;
    });
    const c = list.current.get(uid);
    if (c) c.sent = true;
  };
  return { called, call, endCall };
}

/** Côté spectateur : l'hôte m'appelle ; `left` : secondes pour répondre, 0 s'il n'y a pas d'appel */
export function useMyCall(room: string | null, me: string, active: boolean) {
  const [from, setFrom] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!room || !me || !active) return;
    const off = onSnapshot(
      at(room, me),
      (s) => {
        const t = s.exists() ? Date.now() : 0;
        setNow(t);
        setFrom((f) => (t && f ? f : t));
      },
      () => setFrom(0),
    );
    return () => {
      off();
      setFrom(0);
    };
  }, [room, me, active]);
  useEffect(() => {
    if (!from) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [from]);
  const left = from ? Math.max(0, Math.ceil((from + CALL_MS - now) / 1000)) : 0;
  return {
    left,
    /** la fenêtre se ferme tout de suite ; l'hôte efface l'appel quand il m'a fait monter */
    accepted: () => setFrom(0),
    refuse: async () => {
      setFrom(0);
      if (room) await deleteDoc(at(room, me));
    },
  };
}
