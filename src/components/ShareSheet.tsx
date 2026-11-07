import { Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import type { Post } from '../data/feed';
import { setSaved } from '../post/social';
import { auth } from '../lib/firebase';
import { usePostActions } from '../post/sounds';
import { useSafety } from '../lib/safety';
import { useSession } from '../lib/session';

type Icon = keyof typeof Ionicons.glyphMap;

// partager hors de Zembo : la feuille de partage du téléphone (WhatsApp, SMS, Instagram…)
const APPS: { label: string; icon: Icon; bg: string; id: 'share' | 'whatsapp' }[] = [
  { label: 'WhatsApp', icon: 'logo-whatsapp', bg: '#25D366', id: 'whatsapp' },
  { label: 'Partager via…', icon: 'share-outline', bg: colors.gold, id: 'share' },
];

type ActionId = 'duo' | 'sound' | 'save' | 'report' | 'block';
const ACTIONS: { label: string; icon: Icon; id: ActionId }[] = [
  { label: 'Duo', icon: 'copy-outline', id: 'duo' },
  { label: 'Utiliser ce son', icon: 'musical-notes-outline', id: 'sound' },
  { label: 'Enregistrer', icon: 'bookmark-outline', id: 'save' },
  { label: 'Signaler', icon: 'flag-outline', id: 'report' },
  { label: 'Bloquer', icon: 'ban-outline', id: 'block' },
];

/** Texte partagé : qui, et le lien de la vidéo ou de la photo */
const shareText = (p: Post) =>
  `Regarde ${p.kind === 'photo' ? 'cette photo' : 'cette vidéo'} de @${p.user.handle} sur Zembo 🎬${p.video?.startsWith('http') ? `\n${p.video}` : ''}`;

// Panneau « Partager »
export function ShareSheet({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { startDuo, openSound } = usePostActions();
  const safety = useSafety();
  const { user, requireAuth } = useSession();
  const isVideo = post?.kind === 'video';
  // « Bloquer » : seulement pour la publication d'un vrai membre, pas la mienne
  const canBlock = !!post?.uid && post.uid !== user?.uid;
  const shown = ACTIONS.filter((a) => (a.id === 'duo' || a.id === 'sound' ? isVideo : a.id === 'block' ? canBlock : true));
  // le panneau se ferme d'abord, puis la caméra (Duo), la page du son ou la fenêtre de signalement s'ouvre
  const shareOut = (id: 'share' | 'whatsapp') => {
    if (!post) return;
    const text = shareText(post);
    onClose();
    setTimeout(() => {
      if (id === 'whatsapp')
        Linking.openURL(`whatsapp://send?text=${encodeURIComponent(text)}`).catch(() => void Share.share({ message: text }).catch(() => {}));
      else void Share.share({ message: text }).catch(() => {});
    }, 450);
  };
  const act = (id?: ActionId) => {
    if (!post || !id) return;
    const p = post;
    onClose();
    setTimeout(() => {
      if (id === 'duo') startDuo(p);
      else if (id === 'sound') openSound(p);
      else if (id === 'report') safety.report({ type: 'post', ref: p.id, uid: p.uid, pseudo: p.user.handle, text: p.caption });
      else if (id === 'block' && p.uid) safety.block(p.uid, p.user.handle);
      else if (id === 'save' && p.uid)
        requireAuth('Connecte-toi pour enregistrer.', () => {
          const u = auth.currentUser?.uid;
          if (u) void setSaved(u, p.id, true).catch(() => {});
        });
    }, 450);
  };
  return (
    <Modal visible={!!post} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 6 }]}>
        <View style={styles.grabber} />
        <Text style={styles.title}>Partager</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {APPS.map((a) => (
            <Pressable key={a.label} style={styles.cell} onPress={() => shareOut(a.id)}>
              <View style={[styles.circle, { backgroundColor: a.bg }]}>
                <Ionicons name={a.icon} size={26} color={a.bg === colors.gold ? colors.bg : '#fff'} />
              </View>
              <Text style={styles.cellLabel} numberOfLines={2}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {shown.map((a) => (
            <Pressable key={a.label} style={styles.cell} onPress={() => act(a.id)}>
              <View style={[styles.circle, styles.actionCircle, (a.id === 'duo' || a.id === 'sound') && styles.actionGold]}>
                <Ionicons name={a.icon} size={24} color={colors.goldLight} />
              </View>
              <Text style={styles.cellLabel} numberOfLines={2}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <Pressable onPress={onClose} style={styles.cancel}>
          <Text style={styles.cancelText}>Annuler</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  title: { color: colors.text, fontSize: 14, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  row: { paddingHorizontal: 10, paddingVertical: 8 },
  cell: { width: 76, alignItems: 'center' },
  contact: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surface2 },
  circle: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  actionCircle: { backgroundColor: colors.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  actionGold: { borderWidth: 1.5, borderColor: colors.gold },
  cellLabel: { color: colors.textDim, fontSize: 11.5, marginTop: 6, textAlign: 'center' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 14, marginVertical: 4 },
  cancel: {
    marginTop: 8,
    marginHorizontal: 14,
    height: 46,
    borderRadius: 10,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
