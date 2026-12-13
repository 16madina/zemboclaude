import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar } from '../lib/profiles';
import { Sheet, liveStyles as L, tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';

/** L'hôte m'invite à monter dans son live : j'accepte ou je refuse. Rien ne s'allume avant l'aperçu (GuestPrepare). */
export function CallSheet({ left, host, hostUid, audio, onAnswer }: { left: number; host: string; hostUid: string; audio: boolean; onAnswer: (yes: boolean) => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const answer = (yes: boolean) => {
    if (busy) return;
    tap();
    setBusy(true);
    void onAnswer(yes).finally(() => setBusy(false));
  };
  return (
    // toucher à côté ne répond pas : l'appel s'efface tout seul au bout d'une minute
    <Sheet open={left > 0} onClose={() => {}}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <View style={styles.ring}>
          <Avatar uid={hostUid} name={host} size={76} />
        </View>
        <Text style={styles.title}>{audio ? `@${host} t’invite à parler` : `@${host} t’invite à monter dans le live`}</Text>
        <Text style={styles.text}>{`Tu pourras d’abord vérifier ${audio ? 'ton micro' : 'ta caméra et ton micro'} : rien ne s’allume sans ton accord.`}</Text>
        <View style={styles.row}>
          <Pressable onPress={() => answer(false)} disabled={busy} style={[styles.btn, styles.no]} accessibilityRole="button">
            <Text style={styles.noText}>Refuser</Text>
          </Pressable>
          <Pressable onPress={() => answer(true)} disabled={busy} style={{ flex: 1 }} accessibilityRole="button">
            <LinearGradient colors={goldGradient} style={styles.btn}>
              <Text style={styles.yesText}>Accepter</Text>
            </LinearGradient>
          </Pressable>
        </View>
        <Text style={L.sub}>{`Encore ${left} s pour répondre`}</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  ring: { borderRadius: 44, borderWidth: 2, borderColor: colors.gold, padding: 3, marginTop: 6 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 4 },
  text: { color: colors.textDim, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 10, marginTop: 12, marginBottom: 2, alignSelf: 'stretch' },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  no: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)' },
  noText: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  yesText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
