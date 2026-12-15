import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { useKeyboardOpen } from '../lib/keyboard';
import { Avatar } from '../lib/profiles';
import { auth } from '../lib/firebase';
import { Sheet, tap } from '../talk/LiveKit';
import { CameraPreview, mediaAvailable } from '../live/media';

// Lancer un jeu en live (Lettres d'Or, Mot d'Or, Défi des Champions) : le même écran que « Passer en DIRECT »,
// sur le fond du jeu. La caméra à gauche, le titre à droite, puis les lignes du jeu (mode, niveau…) à la place
// de « Catégorie » et « Audience », et le bouton doré. Maquette validée par Madina le 2026-12-14.

const GOLD = colors.goldLight;
const INK = '#1D1405';
type MciName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export type LaunchChoice<T> = { value: T; label: string; sub?: string; emoji?: string };

export type LaunchRow = {
  key: string;
  icon: MciName;
  label: string;
  value: string;
  /** la feuille qui s'ouvre quand on touche la ligne ; `close` la referme */
  sheet: { title: string; subtitle?: string; content: (close: () => void) => React.ReactNode };
};

export function GameLaunch({
  name,
  background,
  camera,
  noCamera,
  onTitle,
  placeholder,
  rows,
  cta,
  onStart,
  onClose,
  badge,
  secondary,
}: {
  /** nom du jeu, en haut */
  name: string;
  /** le décor du jeu, plein écran derrière ; absent : l'écran du jeu lui-même se voit derrière (ses places, son en-tête) */
  background?: React.ReactNode;
  /** l'hôte passe à la caméra : aperçu à gauche */
  camera: boolean;
  /** sans caméra : ce qu'on écrit dans le carré (« Entraînement », « Tu présentes »…) */
  noCamera?: string;
  /** le titre du live, gardé par le jeu ; absent : pas de champ titre (entraînement) */
  onTitle?: (t: string) => void;
  placeholder?: string;
  rows: LaunchRow[];
  cta: string;
  onStart: () => void;
  onClose: () => void;
  /** petite étiquette en haut à droite (« Titre de champion ») */
  badge?: string;
  /** un lien discret sous le bouton (« Voir le plateau sans live ») */
  secondary?: { label: string; onPress: () => void };
}) {
  const insets = useSafeAreaInsets();
  const kbOpen = useKeyboardOpen();
  const [sheet, setSheet] = useState<string | null>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const open = rows.find((r) => r.key === sheet);
  const close = () => setSheet(null);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, !background && styles.overGame]} pointerEvents="box-none">
      {background ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {background}
        </View>
      ) : null}
      <LinearGradient
        colors={background ? ['rgba(0,0,0,0.45)', 'transparent', 'transparent', 'rgba(0,0,0,0.55)'] : ['transparent', 'transparent', 'rgba(5,4,20,0.8)']}
        locations={background ? [0, 0.2, 0.55, 1] : [0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* par-dessus le jeu, son en-tête reste visible (retour, nom du jeu) : pas de second en-tête */}
      {background ? (
      <>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fermer">
          <Ionicons name="close" size={30} color="#fff" />
        </Pressable>
        {badge ? (
          <View style={styles.badge}>
            <Text style={{ fontSize: 14 }}>🏆</Text>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.logoRow} pointerEvents="none">
        <Text style={styles.name}>{name}</Text>
        <LinearGradient colors={goldGradient} style={styles.liveTag}>
          <Text style={styles.liveTagText}>LIVE</Text>
        </LinearGradient>
      </View>
      </>
      ) : null}

      <KeyboardAvoidingView behavior="padding" style={styles.bottom} pointerEvents="box-none">
        <View style={{ paddingHorizontal: 14, paddingBottom: kbOpen ? 10 : insets.bottom + 10, gap: 11 }}>
          <View style={styles.card}>
            <View style={styles.titleRow}>
              <View style={styles.cam}>
                {camera ? (
                  <>
                    <View style={[StyleSheet.absoluteFill, styles.center]}>
                      <Avatar uid={auth.currentUser?.uid ?? ''} name="" size={44} />
                    </View>
                    <CameraPreview active={mediaAvailable} style={StyleSheet.absoluteFill} />
                  </>
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.center]}>
                    <MaterialCommunityIcons name="gamepad-variant-outline" size={28} color={GOLD} />
                  </View>
                )}
                <View style={styles.camEdit}>
                  <MaterialCommunityIcons name={camera ? 'camera-outline' : 'camera-off-outline'} size={12} color={GOLD} />
                  <Text style={styles.camText} numberOfLines={1}>
                    {camera ? 'Caméra' : (noCamera ?? 'Sans caméra')}
                  </Text>
                </View>
              </View>
              {onTitle ? (
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={styles.titleLabel}>
                    Titre de ta partie <Text style={styles.optional}>(facultatif)</Text>
                  </Text>
                  <View style={styles.titleBox}>
                    <TextInput
                      ref={input}
                      maxLength={80}
                      onChangeText={onTitle}
                      placeholder={placeholder}
                      placeholderTextColor="rgba(255,255,255,0.45)"
                      style={styles.titleInput}
                      selectionColor={colors.gold}
                      returnKeyType="done"
                      accessibilityLabel="Titre de ta partie"
                    />
                    <Pressable onPress={() => input.current?.focus()} hitSlop={8} accessibilityLabel="Modifier le titre">
                      <MaterialCommunityIcons name="pencil-outline" size={19} color="#fff" />
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.titleLabel}>Entraînement</Text>
                  <Text style={styles.optional}>Pas de live : tu joues seul contre l’ordinateur.</Text>
                </View>
              )}
            </View>
            {!kbOpen &&
              rows.map((r) => (
                <Pressable
                  key={r.key}
                  onPress={() => (tap(), setSheet(r.key))}
                  style={styles.row}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.label} : ${r.value}`}
                >
                  <MaterialCommunityIcons name={r.icon} size={20} color={GOLD} />
                  <Text style={styles.rowLabel}>{r.label}</Text>
                  <Text style={styles.rowValue} numberOfLines={1}>
                    {r.value}
                  </Text>
                  <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,0.8)" />
                </Pressable>
              ))}
          </View>
          <Pressable onPress={onStart} accessibilityRole="button" accessibilityLabel={cta}>
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.go}>
              <Ionicons name={camera ? 'videocam' : 'play'} size={21} color={INK} />
              <Text style={styles.goText}>{cta}</Text>
            </LinearGradient>
          </Pressable>
          {secondary && !kbOpen ? (
            <Pressable onPress={secondary.onPress} hitSlop={6} style={{ alignSelf: 'center', paddingVertical: 2 }} accessibilityRole="button">
              <Text style={styles.secondary}>{secondary.label}</Text>
            </Pressable>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <Sheet open={!!open} onClose={close} title={open?.sheet.title} subtitle={open?.sheet.subtitle} dark>
        {open?.sheet.content(close)}
      </Sheet>
    </View>
  );
}

/** Une liste de choix dans une feuille : on touche, c'est choisi, la feuille se ferme */
export function LaunchChoices<T>({ choices, value, onPick, close }: { choices: LaunchChoice<T>[]; value: T; onPick: (v: T) => void; close: () => void }) {
  return (
    <View>
      {choices.map((c) => {
        const on = c.value === value;
        return (
          <Pressable
            key={String(c.value)}
            onPress={() => {
              tap();
              onPick(c.value);
              close();
            }}
            style={({ pressed }) => [styles.option, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            {c.emoji ? <Text style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{c.emoji}</Text> : null}
            <View style={{ flex: 1 }}>
              <Text style={[styles.optionText, on && { color: GOLD }]}>{c.label}</Text>
              {c.sub ? <Text style={styles.optionSub}>{c.sub}</Text> : null}
            </View>
            {on && <Ionicons name="checkmark-circle" size={22} color={GOLD} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 30, backgroundColor: '#07061A' },
  overGame: { backgroundColor: 'transparent' },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)', backgroundColor: 'rgba(0,0,0,0.35)' },
  badgeText: { color: GOLD, fontSize: 13, fontWeight: '800' },
  logoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14 },
  name: { color: GOLD, fontSize: 30, fontWeight: '900', fontStyle: 'italic', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8 },
  liveTag: { paddingHorizontal: 7, height: 20, borderRadius: 7, justifyContent: 'center' },
  liveTagText: { color: INK, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.5 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  card: { borderRadius: 20, backgroundColor: 'rgba(28,22,13,0.82)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.28)', overflow: 'hidden' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 11 },
  cam: { width: 66, height: 66, borderRadius: 13, overflow: 'hidden', backgroundColor: '#0B0B0B', borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)' },
  camEdit: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: 'rgba(0,0,0,0.68)' },
  camText: { color: GOLD, fontSize: 10.5, fontWeight: '800' },
  titleLabel: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  optional: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '600' },
  titleBox: { flexDirection: 'row', alignItems: 'center', height: 38, borderRadius: 19, paddingHorizontal: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', backgroundColor: 'rgba(0,0,0,0.25)' },
  titleInput: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '600', paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, marginHorizontal: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.18)' },
  rowLabel: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  rowValue: { flexShrink: 1, color: 'rgba(255,255,255,0.88)', fontSize: 13.5, fontWeight: '600' },
  go: { height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  goText: { color: INK, fontSize: 17.5, fontWeight: '900' },
  secondary: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 10 },
  optionText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  optionSub: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
});

/** Les modes de jeu de Lettres d'Or et Mot d'Or */
export const MODE_CHOICES: LaunchChoice<'solo' | 'duo' | 'amis' | 'tournoi'>[] = [
  { value: 'solo', emoji: '🎯', label: 'Solo', sub: 'Entraînement contre l’ordinateur, sans live' },
  { value: 'duo', emoji: '⚔️', label: 'Duo', sub: 'Un face-à-face : un ami ou un spectateur' },
  { value: 'amis', emoji: '💛', label: 'Entre amis', sub: 'Jusqu’à 4, le perdant du tour reste à l’écran, en boucle' },
  { value: 'tournoi', emoji: '🏆', label: 'Tournoi', sub: 'Ouvert à tous : le dernier descend, le gagnant reste' },
];

/** Ce qu'on écrit sur la ligne des invités (Duo, Entre amis) */
export function seatsValue(seats: ({ pseudo: string } | null)[], duo: boolean): string {
  const named = seats.filter((s): s is { pseudo: string } => !!s);
  if (!named.length) return duo ? 'Ouvert aux spectateurs' : 'Choisir';
  return named.length === 1 ? `@${named[0].pseudo}` : `${named.length} amis invités`;
}
