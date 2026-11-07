import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { CameraFeed, mediaAvailable, useLiveMedia } from '../live/media';
import { DECOR, GLOBE, ageNumber, countryOf, isFresh, randomIcebreaker, timeAgo, type WorldMatch, type WorldPerson } from './data';
import { tap, useWorld } from './store';
import { Answers, usePersonMenu } from './Discover';
import { Chip, Confetti, GoldButton, OutlineButton, PersonBackdrop, WorldTitle, worldBg } from './ui';

// Hello mutuel → les deux appuient sur « Lancer » → rencontre vidéo de 60 secondes (LiveKit)
// → chacun décide de son côté → connexion (la conversation s'ouvre) si les deux disent Connecter.
export type HelloStep = 'card' | 'celebration' | 'wait' | 'meet' | 'decision' | 'connected' | 'over';

type Persona = { id: string; name: string; age: number | null; flag: string; city: string; photo: number | string };

export function HelloFlow({
  personId,
  initial,
  onClose,
  onOpenThread,
}: {
  personId: string;
  initial: HelloStep;
  onClose: () => void;
  onOpenThread: (id: string) => void;
}) {
  const w = useWorld();
  const menu = usePersonMenu();
  const person = w.persons[personId];
  const match = w.matchWith(personId);
  const [step, setStep] = useState<HelloStep>(initial);
  const [accepting, setAccepting] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [step, fade]);

  // le Hello mutuel, la rencontre et les décisions arrivent du serveur
  useEffect(() => {
    if (!match) return;
    if (match.state === 'blocked') return onClose();
    if (step === 'card' && accepting) setStep('celebration');
    if (step === 'decision' && match.state === 'connected') setStep('connected');
    if (step === 'decision' && match.state === 'over') setStep('over');
    if (step === 'wait' && match.state === 'mutual' && isFresh(match.readyMe) && isFresh(match.readyOther)) setStep('meet');
  }, [match, step, accepting, onClose]);

  if (person === null)
    return (
      <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: worldBg }]}>
        <Text style={{ fontSize: 44 }}>🌍</Text>
        <Text style={styles.title}>Ce profil n’est plus disponible.</Text>
        <GoldButton label="Retour" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 24 }} />
      </View>
    );
  if (!person)
    return (
      <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: worldBg }]}>
        <ActivityIndicator color={colors.gold} />
      </View>
    );

  const p = w.profile;
  const me: Persona = {
    id: 'me',
    name: p.username ? `@${p.username}` : 'Toi',
    age: p.showAge ? ageNumber(p.age) : null,
    flag: countryOf(p.country)?.flag ?? '🌍',
    city: p.city || p.country,
    photo: p.photos[0] ?? GLOBE,
  };
  const other: Persona = {
    id: person.id,
    name: `@${person.name}`,
    age: person.age,
    flag: person.flag,
    city: person.city || person.country,
    photo: person.photo,
  };
  const helloAt = w.pending.find((h) => h.person.id === personId)?.at ?? 0;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: worldBg, opacity: fade }]}>
      {step === 'card' && (
        <HelloCard
          p={person}
          at={helloAt}
          busy={accepting}
          onBack={onClose}
          onMenu={() => menu(person, onClose)}
          onAccept={async () => {
            setAccepting(true);
            try {
              await w.sendHello(person.id);
            } catch {
              setAccepting(false);
              w.showToast('Le Hello n’est pas parti. Réessaie.');
            }
          }}
          onIgnore={() => {
            void w.ignoreHello(person.id).catch(() => {});
            w.showToast('Hello ignoré');
            onClose();
          }}
        />
      )}
      {step === 'celebration' && <Celebration me={me} other={other} onMeet={() => setStep('wait')} onLater={onClose} />}
      {step === 'wait' && match && <WaitRoom match={match} other={other} onCancel={onClose} />}
      {step === 'meet' && match && <MeetRoom match={match} me={me} other={other} onEnd={() => setStep('decision')} onMenu={() => menu(person, onClose)} />}
      {step === 'decision' && match && (
        <Decision
          match={match}
          other={other}
          onConnect={() => void w.decide(match.id, 'connect').catch(() => w.showToast('Réessaie, la connexion a échoué'))}
          onPass={() => {
            void w.decide(match.id, 'pass').catch(() => {});
            setStep('over');
          }}
          onClose={onClose}
        />
      )}
      {step === 'connected' && <Connected me={me} other={other} onThread={() => onOpenThread(person.id)} onDiscover={onClose} />}
      {step === 'over' && <Over onDiscover={onClose} />}
    </Animated.View>
  );
}

// Le Hello reçu, avec la World Card de la personne
function HelloCard({
  p,
  at,
  busy,
  onBack,
  onMenu,
  onAccept,
  onIgnore,
}: {
  p: WorldPerson;
  at: number;
  busy: boolean;
  onBack: () => void;
  onMenu: () => void;
  onAccept: () => void;
  onIgnore: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <PersonBackdrop photo={p.photo} />
      <LinearGradient
        colors={['rgba(0,0,0,0.6)', 'transparent', 'rgba(8,6,3,0.85)', worldBg]}
        locations={[0, 0.25, 0.55, 0.8]}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 230, paddingHorizontal: 18, paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
        <View style={styles.helloBanner}>
          <Text style={styles.helloBannerText}>
            👋 @{p.name} t’a envoyé un Hello{p.country ? ` depuis ${p.country}` : ''}
          </Text>
        </View>
        <Text style={styles.name}>
          @{p.name}
          {p.age !== null ? `, ${p.age}` : ''}
        </Text>
        <Text style={styles.place}>
          📍 {p.flag} {[p.city, p.country].filter(Boolean).join(', ')} · {timeAgo(at)}
        </Text>
        {!!p.intent && <Text style={styles.intent}>{p.intent}</Text>}
        {!!p.quote && <Text style={styles.quote}>« {p.quote} »</Text>}
        {p.interests.length > 0 && (
          <View style={styles.chips}>
            {p.interests.map((it) => (
              <Chip key={it} label={it} />
            ))}
          </View>
        )}
        <View style={{ height: 6 }} />
        <Answers p={p} />
      </ScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}>
        <GoldButton label={busy ? 'Hello mutuel…' : '👋 Répondre Hello'} onPress={onAccept} disabled={busy} big />
        <OutlineButton label="Ignorer" onPress={onIgnore} style={{ marginTop: 8, height: 46 }} />
      </View>
      <Pressable onPress={onBack} hitSlop={10} style={[styles.back, { top: insets.top + 8 }]}>
        <Ionicons name="chevron-back" size={22} color={colors.white} />
      </Pressable>
      <Pressable onPress={onMenu} hitSlop={10} style={[styles.back, { top: insets.top + 8, left: undefined, right: 12 }]}>
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.white} />
      </Pressable>
    </View>
  );
}

function Pop({ delay, from = 0, children }: { delay: number; from?: number; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(v, { toValue: 1, delay, useNativeDriver: true, speed: 8, bounciness: 12 }).start();
  }, [v, delay]);
  return (
    <Animated.View
      style={{
        opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
        transform: [
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

function Beat({ children }: { children: React.ReactNode }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1.14, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    ).start();
  }, [v]);
  return <Animated.View style={{ transform: [{ scale: v }] }}>{children}</Animated.View>;
}

function Circle({ p, size = 112 }: { p: Persona; size?: number }) {
  return (
    <View style={{ alignItems: 'center', width: size + 30 }}>
      <LinearGradient colors={goldGradient} style={{ padding: 3, borderRadius: size }}>
        <Image source={p.photo} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: worldBg }} />
      </LinearGradient>
      <Text style={styles.circleName} numberOfLines={1}>
        {p.name}
        {p.age ? `, ${p.age}` : ''}
      </Text>
      <Text style={styles.circleCity} numberOfLines={1}>
        {p.flag} {p.city}
      </Text>
    </View>
  );
}

// « Vous vous êtes dit HELLO ! »
export function Celebration({ me, other, onMeet, onLater }: { me: Persona; other: Persona; onMeet: () => void; onLater: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10, paddingHorizontal: 20 }}>
      <Image source={DECOR} style={StyleSheet.absoluteFill} contentFit="cover" />
      <LinearGradient colors={['rgba(8,6,3,0.2)', 'rgba(8,6,3,0.75)', worldBg]} locations={[0, 0.45, 0.8]} style={StyleSheet.absoluteFill} />
      <Confetti />
      <WorldTitle size={22} />
      <Pop delay={100}>
        <Text style={styles.said}>Vous vous êtes dit</Text>
      </Pop>
      <Pop delay={220}>
        <Text style={styles.hello}>HELLO !</Text>
      </Pop>
      <Text style={styles.sub}>Une belle connexion commence{'\n'}peut-être ici…</Text>
      <View style={styles.pair}>
        <Pop delay={300} from={-120}>
          <Circle p={me} />
        </Pop>
        <Pop delay={420} from={120}>
          <Circle p={other} />
        </Pop>
        <View style={styles.heart} pointerEvents="none">
          <Pop delay={650}>
            <Beat>
              <Text style={{ fontSize: 34 }}>❤️</Text>
            </Beat>
          </Pop>
        </View>
      </View>
      <View style={{ flex: 1 }} />
      <View style={styles.steps}>
        {[
          { icon: 'hand-left' as const, text: 'Vous appuyez tous les deux sur « Lancer »' },
          { icon: 'videocam' as const, text: 'Une rencontre vidéo de 60 secondes' },
          { icon: 'sparkles' as const, text: 'Si vous dites tous les deux Connecter, la conversation s’ouvre' },
        ].map((s) => (
          <View key={s.text} style={styles.stepRow}>
            <View style={styles.stepIcon}>
              <Ionicons name={s.icon} size={17} color={colors.gold} />
            </View>
            <Text style={styles.stepText}>{s.text}</Text>
          </View>
        ))}
      </View>
      <GoldButton label="📸 Lancer la rencontre 60 secondes" onPress={onMeet} big style={{ marginTop: 16 }} />
      <OutlineButton label="Plus tard" onPress={onLater} style={{ marginTop: 8, height: 46 }} />
    </View>
  );
}

// Salle d'attente : on se retrouve quand les deux ont appuyé sur « Lancer »
function WaitRoom({ match, other, onCancel }: { match: WorldMatch; other: Persona; onCancel: () => void }) {
  const w = useWorld();
  const insets = useSafeAreaInsets();
  const pulse = useRef(new Animated.Value(0)).current;
  const setReady = w.setReady;
  const id = match.id;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }));
    a.start();
    // « je suis là », renouvelé tant qu'on attend (l'autre personne est prévenue)
    const ping = () => void setReady(id, true).catch(() => {});
    ping();
    const t = setInterval(ping, 45_000);
    return () => {
      a.stop();
      clearInterval(t);
    };
  }, [id, setReady, pulse]);
  const theyWait = isFresh(match.readyOther);
  return (
    <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom + 20 }]}>
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          style={[
            styles.ring,
            {
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }],
            },
          ]}
        />
        <LinearGradient colors={goldGradient} style={{ padding: 3, borderRadius: 80 }}>
          <Image source={other.photo} style={styles.bigPhoto} />
        </LinearGradient>
      </View>
      <Text style={styles.title}>{theyWait ? `${other.name} arrive…` : `En attente de ${other.name}`}</Text>
      <Text style={styles.sub}>
        {theyWait
          ? 'Vous êtes prêts tous les deux. La vidéo démarre.'
          : `On vient de prévenir ${other.name}. Dès que la personne appuie sur « Lancer », votre rencontre de 60 secondes commence. Reste sur cet écran.`}
      </Text>
      <OutlineButton
        label="Annuler"
        onPress={() => {
          void setReady(id, false).catch(() => {});
          onCancel();
        }}
        style={{ alignSelf: 'stretch', marginTop: 30 }}
      />
      <Text style={[styles.sub, { fontSize: 12.5, marginTop: 14 }]}>Tu pourras relancer la rencontre plus tard depuis l’onglet Hellos.</Text>
    </View>
  );
}

// La rencontre vidéo de 60 secondes (caméra et micro des deux personnes, en direct)
function MeetRoom({ match, me, other, onEnd, onMenu }: { match: WorldMatch; me: Persona; other: Persona; onEnd: () => void; onMenu: () => void }) {
  const insets = useSafeAreaInsets();
  const [left, setLeft] = useState(60);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [question, setQuestion] = useState(() => randomIcebreaker());
  const media = useLiveMedia(`meet-${match.id}`, { publish: true, mic: !muted, camera: !camOff, name: me.name });
  // le chrono part quand la vidéo est prête (ou tout de suite si elle n'est pas possible sur ce téléphone)
  const started = !mediaAvailable || media.status === 'on' || media.status === 'error';
  const ended = useRef(false);
  const end = () => {
    if (ended.current) return;
    ended.current = true;
    onEnd();
  };

  useEffect(() => {
    if (!started) return;
    const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    const q = setTimeout(() => setQuestion((x) => randomIcebreaker(x)), 30000);
    return () => {
      clearInterval(t);
      clearTimeout(q);
    };
  }, [started]);
  useEffect(() => {
    if (left === 0) end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  const theirCam = media.cameraOf(other.id);
  const myCam = camOff ? null : media.cameraOf('me');
  const urgent = left <= 10;
  const note = !mediaAvailable
    ? 'La vidéo marche dans l’app installée depuis l’App Store ou Google Play.'
    : media.status === 'connecting'
      ? 'Connexion à la vidéo…'
      : media.status === 'error'
        ? 'La vidéo n’a pas pu démarrer. Vérifie ta connexion et l’accès à la caméra.'
        : null;
  return (
    <View style={{ flex: 1, paddingTop: insets.top + 6, paddingBottom: insets.bottom + 10, paddingHorizontal: 14 }}>
      <View style={styles.meetHead}>
        <Text style={styles.meetTag}>🌍 WORLD HELLO</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable onPress={onMenu} hitSlop={10}>
            <Ionicons name="flag-outline" size={18} color={colors.textDim} />
          </Pressable>
          <View style={[styles.timer, urgent && styles.timerUrgent]}>
            <Text style={[styles.timerText, urgent && { color: '#FF8A7A' }]}>00:{String(left).padStart(2, '0')}</Text>
          </View>
        </View>
      </View>
      {/* barre du temps restant */}
      <View style={styles.timeTrack}>
        <LinearGradient
          colors={urgent ? ['#FF8A7A', '#E5533D'] : goldGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.timeFill, { width: `${(left / 60) * 100}%` }]}
        />
      </View>
      <View style={styles.tiles}>
        <View style={styles.tile}>
          {theirCam ? (
            <CameraFeed trackRef={theirCam} style={StyleSheet.absoluteFill} />
          ) : (
            <Image source={other.photo} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <View style={styles.tileTag}>
            <Text style={styles.tileTagText}>
              {other.flag} {other.name}
            </Text>
          </View>
        </View>
        <View style={styles.tile}>
          {camOff ? (
            <View style={styles.tileOff}>
              <Ionicons name="videocam-off" size={26} color={colors.textDim} />
            </View>
          ) : myCam ? (
            <CameraFeed trackRef={myCam} mirror style={StyleSheet.absoluteFill} />
          ) : (
            <Image source={me.photo} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <View style={styles.tileTag}>
            <Text style={styles.tileTagText}>Toi</Text>
          </View>
        </View>
      </View>
      {note && <Text style={styles.note}>{note}</Text>}
      <View style={styles.ice}>
        <Text style={styles.iceLabel}>BRISE-GLACE</Text>
        <Text style={styles.iceText}>{question}</Text>
      </View>
      <View style={styles.controls}>
        <Control icon={muted ? 'mic-off' : 'mic'} off={muted} onPress={() => setMuted((m) => !m)} />
        <Control icon={camOff ? 'videocam-off' : 'videocam'} off={camOff} onPress={() => setCamOff((c) => !c)} />
        {mediaAvailable && <Control icon="camera-reverse" onPress={() => void media.flipCamera()} />}
        <Control icon="sparkles" onPress={() => setQuestion((x) => randomIcebreaker(x))} />
      </View>
      <Pressable
        onPress={() => {
          tap();
          end();
        }}
        style={styles.endBtn}
      >
        <Text style={styles.endText}>Terminer la rencontre</Text>
      </Pressable>
    </View>
  );
}

function Control({ icon, off, onPress }: { icon: keyof typeof Ionicons.glyphMap; off?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.control, off && styles.controlOff]}
    >
      <Ionicons name={icon} size={21} color={off ? colors.textDim : colors.gold} />
    </Pressable>
  );
}

// Chacun choisit de son côté ; la conversation s'ouvre seulement si les deux disent Connecter
function Decision({
  match,
  other,
  onConnect,
  onPass,
  onClose,
}: {
  match: WorldMatch;
  other: Persona;
  onConnect: () => void;
  onPass: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const pulse = useRef(new Animated.Value(0)).current;
  const waiting = match.decisionMe === 'connect';
  useEffect(() => {
    if (!waiting) return;
    const a = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1200, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [waiting, pulse]);
  return (
    <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom + 20 }]}>
      <LinearGradient colors={goldGradient} style={{ padding: 3, borderRadius: 80 }}>
        <Image source={other.photo} style={styles.bigPhoto} />
      </LinearGradient>
      <Text style={styles.title}>Envie de continuer ?</Text>
      <Text style={styles.sub}>Vous répondez chacun de votre côté. La conversation ne s’ouvre que si vous choisissez tous les deux Connecter.</Text>
      {waiting ? (
        <View style={{ alignItems: 'center', marginTop: 30, alignSelf: 'stretch' }}>
          <Animated.Text style={{ fontSize: 34, opacity: pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, 1, 0.5] }) }}>⏳</Animated.Text>
          <Text style={[styles.sub, { marginTop: 10 }]}>
            En attente de la réponse de {other.name}…{'\n'}On te prévient dès qu’elle arrive.
          </Text>
          <OutlineButton label="Fermer" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 20 }} />
        </View>
      ) : (
        <View style={{ alignSelf: 'stretch', marginTop: 30, gap: 10 }}>
          <GoldButton label="❤️ CONNECTER" onPress={onConnect} big />
          <OutlineButton label="👋 MERCI, AU SUIVANT" onPress={onPass} />
        </View>
      )}
    </View>
  );
}

function Connected({ me, other, onThread, onDiscover }: { me: Persona; other: Persona; onThread: () => void; onDiscover: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom + 20 }]}>
      <Confetti count={28} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pop delay={100} from={-60}>
          <Image source={me.photo} style={styles.midPhoto} />
        </Pop>
        <Beat>
          <Ionicons name="heart" size={30} color={colors.gold} />
        </Beat>
        <Pop delay={200} from={60}>
          <Image source={other.photo} style={styles.midPhoto} />
        </Pop>
      </View>
      <Text style={[styles.title, { color: colors.goldLight }]}>🎉 CONNEXION MUTUELLE</Text>
      <Text style={styles.sub}>{other.name} est maintenant dans tes connexions Zembo Meet.</Text>
      <View style={{ alignSelf: 'stretch', marginTop: 30, gap: 10 }}>
        <GoldButton label="Ouvrir la conversation" onPress={onThread} big />
        <OutlineButton label="Continuer à découvrir" onPress={onDiscover} />
      </View>
    </View>
  );
}

function Over({ onDiscover }: { onDiscover: () => void }) {
  return (
    <View style={styles.center}>
      <Text style={{ fontSize: 54 }}>🌍</Text>
      <Text style={styles.title}>La rencontre est terminée.</Text>
      <Text style={styles.sub}>Le monde est grand : une autre belle connexion t’attend peut-être.</Text>
      <GoldButton label="Découvrir d'autres profils" onPress={onDiscover} style={{ alignSelf: 'stretch', marginTop: 30 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  back: {
    position: 'absolute',
    left: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helloBanner: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: 'rgba(212,175,55,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.55)',
    marginBottom: 12,
  },
  helloBannerText: { color: colors.goldLight, fontSize: 13, fontWeight: '800' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.white, fontSize: 30, fontWeight: '900' },
  place: { color: colors.textDim, fontSize: 13.5, fontWeight: '600', marginTop: 3 },
  intent: { color: colors.goldLight, fontSize: 13, fontWeight: '800', marginTop: 8 },
  quote: { color: colors.text, fontSize: 15, fontStyle: 'italic', lineHeight: 21, marginTop: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginVertical: 12 },
  answer: { padding: 13, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.18)', marginBottom: 8 },
  answerLabel: { color: colors.gold, fontSize: 12, fontWeight: '800' },
  answerValue: { color: colors.text, fontSize: 14, marginTop: 4 },
  bottom: { paddingHorizontal: 18, paddingTop: 10, backgroundColor: worldBg },
  said: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 26 },
  hello: {
    color: colors.goldLight,
    fontSize: 54,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: 2,
    textShadowColor: 'rgba(212,175,55,0.7)',
    textShadowRadius: 18,
  },
  sub: { color: colors.textDim, fontSize: 14, textAlign: 'center', lineHeight: 20, marginTop: 8 },
  pair: { flexDirection: 'row', justifyContent: 'center', gap: 22, marginTop: 26 },
  heart: { position: 'absolute', alignSelf: 'center', top: 40 },
  circleName: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 8 },
  circleCity: { color: colors.textDim, fontSize: 12, marginTop: 1 },
  steps: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.2)' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(212,175,55,0.12)', alignItems: 'center', justifyContent: 'center' },
  stepText: { color: colors.text, fontSize: 13.5, fontWeight: '600', flex: 1 },
  meetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  meetTag: { color: colors.gold, fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  timer: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.45)',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  timerUrgent: { borderColor: 'rgba(229,83,61,0.6)', backgroundColor: 'rgba(229,83,61,0.15)' },
  timerText: { color: colors.gold, fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] },
  timeTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 10, overflow: 'hidden' },
  timeFill: { height: 3 },
  tiles: { flex: 1, flexDirection: 'row', gap: 8, marginTop: 12 },
  tile: { flex: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface2, borderWidth: 1, borderColor: 'rgba(212,175,55,0.3)' },
  tileOff: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tileTag: { position: 'absolute', left: 8, bottom: 8, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)' },
  tileTagText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  ice: { marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: 'rgba(212,175,55,0.1)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.35)' },
  iceLabel: { color: colors.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  iceText: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 5 },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 14 },
  control: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  controlOff: { borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.1)' },
  endBtn: {
    marginTop: 14,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(229,83,61,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(229,83,61,0.5)',
  },
  endText: { color: '#FF8A7A', fontSize: 14.5, fontWeight: '800' },
  ring: { position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 2, borderColor: colors.gold },
  note: { color: colors.textDim, fontSize: 12.5, textAlign: 'center', marginTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26 },
  bigPhoto: { width: 150, height: 150, borderRadius: 75, borderWidth: 3, borderColor: worldBg },
  midPhoto: { width: 96, height: 96, borderRadius: 48, borderWidth: 2.5, borderColor: colors.gold },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 22 },
});
