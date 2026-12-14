import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { collection, doc, setDoc, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp } from '../live/db';
import { colors } from '../theme';
import { db } from '../lib/firebase';
import { hx } from '../live/quiet';
import { Avatar } from '../lib/profiles';
import { THROWS } from '../table/data';
import { FLIGHT, ThrowFx, buzz, throwImage } from '../table/ThrowFx';

// Les lancers de la Zembo Table (œuf, tomate, âne, couronne…) dans les jeux (Lettres d'Or, Mot d'Or),
// comme à la Table : on touche la caméra d'un joueur, sa fiche propose « Lancer sur … » (le bouton 🍅 à côté
// du champ de message ouvre la même chose avec le choix du joueur).
// L'objet vole jusqu'à la caméra du joueur chez moi tout de suite, et chez tout le monde via
// lives/{salle}/throws ; le téléphone de la personne touchée vibre. Sans live (Solo), il reste sur mon écran.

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
    // chez moi, l'objet part tout de suite (sans attendre le serveur) ; le serveur le montre aux autres
    if (!room || !pseudo) {
      show({ id: `local-${Date.now()}`, to, kind, from: 'Toi' });
      return true;
    }
    const ref = doc(collection(db, 'lives', room, 'throws'));
    seen.current.add(ref.id);
    show({ id: ref.id, to, kind, from: pseudo });
    setDoc(ref, { uid: myUid, pseudo, to, kind, createdAt: serverTimestamp() }).catch(() => {});
    return true;
  };

  return { events, throwAt };
}

type Tile = React.ComponentRef<typeof View>;

/** Les objets en vol, du bas de l'écran jusqu'à la caméra du joueur visé.
 *  tileOf(uid) : la case (caméra) du joueur ; on la mesure à l'écran au moment du lancer. */
export function GameThrowLayer({ events, tileOf }: { events: GameThrow[]; tileOf: (uid: string) => Tile | null | undefined }) {
  const layer = useRef<Tile>(null);
  return (
    <View ref={layer} style={[StyleSheet.absoluteFill, { zIndex: 45, elevation: 45 }]} pointerEvents="none">
      {events.map((e) => (
        <Flight key={e.id} e={e} layer={layer} tile={tileOf(e.to)} />
      ))}
    </View>
  );
}

function Flight({ e, layer, tile }: { e: GameThrow; layer: React.RefObject<Tile | null>; tile: Tile | null | undefined }) {
  const [path, setPath] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  useEffect(() => {
    const L = layer.current;
    if (!L || !tile) return;
    L.measureInWindow((lx, ly, lw, lh) => {
      tile.measureInWindow((tx, ty, tw, th) => {
        if (!tw || !th) return;
        // comme à la Table : l'objet part du bas, au milieu, et vise le visage (haut de la caméra)
        setPath({ from: { x: lw / 2, y: lh - 170 }, to: { x: tx - lx + tw / 2, y: ty - ly + Math.min(th, 160) * 0.4 } });
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return path ? <ThrowFx kind={e.kind} from={path.from} to={path.to} size={70} /> : null;
}

/** Le menu d'objets d'une fiche joueur : « Lancer sur Awa », comme à la Table */
export function ThrowGrid({ name, onThrow, bare }: { name: string; onThrow: (kind: string) => void; /** sans le titre */ bare?: boolean }) {
  return (
    <>
      {!bare && <Text style={styles.gridTitle}>Lancer sur {name}</Text>}
      <View style={styles.grid}>
        {THROWS.map((k) => (
          <Pressable key={k.kind} onPress={() => onThrow(k.kind)} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.6 }]}>
            <Image source={throwImage(k.kind)} style={styles.img} contentFit="contain" />
            <Text style={styles.label}>{k.label}</Text>
          </Pressable>
        ))}
      </View>
    </>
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
                      setTimeout(() => onThrow(target.uid, k.kind), 380);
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
  gridTitle: { color: colors.textDim, fontSize: 12, fontWeight: '800', letterSpacing: 0.5, marginTop: 14, marginBottom: 8 },
  sub: { color: colors.textDim, fontSize: 13, fontWeight: '700', marginTop: 8, marginBottom: 6 },
  empty: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginVertical: 24 },
  face: { width: 58, height: 58, borderRadius: 29, borderWidth: 2.5, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.text, fontSize: 11.5, fontWeight: '800', marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  btn: { width: '22%', alignItems: 'center', paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  img: { width: 46, height: 46 },
  label: { color: colors.text, fontSize: 11.5, fontWeight: '800', marginTop: 4 },
});
