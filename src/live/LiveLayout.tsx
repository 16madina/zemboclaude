import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { tap } from '../talk/LiveKit';

// La disposition du live, choisie par l'hôte (bouton Invités) et envoyée à tout le monde (sujet LAYOUT_TOPIC).
// Dès qu'une disposition est choisie, ses cases apparaissent, même vides : les spectateurs touchent une case pour
// demander à monter. Jusqu'à 6 personnes montent avec l'hôte.
// « Agrandir » (big) : un invité prend la grande place de l'hôte.

export const MAX_GUESTS = 6;
export type LayoutId = 'solo' | 'side' | 'top' | 'duo' | 'grid4' | 'grid6';
export type LiveLayout = { id: LayoutId; big: string };
export const DEFAULT_LAYOUT: LiveLayout = { id: 'solo', big: '' };
export const LAYOUT_TOPIC = 'zembo-layout';

/** `seats` : nombre de cases à côté de l'hôte */
export const LAYOUTS: { id: LayoutId; name: string; seats: number }[] = [
  { id: 'solo', name: 'Moi en grand', seats: 0 },
  { id: 'side', name: 'Latéral droit', seats: 6 },
  { id: 'top', name: 'Moi en haut', seats: 6 },
  { id: 'duo', name: 'Face à face', seats: 1 },
  { id: 'grid4', name: 'Grille de 4', seats: 3 },
  { id: 'grid6', name: 'Grille de 6', seats: 5 },
];
/** Hauteur des cadres, par rapport à la largeur de l'écran : choisie pour laisser une vraie place aux commentaires */
export const FRAME_RATIO: Record<LayoutId, number> = { solo: 0, side: 0, top: 0.94, duo: 0.85, grid4: 0.96, grid6: 0.92 };
export const seatsOf = (id: LayoutId) => LAYOUTS.find((l) => l.id === id)!.seats;

/** Réglage reçu d'un autre téléphone : on n'accepte que ce qu'on connaît */
export function readLayout(data: unknown): LiveLayout | null {
  const d = data as Partial<LiveLayout> | null;
  if (!d || typeof d !== 'object' || !LAYOUTS.some((l) => l.id === d.id)) return null;
  return { id: d.id as LayoutId, big: typeof d.big === 'string' ? d.big.slice(0, 128) : '' };
}

/** La disposition vraiment affichée : personne ne disparaît si les invités sont plus nombreux que les cases */
export function fitLayout(id: LayoutId, guests: number): LayoutId {
  if (id === 'solo' || guests <= seatsOf(id)) return id;
  return guests <= 3 ? 'grid4' : guests <= 5 ? 'grid6' : 'top';
}

type Cell = { width: number; height: number };
/** Taille des cases (l'hôte d'abord) des dispositions en grille ; null quand l'hôte est en plein écran */
export function layoutCells(id: LayoutId, width: number, height: number, gap: number): Cell[] | null {
  const part = (n: number, total: number) => Math.floor((total - gap * (n - 1)) / n);
  if (id === 'duo') return Array.from({ length: 2 }, () => ({ width: part(2, width), height }));
  if (id === 'grid4') return Array.from({ length: 4 }, () => ({ width: part(2, width), height: part(2, height) }));
  if (id === 'grid6') return Array.from({ length: 6 }, () => ({ width: part(2, width), height: part(3, height) }));
  if (id === 'top') {
    const big = Math.floor(height * 0.545);
    const small = { width: part(3, width), height: part(2, height - big - gap) };
    return [{ width, height: big }, ...Array.from({ length: 6 }, () => small)];
  }
  return null;
}

export function LayoutPicker({ layout, guests, onPick }: { layout: LiveLayout; guests: number; onPick: (id: LayoutId, fits: boolean) => void }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>Disposition</Text>
      <View style={styles.row}>
        {LAYOUTS.map((c) => {
          const on = layout.id === c.id && !layout.big;
          const fits = c.id === 'solo' || guests <= c.seats;
          return (
            <Pressable
              key={c.id}
              onPress={() => (tap(), onPick(c.id, fits))}
              style={[styles.choice, on && styles.choiceOn, !fits && { opacity: 0.4 }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: !fits }}
              accessibilityLabel={`${c.name}${c.seats ? `, ${c.seats} invité(s)` : ''}`}
            >
              <Sketch id={c.id} on={on} />
              <Text style={[styles.name, on && { color: colors.goldLight }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {c.name}
              </Text>
              <Text style={styles.sub}>{c.seats ? `${c.seats} invité${c.seats > 1 ? 's' : ''}` : 'sans cases'}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Petit dessin de la disposition : la case de l'hôte en doré */
function Sketch({ id, on }: { id: LayoutId; on: boolean }) {
  const other = 'rgba(255,255,255,0.5)';
  const cells = layoutCells(id, 38, id === 'duo' ? 34 : 52, 2);
  return (
    <View style={[styles.sketch, { borderColor: on ? colors.gold : 'rgba(255,255,255,0.3)' }]}>
      {cells ? (
        <View style={styles.sketchCells}>
          {cells.map((c, i) => (
            <View key={i} style={[c, { borderRadius: 2, backgroundColor: i ? other : colors.gold }]} />
          ))}
        </View>
      ) : (
        <View style={{ flex: 1, margin: 2, borderRadius: 3, backgroundColor: colors.gold }}>
          {id === 'side' && (
            <View style={{ position: 'absolute', right: 2, top: 2, gap: 2 }}>
              {Array.from({ length: 6 }, (_, i) => (
                <View key={i} style={{ width: 10, height: 6, borderRadius: 1.5, backgroundColor: '#fff' }} />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.goldLight, fontSize: 13, fontWeight: '900', marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexBasis: '30%', flexGrow: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderRadius: 16, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  choiceOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.14)' },
  sketch: { width: 45, height: 59, borderRadius: 7, borderWidth: 1.5, overflow: 'hidden', marginBottom: 7 },
  sketchCells: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 2 },
  name: { color: colors.text, fontSize: 13, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 11, marginTop: 1 },
});
