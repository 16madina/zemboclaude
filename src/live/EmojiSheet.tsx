import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

// Le bouton 😊 du champ de message d'un live : les émojis, rangés par thème.
// Chaque toucher ajoute l'émoji au message ; « Envoyer » l'envoie dans le chat du live.

const GROUPS: { name: string; icon: string; list: string }[] = [
  { name: 'Visages', icon: '😀', list: '😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🫣 🤭 🫢 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 🤑 🤠 😈 👿 🤡 💩 👻 💀 👽 🤖 🎃 😺 😸 😹 😻 😼 😽 🙀 😿 😾' },
  { name: 'Gestes', icon: '👏', list: '👏 🙌 👐 🤲 🤝 👍 👎 👊 ✊ 🤛 🤜 🤞 ✌️ 🫶 🤟 🤘 👌 🤌 🤏 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤙 💪 🙏 ✍️ 💅 🤳 👀 👁️ 👄 💋 🫦 🧠 🫀' },
  { name: 'Cœurs', icon: '❤️', list: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❤️‍🩹 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 💯 💢 💥 💫 💦 💨 🔥 ✨ ⭐ 🌟 ⚡ 🌈 ☀️ 🌙' },
  { name: 'Fête', icon: '🎉', list: '🎉 🎊 🎈 🎁 🏆 🥇 🥈 🥉 🏅 🎖️ 👑 💎 💰 💸 🎯 🎲 🧩 🎮 🎤 🎧 🎵 🎶 🥁 🎸 🎹 🎺 🎻 📸 🎬 🍾 🥂 🍻 🍹 🍕 🍔 🍟 🌮 🍦 🍩 🍪 🎂 🍰 🍫 🍿 ☕ 🍵' },
  { name: 'Animaux', icon: '🐶', list: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🦖 🐙 🦀 🐬 🐳 🦈 🐊 🦒 🐘 🦍 🌹 🌸 🌺 🌻 🌷 🍀' },
];

export function EmojiSheet({
  open,
  draft,
  onClose,
  onPick,
  onBack,
  onSend,
  gold,
}: {
  open: boolean;
  /** le message en cours (affiché en haut, avec les émojis ajoutés) */
  draft: string;
  onClose: () => void;
  onPick: (emoji: string) => void;
  /** efface le dernier caractère (ou émoji) */
  onBack: () => void;
  onSend: () => void;
  gold: string;
}) {
  const insets = useSafeAreaInsets();
  const [group, setGroup] = useState(0);
  const items = GROUPS[group].list.split(' ').filter(Boolean);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
          {/* le message en cours, pour voir ce qu'on envoie */}
          <View style={styles.preview}>
            <Text style={[styles.previewText, !draft && { color: colors.textDim }]} numberOfLines={2}>
              {draft || 'Choisis des émojis…'}
            </Text>
            <Pressable onPress={onBack} hitSlop={8} disabled={!draft} style={{ opacity: draft ? 1 : 0.35 }} accessibilityLabel="Effacer">
              <Ionicons name="backspace-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={onSend}
              disabled={!draft.trim()}
              style={[styles.send, { backgroundColor: gold }, !draft.trim() && { opacity: 0.4 }]}
              accessibilityLabel="Envoyer"
            >
              <Ionicons name="send" size={16} color="#1a1300" />
            </Pressable>
          </View>
          {/* les thèmes */}
          <View style={styles.tabs}>
            {GROUPS.map((g, i) => (
              <Pressable key={g.name} onPress={() => setGroup(i)} style={[styles.tab, i === group && { backgroundColor: 'rgba(255,255,255,0.12)' }]} accessibilityLabel={g.name}>
                <Text style={{ fontSize: 22 }}>{g.icon}</Text>
              </Pressable>
            ))}
          </View>
          <ScrollView style={{ maxHeight: 250 }} contentContainerStyle={styles.grid} keyboardShouldPersistTaps="handled">
            {items.map((e, i) => (
              <Pressable key={`${e}-${i}`} onPress={() => onPick(e)} style={({ pressed }) => [styles.cell, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                <Text style={styles.emoji}>{e}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Efface le dernier caractère d'un texte, émoji compris (❤️‍🔥 ou 👍🏾 comptent plusieurs morceaux) */
export const dropLast = (s: string) => {
  const parts: string[] = [];
  for (const c of Array.from(s)) {
    const last = parts.length - 1;
    // ces morceaux se collent au précédent : liaison, variante, couleur de peau
    if (last >= 0 && (/[\u200d\ufe0f\u20e3]|[\u{1F3FB}-\u{1F3FF}]/u.test(c) || parts[last].endsWith('\u200d'))) parts[last] += c;
    else parts.push(c);
  }
  parts.pop();
  return parts.join('');
};

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingTop: 12 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.07)' },
  previewText: { flex: 1, color: colors.text, fontSize: 16 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 10, marginBottom: 4 },
  tab: { width: 46, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 6 },
  cell: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  emoji: { fontSize: 28 },
});
