import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { doc, updateDoc } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from '../lib/firebase';
import { useSession } from '../lib/session';
import { badName, filterText } from '../lib/moderation';
import { saveMyPublicProfile, uploadAvatar, usePublicProfile } from '../lib/profiles';
import { Initial } from '../live/LiveViewer';

// « Modifier le profil » : photo de profil, prénom, nom et petite bio.
// Le pseudo ne change pas (il est réservé à vie pour éviter les usurpations).

export function EditProfile({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{visible && <Body onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { user, profile } = useSession();
  const pub = usePublicProfile(user?.uid);
  const [photo, setPhoto] = useState<string | null>(null); // nouvelle photo choisie (sur le téléphone)
  const [prenom, setPrenom] = useState(profile?.prenom ?? '');
  const [nom, setNom] = useState(profile?.nom ?? '');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (pub?.bio !== undefined) setBio((b) => b || pub.bio || '');
  }, [pub?.bio]);

  const shown = photo ?? pub?.photo ?? null;
  const pick = async () => {
    setError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
      if (!res.canceled && res.assets[0]) setPhoto(res.assets[0].uri);
    } catch {
      setError('Galerie indisponible. Autorise l’accès aux photos dans les réglages.');
    }
  };

  const save = async () => {
    if (!user) return;
    const p = prenom.trim();
    const n = nom.trim();
    if (!p) return setError('Indique ton prénom.');
    if (badName(p) || badName(n)) return setError('Ce prénom ou ce nom n’est pas autorisé sur Zembo.');
    setBusy(true);
    setError(null);
    try {
      const url = photo ? await uploadAvatar(photo) : undefined;
      await updateDoc(doc(db, 'users', user.uid), { prenom: p.slice(0, 40), nom: n.slice(0, 40) });
      await saveMyPublicProfile({
        ...(url ? { photo: url } : {}),
        bio: filterText(bio.trim()).slice(0, 120),
        name: `${p} ${n}`.trim().slice(0, 60),
      });
      onClose();
    } catch (e) {
      console.warn('[profil] enregistrement', e);
      setError(photo ? 'La photo n’a pas pu être envoyée. Vérifie ta connexion et réessaie.' : 'L’enregistrement n’a pas marché. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.root, { paddingTop: insets.top }]} behavior="padding">
      <View style={styles.top}>
        <Pressable onPress={onClose} hitSlop={10} disabled={busy}>
          <Text style={styles.cancel}>Annuler</Text>
        </Pressable>
        <Text style={styles.title}>Modifier le profil</Text>
        <Pressable onPress={() => void save()} hitSlop={10} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.gold} /> : <Text style={styles.done}>OK</Text>}
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => void pick()} style={styles.photoWrap}>
          <LinearGradient colors={goldGradient} style={styles.ring}>
            <View style={styles.photoInner}>
              {shown ? <Image source={shown} style={styles.photo} contentFit="cover" /> : <Initial name={prenom || profile?.pseudo || '?'} size={104} />}
            </View>
          </LinearGradient>
          <View style={styles.camBadge}>
            <Ionicons name="camera" size={16} color={colors.bg} />
          </View>
        </Pressable>
        <Pressable onPress={() => void pick()} hitSlop={8} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Text style={styles.change}>{shown ? 'Changer la photo' : 'Ajouter une photo'}</Text>
        </Pressable>

        <Text style={styles.label}>PRÉNOM</Text>
        <TextInput value={prenom} onChangeText={(v) => setPrenom(v.slice(0, 40))} style={styles.input} placeholder="Ton prénom" placeholderTextColor={colors.textFaint} selectionColor={colors.gold} />
        <Text style={styles.label}>NOM</Text>
        <TextInput value={nom} onChangeText={(v) => setNom(v.slice(0, 40))} style={styles.input} placeholder="Ton nom" placeholderTextColor={colors.textFaint} selectionColor={colors.gold} />
        <Text style={styles.label}>BIO</Text>
        <TextInput
          value={bio}
          onChangeText={(v) => setBio(v.slice(0, 120))}
          style={[styles.input, { height: 90, textAlignVertical: 'top', paddingTop: 12 }]}
          placeholder="Deux mots sur toi : ta passion, ce que tu fais sur Zembo…"
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.gold}
          multiline
        />
        <Text style={styles.counter}>{bio.length}/120</Text>
        <Text style={styles.label}>PSEUDO</Text>
        <View style={[styles.input, { justifyContent: 'center' }]}>
          <Text style={{ color: colors.textDim, fontSize: 15 }}>@{profile?.pseudo}</Text>
        </View>
        <Text style={styles.hint}>Ton pseudo ne change pas : il t’appartient pour que personne ne puisse se faire passer pour toi.</Text>
        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cancel: { color: colors.textDim, fontSize: 15, fontWeight: '700' },
  title: { color: colors.text, fontSize: 16, fontWeight: '900' },
  done: { color: colors.gold, fontSize: 16, fontWeight: '900' },
  photoWrap: { alignSelf: 'center', marginTop: 6 },
  ring: { width: 116, height: 116, borderRadius: 58, alignItems: 'center', justifyContent: 'center' },
  photoInner: { width: 108, height: 108, borderRadius: 54, overflow: 'hidden', backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  photo: { width: 108, height: 108 },
  camBadge: { position: 'absolute', right: 2, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  change: { color: colors.gold, fontSize: 14, fontWeight: '800' },
  label: { color: colors.textDim, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, marginTop: 18, marginBottom: 8 },
  input: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(212,175,55,0.25)', backgroundColor: 'rgba(255,255,255,0.04)', paddingHorizontal: 14, color: colors.text, fontSize: 15 },
  counter: { color: colors.textFaint, fontSize: 11, textAlign: 'right', marginTop: 4 },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: 6, lineHeight: 17 },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', marginTop: 16 },
});
