import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '../theme';
import { FILTERS } from '../post/edit';
import { tap } from '../talk/LiveKit';
import { EFFECTS, LIGHTS, type Look } from './LiveLook';
import { BACKGROUNDS, BEAUTY, PLACES, type BackgroundId, type MyLook } from './nativeLook';

// La caméra et l'apparence pendant le live (Basculer, Beauté, Filtres, Effets, Arrière-plan, Éclairage) :
// les boutons, rangés derrière les trois points « … », et le panneau de choix.

const GOLD = colors.goldLight;
export type LookTool = keyof Look | 'beauty' | 'background' | 'green';
type MciName = keyof typeof MaterialCommunityIcons.glyphMap;

/** En haut des trois points « … » : micro et caméra pour toute personne à l'écran ; l'apparence, seulement pour l'hôte */
export function LookTools({
  look,
  host,
  mic,
  cam,
  onMic,
  onCam,
  onTool,
  onFlip,
  onScreen,
  sharing,
  mine,
}: {
  /** ma beauté et mon arrière-plan */
  mine: MyLook;
  /** partager mon écran, ou arrêter */
  onScreen: () => void;
  sharing: boolean;
  look: Look;
  host: boolean;
  mic: boolean;
  cam: boolean;
  onMic: () => void;
  onCam: () => void;
  onTool: (t: LookTool) => void;
  onFlip: () => void;
}) {
  return (
    <View style={styles.tools}>
      <Tool icon={mic ? 'microphone-outline' : 'microphone-off'} label={mic ? 'Micro' : 'Micro coupé'} off={!mic} onPress={onMic} />
      <Tool icon={cam ? 'video-outline' : 'video-off-outline'} label={cam ? 'Caméra' : 'Caméra coupée'} off={!cam} onPress={onCam} />
      <Tool icon="camera-flip-outline" label="Basculer" onPress={onFlip} />
      {host && (
        <>
          <Tool icon="creation" label="Beauté" on={mine.beauty > 0} onPress={() => onTool('beauty')} />
          <Tool icon="vector-circle-variant" circles label="Filtres" on={look.filter !== 'none'} onPress={() => onTool('filter')} />
          <Tool icon="auto-fix" label="Effets" on={look.effect !== 'none'} onPress={() => onTool('effect')} />
          <Tool icon="image-outline" label="Arrière-plan" on={mine.background !== 'none' && mine.background !== 'vert'} onPress={() => onTool('background')} />
          <Tool icon="account-box-outline" label="Écran vert" on={mine.background === 'vert'} onPress={() => onTool('green')} />
          <Tool icon="lightbulb-on-outline" label="Éclairage" on={look.light !== 'none'} onPress={() => onTool('light')} />
          <Tool icon="monitor-share" label={sharing ? 'Arrêter l’écran' : 'Mon écran'} on={sharing} onPress={onScreen} />
        </>
      )}
    </View>
  );
}

const PLAIN = 'rgba(255,255,255,0.15)';
const GREEN = [
  { id: 'none', name: 'Sans', emoji: '🚫' },
  { id: 'image', name: 'Photo', emoji: '🖼️' },
  { id: 'video', name: 'Vidéo', emoji: '🎬' },
];
const TITLES: Record<LookTool, string> = { filter: 'Filtres', light: 'Éclairage', effect: 'Effets', beauty: 'Beauté', background: 'Arrière-plan', green: 'Écran vert' };

/** Les choix du bouton touché : filtres, éclairages ou effets */
export function LookPanel({
  look,
  mine,
  tool,
  onLook,
  onMine,
  onGreen,
  onClose,
}: {
  /** écran vert : choisir une photo ou une vidéo dans la galerie */
  onGreen: (kind: 'image' | 'video') => void;
  look: Look;
  mine: MyLook;
  tool: LookTool;
  onLook: (l: Look) => void;
  /** `photo` : il faut d'abord la choisir */ onMine: (l: MyLook) => void;
  onClose: () => void;
}) {
  const selected =
    tool === 'beauty'
      ? String(mine.beauty)
      : tool === 'background'
        ? mine.background
        : tool === 'green'
          ? mine.background === 'vert'
            ? (mine.green?.kind ?? 'none')
            : 'none'
          : look[tool];
  const pick = (id: string) => {
    if (tool === 'beauty') onMine({ ...mine, beauty: Number(id) });
    else if (tool === 'background') onMine({ ...mine, background: id as BackgroundId });
    else if (tool === 'green') {
      if (id === 'image' || id === 'video') onGreen(id);
      else if (mine.background === 'vert') onMine({ ...mine, background: 'none' });
    } else onLook({ ...look, [tool]: id } as Look);
  };
  const choices: { id: string; name: string; color: string; emoji?: string; image?: number }[] =
    tool === 'beauty'
      ? BEAUTY.map((b) => ({ id: String(b.value), name: b.name, color: PLAIN, emoji: b.emoji }))
      : tool === 'background'
        ? BACKGROUNDS.map((b) => ({ ...b, color: PLAIN }))
        : tool === 'green'
          ? GREEN.map((g) => ({ ...g, color: PLAIN }))
          : tool === 'effect'
            ? EFFECTS.map((e) => ({ id: e.id, name: e.name, color: PLAIN, emoji: e.pieces[0] }))
            : (tool === 'filter' ? FILTERS : LIGHTS).map((c) => ({ id: c.id, name: c.name, color: c.id === 'none' ? PLAIN : c.color }));
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>{TITLES[tool]}</Text>
        <Pressable onPress={() => (tap(), onClose())} hitSlop={10} accessibilityRole="button">
          <Text style={styles.done}>OK</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 14, paddingBottom: 14 }}>
        {choices.map((c) => {
          const on = c.id === selected;
          return (
            <Pressable key={c.id} onPress={() => (tap(), pick(c.id))} style={{ alignItems: 'center', width: 66 }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <View style={[styles.swatch, { backgroundColor: c.color }, on && styles.swatchOn]}>
                {!!c.emoji && <Text style={{ fontSize: 24 }}>{c.emoji}</Text>}
                {!!c.image && <Image source={c.image} style={[StyleSheet.absoluteFill, { borderRadius: 13 }]} contentFit="cover" />}
              </View>
              <Text style={[styles.swatchText, on && { color: GOLD }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {c.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {/* écran vert : ma taille et ma place devant le décor */}
      {tool === 'green' && mine.background === 'vert' && (
        <View style={styles.places}>
          {PLACES.map((p) => {
            const on = p.id === mine.place;
            return (
              <Pressable
                key={p.id}
                onPress={() => (tap(), onMine({ ...mine, place: p.id }))}
                style={[styles.place, on && styles.placeOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.placeText, on && { color: '#1D1405' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {p.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function Tool({
  icon,
  label,
  on,
  off,
  onPress,
  circles,
}: {
  icon: MciName;
  label: string;
  on?: boolean;
  /** coupé : en rouge */ off?: boolean;
  onPress: () => void;
  circles?: boolean;
}) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={styles.tool} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on }}>
      <View style={[styles.toolBtn, on && { borderColor: GOLD, backgroundColor: 'rgba(212,175,55,0.3)' }]}>
        {circles ? (
          <Ionicons name="color-filter-outline" size={25} color={on ? GOLD : '#fff'} />
        ) : (
          <MaterialCommunityIcons name={icon} size={25} color={off ? '#FF8A80' : on ? GOLD : '#fff'} />
        )}
      </View>
      <Text style={[styles.toolText, on && { color: GOLD }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, paddingVertical: 6, marginBottom: 10 },
  tool: { alignItems: 'center', width: '25%', gap: 5 },
  toolBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  toolText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },

  card: { borderRadius: 20, backgroundColor: 'rgba(28,22,13,0.88)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.28)', overflow: 'hidden' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, paddingBottom: 10 },
  title: { color: '#fff', fontSize: 15, fontWeight: '900' },
  done: { color: GOLD, fontSize: 15, fontWeight: '900' },
  places: { flexDirection: 'row', gap: 7, paddingHorizontal: 14, paddingBottom: 14 },
  place: { flex: 1, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1, borderColor: 'rgba(243,210,122,0.4)' },
  placeOn: { backgroundColor: GOLD, borderColor: GOLD },
  placeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  swatch: { width: 58, height: 58, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderColor: GOLD, borderWidth: 3 },
  swatchText: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, fontWeight: '700', marginTop: 5 },
});
