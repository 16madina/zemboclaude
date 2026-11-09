import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp } from 'firebase/firestore';
import { colors } from '../theme';
import { db } from '../lib/firebase';
import { hx } from '../live/quiet';
import { Avatar } from '../lib/profiles';
import { THROWS } from '../table/data';
import { FLIGHT, ThrowFx, buzz, throwImage } from '../table/ThrowFx';

// Les lancers de la Zembo Table (œuf, tomate, cœur, couronne…) dans les jeux (Lettres d'Or, Mot d'Or) :
// un bouton à côté du champ de message ouvre la feuille : on choisit un joueur, puis l'objet.
// L'objet vole jusqu'à la caméra du joueur, chez tout le monde (lives/{salle}/throws, comme à la Table),
// et le téléphone de la personne touchée vibre. Sans live (Solo), le lancer reste sur mon écran.

export type GameThrow = { id: string; to: string; kind: string; from: string };
export type ThrowTarget = { id: string; uid: string; name: string; photo: number | string; real?: boolean };

export function useGameThrows(room: string | null, myUid: string, pseudo: string | undefined) {
  const [events, setEvents] = useState<GameThrow[]>([]);
  const seen = useRef(new Set<string>());
  const openedAt = useRef(Date.now());
  const last = useRef(0);

  const show = (e: GameThrow) => {
    setEvents((l) => [...l.slice(-6), e]);
    setTimeout(() => setEvents((l) => l.filter((x) => x.id !== e.id)), 3000);
    if (e.to === myUid) setTimeout(() => buzz(e.kind), FLIGHT);
  };

  useEffect(() => {
    if (!room) return;
    openedAt.current = Date.now();
    return onSnapshot(
      query(collection(db, 'lives', room, 'throws'), orderBy('createdAt', 'desc'), limit(8)),
      (snap) => {
        for (const d of [...snap.docs].reverse()) {
          if (seen.current.has(d.id)) continue;
          seen.current.add(d.id);
          const t = d.data() as { to?: string; kind?: string; pseudo?: string; createdAt?: Timestamp };
          const at = t.createdAt instanceof Timestamp ? t.createdAt.toMillis() : Date.now();
          if (at < openedAt.current - 2000 || !t.to || !t.kind) continue; // les anciens lancers ne rejouent pas
          show({ id: d.id, to: t.to, kind: t.kind, from: t.pseudo || 'Quelqu’un' });
        }
      },
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  /** Lancer un objet sur un joueur (uid, ou identifiant d'un joueur IA) : un lancer toutes les 2 secondes au plus */
  const throwAt = (to: string, kind: string) => {
    if (Date.now() - last.current < 2000) return false;
    last.current = Date.now();
    void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (!room || !pseudo) {
      show({ id: `local-${Date.now()}`, to, kind, from: 'Toi' });
      return true;
    }
    addDoc(collection(db, 'lives', room, 'throws'), { uid: myUid, pseudo, to, kind, createdAt: serverTimestamp() }).catch(() => {});
    return true;
  };

  return { events, throwAt };
}

/** Les objets en vol, du bas de l'écran jusqu'à la caméra du joueur visé */
export function GameThrowLayer({ events, posOf, from }: { events: GameThrow[]; posOf: (uid: string) => { x: number; y: number } | null; from: { x: number; y: number } }) {
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 45 }]} pointerEvents="none">
      {events.map((e) => {
        const to = posOf(e.to);
        return to ? <ThrowFx key={e.id} kind={e.kind} from={from} to={to} size={70} /> : null;
      })}
    </View>
  );
}

/** La feuille : choisir un joueur, puis l'objet à lui lancer */
export function ThrowPicker({
  open,
  onClose,
  targets,
  onThrow,
  gold,
}: {
  open: boolean;
  onClose: () => void;
  targets: ThrowTarget[];
  onThrow: (uid: string, kind: string) => void;
  gold: string;
}) {
  const insets = useSafeAreaInsets();
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    if (open) setPick((p) => (p && targets.some((t) => t.uid === p) ? p : (targets[0]?.uid ?? null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const target = targets.find((t) => t.uid === pick);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          <Text style={styles.title}>Lancer sur un joueur</Text>
          {targets.length === 0 ? (
            <Text style={styles.empty}>Personne sur scène pour l’instant.</Text>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 6 }}>
                {targets.map((t) => {
                  const on = t.uid === pick;
                  return (
                    <Pressable key={t.uid} onPress={() => setPick(t.uid)} style={{ alignItems: 'center', width: 64 }}>
                      <View style={[styles.face, { borderColor: on ? gold : 'rgba(255,255,255,0.2)' }]}>
                        {t.real ? <Avatar uid={t.uid} name={t.name} size={52} /> : <Image source={t.photo} style={{ width: 52, height: 52 }} contentFit="cover" />}
                      </View>
                      <Text style={[styles.name, on && { color: gold }]} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <Text style={styles.sub}>{target ? `Lancer sur ${target.name}` : 'Choisis un joueur'}</Text>
              <View style={styles.grid}>
                {THROWS.map((k) => (
                  <Pressable
                    key={k.kind}
                    disabled={!target}
                    onPress={() => {
                      if (!target) return;
                      onClose();
                      setTimeout(() => onThrow(target.uid, k.kind), 250);
                    }}
                    style={({ pressed }) => [styles.btn, pressed && { opacity: 0.6 }, !target && { opacity: 0.4 }]}
                  >
                    <Image source={throwImage(k.kind)} style={styles.img} contentFit="contain" />
                    <Text style={styles.label}>{k.label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 16 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 12, marginBottom: 6 },
  sub: { color: colors.textDim, fontSize: 13, fontWeight: '700', marginTop: 8, marginBottom: 6 },
  empty: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginVertical: 24 },
  face: { width: 58, height: 58, borderRadius: 29, borderWidth: 2.5, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.text, fontSize: 11.5, fontWeight: '800', marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  btn: { width: '22%', alignItems: 'center', paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  img: { width: 46, height: 46 },
  label: { color: colors.text, fontSize: 11.5, fontWeight: '800', marginTop: 4 },
});
