import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { auth } from '../lib/firebase';
import { Avatar } from '../lib/profiles';
import { Sheet, tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { SEAT_MS, secondsLeft } from './guestAsk';
import { CameraPreview } from './media';

// L'hôte a accepté : avant d'apparaître dans le live, la personne se voit (elle seule), choisit caméra et micro,
// puis monte. Rien n'est envoyé tant qu'elle n'a pas touché « Monter en direct ». Sa place est gardée une minute.

export function GuestPrepare({
  open,
  host,
  name,
  cam,
  mic,
  onCam,
  onMic,
  onGo,
  onLeave,
  audio,
}: {
  /** salon audio : pas de caméra */
  audio?: boolean;
  open: boolean;
  host: string;
  name: string;
  cam: boolean;
  mic: boolean;
  onCam: () => void;
  onMic: () => void;
  onGo: () => void;
  /** `late` : la minute est passée sans réponse */
  onLeave: (late: boolean) => void;
}) {
  return (
    // toucher à côté ne ferme rien : on ne perd pas sa place par erreur
    <Sheet open={open} onClose={() => {}}>
      {open && <Body host={host} name={name} cam={cam} mic={mic} onCam={onCam} onMic={onMic} onGo={onGo} onLeave={onLeave} audio={audio} />}
    </Sheet>
  );
}

function Body({ host, name, cam, mic, onCam, onMic, onGo, onLeave, audio }: Omit<Parameters<typeof GuestPrepare>[0], 'open'>) {
  const [left, setLeft] = useState(SEAT_MS / 1000);
  // l'aperçu rend la caméra avant que le live la prenne
  const [going, setGoing] = useState(false);
  const leave = useRef(onLeave);
  useEffect(() => {
    leave.current = onLeave;
  });
  useEffect(() => {
    if (going) return;
    const from = Date.now();
    const t = setInterval(() => {
      const s = secondsLeft(from, Date.now());
      setLeft(s);
      if (s > 0) return;
      clearInterval(t);
      leave.current(true);
    }, 1000);
    return () => clearInterval(t);
  }, [going]);
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={styles.title}>{audio ? `@${host} te donne la parole` : `@${host} t’a accepté(e)`}</Text>
      <Text style={styles.sub}>{audio ? 'Vérifie ton micro : personne ne t’entend encore.' : 'Vérifie ta caméra : personne ne te voit encore.'}</Text>
      <View style={[styles.frame, audio && styles.frameAudio]}>
        <LinearGradient colors={['#3A2B10', '#120D06']} style={StyleSheet.absoluteFill} />
        <Avatar uid={auth.currentUser?.uid} name={name || 'Toi'} size={84} />
        <CameraPreview active={cam && !audio && !going} style={StyleSheet.absoluteFill as object} />
      </View>
      <View style={styles.choices}>
        {!audio && <Choice on={cam} icon={cam ? 'video-outline' : 'video-off-outline'} label={cam ? 'Caméra allumée' : 'Audio seulement'} onPress={onCam} />}
        <Choice on={mic} icon={mic ? 'microphone-outline' : 'microphone-off'} label={mic ? 'Micro ouvert' : 'Micro coupé'} onPress={onMic} />
      </View>
      <Pressable
        disabled={going}
        onPress={() => {
          tap();
          setGoing(true);
          setTimeout(onGo, 350);
        }}
        style={[{ alignSelf: 'stretch' }, going && { opacity: 0.6 }]}
        accessibilityRole="button"
      >
        <LinearGradient colors={goldGradient} style={styles.go}>
          <MaterialCommunityIcons name="broadcast" size={20} color="#1D1405" />
          <Text style={styles.goText}>Monter en direct</Text>
        </LinearGradient>
      </Pressable>
      <Pressable disabled={going} onPress={() => (tap(), onLeave(false))} hitSlop={10} style={styles.no} accessibilityRole="button">
        <Text style={styles.noText}>{`Pas maintenant · ta place est gardée ${left} s`}</Text>
      </Pressable>
    </View>
  );
}

function Choice({ on, icon, label, onPress }: { on: boolean; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={styles.choice} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label}>
      <View style={[styles.round, on && styles.roundOn]}>
        <MaterialCommunityIcons name={icon} size={24} color={on ? colors.goldLight : '#FF8A80'} />
      </View>
      <Text style={styles.choiceText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 6 },
  sub: { color: colors.textDim, fontSize: 13.5, textAlign: 'center', marginTop: 3 },
  frame: { width: 186, height: 248, marginTop: 14, borderRadius: 20, borderWidth: 2, borderColor: colors.gold, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  frameAudio: { width: 116, height: 116, borderRadius: 58 },
  choices: { flexDirection: 'row', gap: 26, marginVertical: 14 },
  choice: { alignItems: 'center', gap: 5, width: 112 },
  round: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  roundOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.16)' },
  choiceText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  go: { height: 50, borderRadius: 25, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  goText: { color: '#1D1405', fontSize: 16.5, fontWeight: '900' },
  no: { paddingVertical: 13 },
  noText: { color: colors.textDim, fontSize: 13.5, fontWeight: '700' },
});
