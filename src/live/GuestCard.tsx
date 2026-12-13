import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { auth } from '../lib/firebase';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { setFollow, useFollows, useStats } from '../post/social';
import { GIFTS } from '../table/data';
import { tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { formatCount } from '../utils/format';

// La fiche d'une personne dans un live, quand on touche sa case (ou l'hôte, en haut) : sa photo ouvre son profil
// par-dessus le live, on peut la suivre et lui choisir un cadeau. L'hôte a ses actions en dessous (micro, caméra…).

export type LivePerson = { uid: string; name: string; /** son commentaire, si c'est lui qu'on a touché */ said?: { id: string; text: string } };

export function GuestHead({ person, onProfile, onGift }: { person: LivePerson; onProfile: () => void; /** sans lui, pas de cadeaux (formats qui ont les leurs) */ onGift?: (gift: string) => void }) {
  const me = auth.currentUser?.uid;
  const profile = usePublicProfile(person.uid);
  const { followers } = useStats(person.uid);
  const follows = useFollows(me, person.uid);
  const [busy, setBusy] = useState(false);
  const follow = () => {
    if (!me) return;
    tap();
    setBusy(true);
    setFollow(me, person.uid, !follows)
      .catch(() => {})
      .finally(() => setBusy(false));
  };
  return (
    <>
      <View style={styles.head}>
        <Pressable onPress={() => (tap(), onProfile())} style={styles.who} accessibilityRole="button" accessibilityLabel={`Voir le profil de ${person.name}`}>
          <View style={styles.ring}>
            <Avatar uid={person.uid} name={person.name} size={54} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.name || person.name}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {`@${person.name} · ${formatCount(followers)} abonné${followers > 1 ? 's' : ''}`}
            </Text>
            <View style={styles.see}>
              <Text style={styles.seeText}>Voir le profil</Text>
              <Ionicons name="chevron-forward" size={13} color={colors.goldLight} />
            </View>
          </View>
        </Pressable>
        <Pressable onPress={follow} disabled={busy} style={busy && { opacity: 0.6 }} accessibilityRole="button">
          {follows ? (
            <View style={[styles.follow, styles.following]}>
              <Text style={[styles.followText, { color: colors.text }]}>Suivi</Text>
            </View>
          ) : (
            <LinearGradient colors={goldGradient} style={styles.follow}>
              <Text style={styles.followText}>Suivre</Text>
            </LinearGradient>
          )}
        </Pressable>
      </View>
      {onGift && <Text style={styles.label}>{`Envoyer un cadeau à ${person.name}`}</Text>}
      {onGift && (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gifts} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        {GIFTS.map((g) => (
          <Pressable key={g.name} onPress={() => (tap(), onGift(g.name))} style={styles.gift} accessibilityRole="button" accessibilityLabel={`${g.name}, ${g.cost} Zems`}>
            <Text style={{ fontSize: 27 }}>{g.emoji}</Text>
            <Text style={styles.cost}>{g.cost} Z</Text>
          </Pressable>
        ))}
      </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  ring: { borderRadius: 32, borderWidth: 2, borderColor: colors.gold, padding: 2 },
  name: { color: colors.text, fontSize: 17, fontWeight: '900' },
  sub: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  see: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 3 },
  seeText: { color: colors.goldLight, fontSize: 12.5, fontWeight: '800' },
  follow: { height: 36, paddingHorizontal: 18, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  following: { backgroundColor: 'rgba(255,255,255,0.1)' },
  followText: { color: '#1D1405', fontSize: 14, fontWeight: '900' },
  label: { color: colors.goldLight, fontSize: 13, fontWeight: '900', marginTop: 16, marginBottom: 8 },
  gifts: { flexGrow: 0, marginBottom: 8 },
  gift: { width: 62, alignItems: 'center', paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  cost: { color: colors.textDim, fontSize: 11.5, fontWeight: '800', marginTop: 2 },
});
