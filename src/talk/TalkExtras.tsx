import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Sheet } from './LiveKit';
import { ThrowGrid } from '../games/GameThrows';
import { useMoves } from '../games/gameSync';
import { awayEndsFromShare, awayEndsLocal, awayForShare, forgetSeat, useAbsences, useAwaySignal } from '../games/presence';

// Ce que les Talk Shows (Mic d'Or Thérapie, Micro Ouvert) partagent avec les jeux :
// - les absences des personnes sur scène (appel, mise à jour) : case « Absent », place gardée 2 min ;
// - la feuille « Lancer sur … » quand on touche quelqu'un sur scène.

type Media = {
  status: string;
  present: (id: string) => boolean | null;
  sendData: (topic: string, data: unknown) => void;
  subscribeData: (topic: string, cb: (data: unknown, from: string) => void) => () => void;
};

/**
 * Absences sur scène.
 * - hôte : repère qui s'absente (son téléphone prévient, ou il quitte la salle vidéo), le dit dans le chat,
 *   le fait descendre après 2 min, et envoie la liste des absents à tout le live (salle vidéo) ;
 * - personne sur scène : prévient l'hôte quand elle quitte l'app ;
 * Renvoie, pour chaque absent, l'heure (sur mon téléphone) où sa place sera perdue.
 */
export function useTalkAbsences({
  isHost,
  room,
  hostUid,
  media,
  people,
  onStage,
  say,
  remove,
}: {
  isHost: boolean;
  room: string | null;
  hostUid: string;
  media: Media;
  /** les personnes sur scène (pas l'hôte) */
  people: { id: string; name: string }[];
  /** je suis sur scène (pas l'hôte) */
  onStage: boolean;
  /** message dans le chat du live */
  say: (text: string) => void;
  /** l'hôte fait descendre quelqu'un de la scène */
  remove: (uid: string) => void;
}) {
  const absences = useAbsences({
    active: isHost && !!room,
    players: people.map((p) => ({ ...p, real: true })),
    present: media.status === 'on' ? (id) => media.present(id) ?? true : null,
    onAway: (p) => say(`📵 ${p.name} s’est absenté. Sa place l’attend 2 minutes.`),
    onBack: (p) => say(`✅ ${p.name} est de retour`),
    onGone: (p) => {
      say(`⏱️ ${p.name} n’est pas revenu à temps : il quitte la scène`);
      remove(p.id);
    },
  });
  // l'hôte reçoit « je pars / je reviens » du téléphone des personnes sur scène
  useMoves(isHost ? room : null, (m) => {
    if (typeof m.away === 'boolean') absences.flag(m.uid, m.away);
  });
  // moi, sur scène chez quelqu'un : je préviens l'hôte quand je quitte l'app
  useAwaySignal(isHost ? null : room, onStage);
  useEffect(
    () => () => {
      if (!isHost) forgetSeat();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // l'hôte envoie la liste des absents à tout le live (à chaque changement, puis toutes les 5 s pour ceux qui arrivent)
  const awayKey = Object.keys(absences.away).sort().join(',');
  const awayRef = useRef(absences.away);
  awayRef.current = absences.away;
  const mediaRef = useRef(media);
  mediaRef.current = media;
  useEffect(() => {
    if (!isHost || media.status !== 'on') return;
    const push = () => mediaRef.current.sendData('away', awayForShare(awayRef.current));
    push();
    const t = setInterval(push, 5000);
    return () => clearInterval(t);
  }, [isHost, media.status, awayKey]);

  // les autres : la liste reçue de l'hôte
  const [shared, setShared] = useState<Record<string, number>>({});
  useEffect(() => {
    if (isHost || media.status !== 'on') return;
    return mediaRef.current.subscribeData('away', (data, from) => {
      if (from !== hostUid || !data || typeof data !== 'object') return;
      setShared(awayEndsFromShare(data as Record<string, number>, Date.now()));
    });
  }, [isHost, media.status, hostUid]);

  return isHost ? awayEndsLocal(absences.away) : shared;
}

/** « Lancer sur Awa » : la grille d'objets (marteau, œuf, âne, couronne…), comme à la Table */
export function ThrowSheet({ target, onClose, onThrow, onGifts }: { target: { uid: string; name: string } | null; onClose: () => void; /** ouvre le tiroir des cadeaux pour cette personne */ onGifts?: (name: string) => void; onThrow: (uid: string, kind: string) => void }) {
  return (
    <Sheet open={!!target} onClose={onClose} title={target?.name ?? ''} subtitle="Sur scène">
      {target && onGifts && (
        <Pressable onPress={() => (onClose(), onGifts(target.name))} style={styles.gift} accessibilityRole="button">
          <Text style={styles.giftText}>🎁  Envoyer un cadeau</Text>
        </Pressable>
      )}
      {target && (
        <ThrowGrid
          name={target.name}
          onThrow={(kind) => {
            const t = target;
            onClose();
            // la feuille se ferme d'abord, puis l'objet vole (sinon il passe derrière la feuille)
            setTimeout(() => onThrow(t.uid, kind), 380);
          }}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gift: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)', backgroundColor: 'rgba(212,175,55,0.14)' },
  giftText: { color: '#F3D27A', fontSize: 15, fontWeight: '800' },
});
