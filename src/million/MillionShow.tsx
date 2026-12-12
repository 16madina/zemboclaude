// Le Million d'Or : l'écran de l'émission (prototype jouable sans live), d'après la maquette de Madina.
// En haut, deux colonnes : la grande caméra du candidat à gauche, l'échelle des gains (les chiffres) à droite.
// Dessous : la question au milieu, les quatre réponses en 2 × 2, les trois jokers, le chronomètre et « Confirmer ».
// Tout en bas, hors de la vidéo : les commentaires et le champ de saisie.
// L'écran ne fait qu'afficher la partie (`game`) et transmettre les gestes du candidat à l'arbitre (useMillionHost).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../lib/session';
import { Avatar } from '../lib/profiles';
import { hx } from '../live/quiet';
import { CameraPreview, mediaAvailable } from '../live/media';
import { useSfx } from '../games/sfx';
import { ChatInput, FadeIn, LiveChat, Sheet, Toast, faceOf, useLiveChat, useToast } from '../talk/LiveKit';
import { HOSTS } from '../champions/hosts';
import { JOKERS, canJoker, earned, timeLeft, type Game, type JokerId, type Person } from './engine';
import { LETTERS } from './lines';
import { LADDER, MILLION_RULES as R, fmt, pointsOf, safePoints } from './rules';
import { useMillionHost, type MillionEvent } from './useMillionHost';
import { AnswerButton, JOKER_INFO, JokerButton, TimerBar, type AnswerState } from './ui/Buttons';
import { GOLD, GOLD2, INK, Ladder } from './ui/Ladder';

export type MillionStart = {
  title: string;
  host: 'deena' | 'yves';
  camera: boolean;
  mic: boolean;
  visibility: 'public' | 'amis';
  /** nombre de questions : 5 pour l'essai, 15 pour la partie complète */
  total: number;
};

// Prototype sans live : le public et les amis sont virtuels
const PUBLIC: Person[] = ['Awa', 'Ibrahim', 'Sophie', 'Fatou', 'Karim', 'Grace'].map((n) => ({ id: `public-${n}`, name: n }));
const FRIENDS: Person[] = ['Mariam', 'Yann', 'Nadia', 'Malik', 'Chloé'].map((n) => ({ id: `ami-${n}`, name: n }));
const CHAT0: [string, string][] = [
  ['Awa', 'Allez {name} ! 🔥'],
  ['Sophie', 'Tu peux le faire ! 💪'],
];
const AUTO: [string, string][] = [
  ['Ibrahim', 'Garde tes jokers pour la fin !'],
  ['Fatou', 'Le suspense… 😬'],
  ['Karim', 'Je connais la réponse 👀'],
  ['Grace', 'Trop fort {name} 👏'],
  ['Awa', 'Prends ton temps'],
  ['Sophie', 'On est tous avec toi 💛'],
  ['Ibrahim', 'Direction le million !'],
];

/** Une question courte s'écrit en grand ; une longue en plus petit, sur trois lignes au plus */
const questionFont = (text: string) =>
  text.length <= 48 ? { fontSize: 19, lineHeight: 24 } : text.length <= 92 ? { fontSize: 17, lineHeight: 21 } : { fontSize: 15, lineHeight: 19 };

function useNow(active: boolean, every = 150) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [active, every]);
  return now;
}

function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}

export function MillionStage({ start, onClose }: { start: MillionStart; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const { user, profile } = useSession();
  const player = useMemo<Person>(
    () => ({ id: user?.uid ?? 'moi', name: profile?.prenom?.trim() || profile?.pseudo || 'Candidat' }),
    [user?.uid, profile?.prenom, profile?.pseudo],
  );
  const [muted, setMuted] = useState(false);
  const sfx = useSfx(true);
  const toast = useToast();
  const chat = useLiveChat(
    CHAT0.map(([u, t]) => [u, t.replace('{name}', player.name)] as [string, string]),
    AUTO.map(([u, t]) => [u, t.replace('{name}', player.name)] as [string, string]),
    5200,
  );

  // ce qui vient de se passer : sons, vibrations, grandes annonces à l'écran
  const [pop, setPop] = useState<{ id: number; points: number; safe: boolean } | null>(null);
  const [party, setParty] = useState(false);
  const popId = useRef(0);
  const onEvent = useCallback(
    (e: MillionEvent) => {
      switch (e.kind) {
        case 'question':
          sfx('turn');
          setParty(false);
          break;
        case 'select':
          sfx('key');
          void hx.selectionAsync().catch(() => {});
          break;
        case 'locked':
          sfx('near');
          void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          break;
        case 'right':
          sfx(e.safe ? 'win' : 'ok');
          void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setPop({ id: ++popId.current, points: e.points, safe: e.safe });
          break;
        case 'wrong':
          sfx('bad');
          void hx.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          break;
        case 'timeout':
          sfx('fail');
          void hx.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          break;
        case 'joker':
          sfx('near');
          break;
        case 'helper':
          if (e.joined) sfx('turn');
          else toast.show(`${e.name} n’est pas disponible. Choisis quelqu’un d’autre.`);
          break;
        case 'helpOver':
          if (e.why === 'nobody') toast.show('Personne n’est monté : ton joker reste disponible.');
          break;
        case 'won':
          sfx('win');
          setParty(true);
          break;
        case 'walk':
          sfx('ok');
          break;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sfx],
  );

  const m = useMillionHost({ total: start.total, player, host: start.host, muted, onEvent });
  const g = m.game;
  const help = g.help;
  const live = help?.stage === 'live';
  const now = useNow(g.phase === 'question' || g.phase === 'locked');
  const left = timeLeft(g, now);
  const running = g.phase === 'question' && !!g.endsAt;
  const warn = running && left <= R.warnSec * 1000;
  // les cinq dernières secondes : un tic par seconde
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (warn && secs > 0) sfx('tick');
  }, [warn, secs, sfx]);

  // ── mise en page (maquette de Madina) ──
  const pad = 10;
  const gap = 6;
  const inner = W - pad * 2;
  const headerH = 36;
  const infoH = 30;
  const questionH = 62;
  const answerH = 42;
  const jokerH = 42;
  const rowH = 36;
  const inputH = 44 + Math.max(insets.bottom, 10);
  const fixedNoChat = headerH + infoH + questionH + answerH * 2 + gap + jokerH + rowH + inputH + gap * 8;
  // les commentaires : trois lignes si la place le permet, sinon deux
  const chatLines = H - insets.top - fixedNoChat - 3 * 24 >= 320 ? 3 : 2;
  const chatH = chatLines * 24;
  const zoneH = Math.max(220, Math.min(H - insets.top - fixedNoChat - chatH, W * 1.0));
  // la caméra est la vedette, à gauche ; les chiffres à droite
  const camW = Math.round(inner * 0.56);
  const ladderW = inner - camW - 8;
  const guestH = live ? Math.round(zoneH * 0.3) : 0;
  const camH = zoneH - (live ? guestH + gap : 0);
  const answerW = (inner - gap) / 2;
  const jokerW = (inner - gap * 2) / 3;
  const kb = useKeyboardHeight();

  const answering = g.phase === 'question' && !help;
  const stateOf = (i: number): AnswerState => {
    if (g.hidden.includes(i)) return 'hidden';
    if (g.phase === 'question' && i >= g.open) return 'closed';
    if (g.correct !== null && (g.phase === 'reveal' || g.phase === 'climb' || g.phase === 'results')) {
      if (i === g.correct) return 'right';
      if (i === g.locked) return 'wrong';
      return 'dim';
    }
    if (g.locked !== null) return i === g.locked ? 'locked' : 'dim';
    if (g.selected === i) return 'selected';
    return 'idle';
  };

  const askWalk = () => {
    const pts = earned(g);
    Alert.alert(
      'T’arrêter là ?',
      pts
        ? `Tu as actuellement ${fmt(pts)} points. Souhaites-tu terminer ta partie et conserver ces points ?`
        : 'Tu n’as pas encore de points. Souhaites-tu vraiment terminer ta partie ?',
      [
        { text: 'Continuer à jouer', style: 'cancel' },
        { text: 'M’arrêter', style: 'destructive', onPress: m.walk },
      ],
    );
  };
  const askClose = () => {
    if (g.phase === 'seated' || g.phase === 'results' || g.phase === 'waiting') return onClose();
    Alert.alert('Quitter Le Million d’Or ?', 'Ta partie en cours sera perdue.', [
      { text: 'Rester', style: 'cancel' },
      { text: 'Quitter', style: 'destructive', onPress: onClose },
    ]);
  };

  const showQuestion = !!g.q && g.phase !== 'seated' && g.phase !== 'waiting' && g.phase !== 'intro';
  // la question s'écrit mot à mot, au rythme de la voix : on ne peut pas la lire avant que l'animateur la dise
  const words = useMemo(() => (g.q ? g.q.text.split(' ') : []), [g.q]);
  const typing = g.phase === 'question' && g.open === 0;
  const saidWords = !typing ? words.length : g.saidAt ? Math.min(words.length, Math.floor(((now - g.saidAt) / 1000) * R.readWps) + 1) : 0;
  const said = words.slice(0, saidWords).join(' ');
  const unsaid = saidWords < words.length ? `${saidWords ? ' ' : ''}${words.slice(saidWords).join(' ')}` : '';
  const hostName = HOSTS[start.host].name;

  return (
    <View style={styles.root}>
      <Backdrop />
      <View style={{ paddingTop: insets.top, paddingHorizontal: pad, flex: 1 }}>
        {/* ── en-tête : Zembo, le titre, la voix et la sortie ── */}
        <View style={[styles.header, { height: headerH }]}>
          <Image source={require('../../assets/brand/zembo-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Zembo" />
          <View style={styles.titleBox} pointerEvents="none">
            <MaterialCommunityIcons name="crown" size={13} color={GOLD} style={{ marginBottom: -4 }} />
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              Le Million d’Or
            </Text>
          </View>
          <View style={styles.headerBtns}>
            <Pressable
              onPress={() => setMuted((v) => !v)}
              hitSlop={8}
              style={styles.round}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Remettre la voix de l’animateur' : 'Couper la voix de l’animateur'}
            >
              <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={17} color="#fff" />
            </Pressable>
            <Pressable onPress={askClose} hitSlop={8} style={styles.round} accessibilityRole="button" accessibilityLabel="Quitter">
              <Ionicons name="close" size={19} color="#fff" />
            </Pressable>
          </View>
        </View>

        {/* ── la grande caméra du candidat à gauche, les chiffres à droite ── */}
        <View style={{ height: zoneH, marginTop: gap, flexDirection: 'row', gap: 8 }}>
          <View style={{ width: camW, gap }}>
            <FramedCam
              width={camW}
              height={camH}
              uid={user?.uid ?? null}
              name={player.name}
              points={earned(g)}
              camera={start.camera}
              mic={start.mic}
              verdict={g.phase === 'reveal' ? g.verdict : null}
              host={hostName}
              speaking={m.speaking}
            />
            {live && help?.helper && (
              <GuestCam
                width={camW}
                height={guestH}
                name={help.helper.name}
                label={help.joker === 'crowd' ? 'Aide du public' : 'Ami en renfort'}
                secs={Math.max(0, Math.ceil((help.until - now) / 1000))}
                onEnd={m.stopHelp}
              />
            )}
          </View>
          <View pointerEvents="none">
            <Ladder
              width={ladderW}
              height={zoneH}
              total={LADDER.length}
              level={g.phase === 'question' || g.phase === 'locked' || g.phase === 'reveal' ? g.level : 0}
              passed={g.right}
              party={party}
            />
          </View>
        </View>

        {g.phase === 'seated' || g.phase === 'waiting' || g.phase === 'intro' ? (
          <Welcome name={player.name} total={g.total} host={hostName} started={g.phase === 'intro'} onReady={m.ready} />
        ) : (
          <>
            {/* ── le numéro de la question et son enjeu ; « M'arrêter » à côté ── */}
            <View style={{ height: infoH, marginTop: gap + 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap }}>
              <Pressable
                onPress={askWalk}
                disabled={!answering}
                style={[styles.walk, { height: infoH, opacity: answering ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel="M’arrêter et conserver mes points"
              >
                <Ionicons name="exit-outline" size={14} color="rgba(255,255,255,0.85)" />
                <Text style={styles.walkText}>M’arrêter</Text>
              </Pressable>
              <View style={[styles.info, { height: infoH }]}>
                <Text style={styles.infoText} numberOfLines={1}>
                  Question {g.level} / {g.total}
                </Text>
                <View style={styles.infoBar} />
                <Text style={[styles.infoText, { color: GOLD, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  Pour {fmt(pointsOf(g.level))} points
                </Text>
              </View>
            </View>

            {/* ── la question, au milieu, sans panneau ── */}
            <View style={{ height: questionH, justifyContent: 'center', marginTop: gap }}>
              {showQuestion && (
                <Text
                  key={g.q!.id}
                  style={[styles.question, questionFont(g.q!.text)]}
                  numberOfLines={3}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  accessibilityRole="header"
                  accessibilityLabel={said}
                >
                  {said}
                  {!!unsaid && <Text style={{ color: 'transparent' }}>{unsaid}</Text>}
                </Text>
              )}
            </View>

            {/* ── les quatre réponses, en deux lignes de deux ── */}
            <View style={{ marginTop: gap, gap }}>
              {[0, 2].map((row) => (
                <View key={row} style={{ flexDirection: 'row', gap }}>
                  {[row, row + 1].map((i) => (
                    <AnswerButton
                      key={i}
                      letter={LETTERS[i]}
                      text={showQuestion ? g.q!.choices[i] : ''}
                      state={showQuestion ? stateOf(i) : 'dim'}
                      width={answerW}
                      height={answerH}
                      onPress={g.phase === 'question' ? () => m.pick(i) : undefined}
                    />
                  ))}
                </View>
              ))}
            </View>

            {/* ── les trois jokers ── */}
            <View style={{ flexDirection: 'row', gap, marginTop: gap + 2 }}>
              {JOKERS.map((id) => (
                <JokerButton
                  key={id}
                  id={id}
                  used={g.used.includes(id)}
                  active={help?.joker === id}
                  width={jokerW}
                  height={jokerH}
                  onPress={canJoker(g, id) ? () => m.joker(id) : undefined}
                />
              ))}
            </View>

            {/* ── le chronomètre et « Confirmer » (pendant une aide : l'avis de l'invité) ── */}
            <View style={{ height: rowH, marginTop: gap + 2, flexDirection: 'row', gap, alignItems: 'center' }}>
              {live ? (
                <View style={styles.advice}>
                  <Ionicons name="chatbubble-ellipses" size={16} color={GOLD} />
                  <Text style={styles.adviceText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {m.advice ? `${help?.helper?.name} : « ${m.advice} »` : `${help?.helper?.name} réfléchit…`}
                  </Text>
                </View>
              ) : (
                <>
                  <TimerBar leftMs={left} totalMs={R.answerSec * 1000} running={running} warn={warn} height={rowH} />
                  <Pressable
                    onPress={m.lock}
                    disabled={!answering || g.selected === null}
                    style={({ pressed }) => [
                      { width: Math.round(inner * 0.42), height: rowH, opacity: answering && g.selected !== null ? 1 : 0.38 },
                      pressed && { transform: [{ scale: 0.98 }] },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Confirmer ma réponse"
                  >
                    <LinearGradient colors={['#FFF0B8', '#E9B949', '#B8862B']} style={[styles.confirm, { borderRadius: rowH / 2 }]}>
                      <Ionicons name="checkmark-circle" size={17} color={INK} />
                      <Text style={styles.confirmText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {g.selected !== null && answering ? `Confirmer la ${LETTERS[g.selected]}` : 'Confirmer'}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                </>
              )}
            </View>
          </>
        )}
      </View>

      {/* ── tout en bas, hors de la vidéo : les commentaires ── */}
      <View style={[styles.comments, { left: pad, right: pad, bottom: inputH + 2, height: chatH }]} pointerEvents="none">
        <LiveChat msgs={chat.msgs} max={chatLines} style={{ width: '100%', paddingLeft: 0, marginBottom: 0, gap: 4 }} />
      </View>
      <View style={[styles.inputBar, { bottom: kb, backgroundColor: kb ? '#070920' : 'transparent', paddingTop: kb ? 8 : 0 }]}>
        <ChatInput onSend={(t) => chat.push(profile?.pseudo || player.name, t, true)} placeholder="Écrire un commentaire…" />
      </View>

      {/* ── grandes annonces ── */}
      {pop && <BigPop key={pop.id} points={pop.points} safe={pop.safe} top={insets.top + headerH + zoneH * 0.3} />}
      {party && g.kept === 1_000_000 && <Confetti width={W} height={H} />}
      {g.phase === 'results' && (
        <Results
          game={g}
          name={player.name}
          top={insets.top + headerH + gap + zoneH + gap}
          bottom={Math.max(insets.bottom, 10) - 2}
          trial={g.total < R.full}
          onReplay={m.replay}
          onClose={onClose}
        />
      )}

      {/* ── joker avec un invité : choisir quelqu'un ── */}
      <Sheet
        open={!!help && help.stage !== 'live'}
        onClose={m.stopHelp}
        title={help?.joker === 'friend' ? 'Un ami en renfort' : 'L’aide du public'}
        subtitle={
          help?.stage === 'invite'
            ? `Invitation envoyée à ${help.helper?.name}… (${Math.max(0, Math.ceil((help.until - now) / 1000))} s)`
            : `Choisis qui inviter sur scène. Il te reste ${help ? Math.max(0, Math.ceil((help.giveUpAt - now) / 1000)) : 0} s.`
        }
      >
        <Text style={styles.sheetNote}>
          Essai sans live : {help?.joker === 'friend' ? 'ces amis sont virtuels' : 'ce public est virtuel'}. En live, la personne monte vraiment sur scène, avec sa caméra
          et son micro.
        </Text>
        {(help?.joker === 'friend' ? FRIENDS : PUBLIC).map((p) => {
          const refused = !!help?.refused.includes(p.id);
          const asked = help?.stage === 'invite' && help.helper?.id === p.id;
          const off = refused || help?.stage === 'invite';
          return (
            <View key={p.id} style={styles.person}>
              <Image source={faceOf(p.name, 96)} style={styles.personFace} />
              <View style={{ flex: 1 }}>
                <Text style={styles.personName}>{p.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View style={[styles.dot, { backgroundColor: refused ? '#8A8FA6' : '#35D06B' }]} />
                  <Text style={styles.personSub}>{refused ? 'Pas disponible' : asked ? 'Invitation en cours…' : 'Disponible'}</Text>
                </View>
              </View>
              <Pressable
                onPress={() => m.inviteHelper(p)}
                disabled={off}
                style={[styles.inviteBtn, off && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={`Inviter ${p.name}`}
              >
                <Text style={styles.inviteText}>{asked ? '…' : 'Inviter'}</Text>
              </Pressable>
            </View>
          );
        })}
      </Sheet>
      <Toast text={toast.text} top={insets.top + headerH + 12} />
    </View>
  );
}

// ───────────────────────── Décor ─────────────────────────

function Backdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#02030F', '#0A0F45', '#070A2C', '#02030F']} locations={[0, 0.32, 0.62, 1]} style={StyleSheet.absoluteFill} />
      {/* deux faisceaux de projecteurs, très légers */}
      <LinearGradient colors={['rgba(120,90,255,0.32)', 'rgba(120,90,255,0)']} style={[styles.beam, { left: '8%', transform: [{ rotate: '14deg' }] }]} />
      <LinearGradient colors={['rgba(70,120,255,0.28)', 'rgba(70,120,255,0)']} style={[styles.beam, { right: '10%', transform: [{ rotate: '-16deg' }] }]} />
    </View>
  );
}

// ───────────────────────── Caméras ─────────────────────────

/** La grande caméra du candidat (maquette) : photo de profil en attendant l'image, nom et points en bas */
function FramedCam({
  width,
  height,
  uid,
  name,
  points,
  camera,
  mic,
  verdict,
  host,
  speaking,
}: {
  width: number;
  height: number;
  uid: string | null;
  name: string;
  points: number;
  camera: boolean;
  mic: boolean;
  verdict: Game['verdict'];
  host: string;
  speaking: boolean;
}) {
  // bonne réponse : un halo vert passe sur la caméra ; mauvaise : rouge
  const flash = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!verdict) return;
    flash.setValue(0);
    Animated.sequence([
      Animated.timing(flash, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.timing(flash, { toValue: 0, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [verdict, flash]);
  const face = Math.min(width * 0.6, height * 0.5);
  const showCam = camera && mediaAvailable;
  return (
    <View style={[styles.cam, { width, height }]}>
      <LinearGradient colors={['#2A1C7A', '#131A5E', '#060828']} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingBottom: 56 }]}>
        <View style={{ borderRadius: face, borderWidth: 2, borderColor: GOLD, padding: 3 }}>
          <Avatar uid={uid} name={name} size={face} />
        </View>
      </View>
      {showCam && <CameraPreview active style={StyleSheet.absoluteFill as object} />}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: verdict === 'right' ? 'rgba(60,220,120,0.45)' : 'rgba(255,70,80,0.45)', opacity: flash }]}
      />
      <View style={[styles.badges, { top: 8, left: 8, right: 8, flexWrap: 'wrap' }]} pointerEvents="none">
        <View style={styles.trial}>
          <Text style={styles.trialText}>ESSAI</Text>
        </View>
        <View style={styles.micDot} accessibilityLabel={mic ? 'Micro allumé' : 'Micro coupé'}>
          <Ionicons name={mic ? 'mic' : 'mic-off'} size={13} color={mic ? '#fff' : '#FF9A9A'} />
        </View>
        <VoiceTag speaking={speaking} label={host} />
      </View>
      <View style={styles.camFoot} pointerEvents="none">
        <View style={styles.camName}>
          <Text style={styles.nameText} numberOfLines={1}>
            {name}
          </Text>
        </View>
        <LinearGradient colors={['#FFF0B8', '#E9B949', '#B8862B']} style={styles.camPoints}>
          <Text style={styles.camPointsText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {fmt(points)} points
          </Text>
        </LinearGradient>
      </View>
    </View>
  );
}

/** La voix de l'animateur : quatre barres qui dansent quand il parle */
const VOICE_BARS = [0.5, 1, 0.7, 0.9];
function VoiceTag({ speaking, label }: { speaking: boolean; label: string }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!speaking) {
      t.stopAnimation();
      t.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 700, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [speaking, t]);
  return (
    <View style={styles.voice} accessibilityLabel={speaking ? `${label} parle` : `${label}, à l’animation`}>
      <View style={styles.voiceBars}>
        {VOICE_BARS.map((h, i) => (
          <Animated.View
            key={i}
            style={[
              styles.voiceBar,
              { opacity: speaking ? 1 : 0.5 },
              {
                transform: [
                  {
                    scaleY: speaking ? t.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [h * 0.4, h, h * 0.5, VOICE_BARS[(i + 2) % 4], h * 0.4] }) : 0.3,
                  },
                ],
              },
            ]}
          />
        ))}
      </View>
      <Text style={styles.voiceText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** L'invité d'un joker : une petite caméra sous celle du candidat, jamais devant la question ni l'échelle */
function GuestCam({ width, height, name, label, secs, onEnd }: { width: number; height: number; name: string; label: string; secs: number; onEnd: () => void }) {
  const face = height - 14;
  return (
    <FadeIn style={[styles.guest, { width, height }]}>
      <Image source={faceOf(name, 160)} style={{ width: face, height: face, borderRadius: 10, borderWidth: 1.5, borderColor: GOLD }} />
      <View style={{ flex: 1, justifyContent: 'center', gap: 2 }}>
        <Text style={styles.guestName} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.guestLabel} numberOfLines={1}>
          {label}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <View style={styles.guestTimer}>
            <Ionicons name="stopwatch-outline" size={12} color={GOLD} />
            <Text style={styles.guestSecs}>{secs} s</Text>
          </View>
          <Pressable onPress={onEnd} hitSlop={8} style={styles.guestEnd} accessibilityRole="button" accessibilityLabel="Terminer l’aide">
            <Text style={styles.guestEndText}>Terminer</Text>
          </Pressable>
        </View>
      </View>
    </FadeIn>
  );
}

// ───────────────────────── Accueil, annonces, résultat ─────────────────────────

function Welcome({ name, total, host, started, onReady }: { name: string; total: number; host: string; started: boolean; onReady: () => void }) {
  return (
    <View style={styles.welcome}>
      <Text style={styles.welcomeTitle}>Bienvenue {name} !</Text>
      <Text style={styles.welcomeText}>
        {total} questions, 3 jokers
        {total >= R.full ? ', un objectif : atteindre le million.' : ' : un essai pour découvrir le jeu.'}
        {'\n'}
        {host} lit chaque question. Touche une réponse, puis confirme.
      </Text>
      {started ? (
        <Text style={styles.welcomeGo}>C’est parti…</Text>
      ) : (
        <Pressable
          onPress={onReady}
          style={({ pressed }) => [{ alignSelf: 'stretch' }, pressed && { transform: [{ scale: 0.98 }] }]}
          accessibilityRole="button"
          accessibilityLabel="Je suis prêt"
        >
          <LinearGradient colors={['#FFF0B8', '#E9B949', '#B8862B']} style={styles.readyBtn}>
            <Text style={styles.readyText}>Je suis prêt</Text>
          </LinearGradient>
        </Pressable>
      )}
    </View>
  );
}

/** Le montant gagné, en grand, quelques instants */
function BigPop({ points, safe, top }: { points: number; safe: boolean; top: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
      Animated.delay(safe ? 1900 : 1300),
      Animated.timing(v, { toValue: 0, duration: 320, useNativeDriver: true }),
    ]).start();
  }, [v, safe]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pop,
        {
          top,
          opacity: v,
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
        },
      ]}
    >
      <View style={styles.popCard}>
        <Text style={styles.popPoints} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
          {fmt(points)}
        </Text>
        <Text style={styles.popLabel}>POINTS</Text>
        {safe && (
          <View style={styles.popSafe}>
            <Ionicons name="shield-checkmark" size={15} color={INK} />
            <Text style={styles.popSafeText}>PALIER SÉCURISÉ</Text>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

const CONFETTI = ['#F3D27A', '#FFFFFF', '#4C7DFF', '#FF6B9A', '#4BE083', '#E9B949'];
function Confetti({ width, height }: { width: number; height: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        x: Math.random() * width,
        d: 2200 + Math.random() * 2200,
        delay: Math.random() * 1800,
        c: CONFETTI[i % CONFETTI.length],
        s: 6 + Math.random() * 6,
      })),
    [width],
  );
  const v = useRef(pieces.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = v.map((a, i) => Animated.loop(Animated.timing(a, { toValue: 1, duration: pieces[i].d, easing: Easing.linear, useNativeDriver: true })));
    const waits = loops.map((l, i) => setTimeout(() => (v[i].setValue(0), l.start()), pieces[i].delay));
    return () => {
      waits.forEach(clearTimeout);
      loops.forEach((l) => l.stop());
    };
  }, [v, pieces]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: p.x,
            top: -20,
            width: p.s,
            height: p.s * 1.6,
            borderRadius: 2,
            backgroundColor: p.c,
            transform: [
              { translateY: v[i].interpolate({ inputRange: [0, 1], outputRange: [0, height + 40] }) },
              { rotate: v[i].interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${i % 2 ? 540 : -540}deg`] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

function Results({
  game: g,
  name,
  top,
  bottom,
  trial,
  onReplay,
  onClose,
}: {
  game: Game;
  name: string;
  top: number;
  bottom: number;
  trial: boolean;
  onReplay: () => void;
  onClose: () => void;
}) {
  const million = g.outcome === 'won' && g.kept === 1_000_000;
  const head = million
    ? 'MILLIONNAIRE ZEMBO'
    : g.outcome === 'won'
      ? 'Essai réussi !'
      : g.outcome === 'walk'
        ? 'Tu t’arrêtes là'
        : g.verdict === 'timeout'
          ? 'Temps écoulé'
          : 'Fin de la partie';
  const answer = g.q && g.correct !== null ? `${LETTERS[g.correct]} : ${g.q.choices[g.correct]}` : null;
  const used = g.used.map((j: JokerId) => JOKER_INFO[j].label.replace('\n', ' '));
  return (
    <FadeIn style={[styles.results, { top, bottom }]}>
      <LinearGradient colors={['#141C66', '#090D38', '#05061C']} style={[StyleSheet.absoluteFill, { borderRadius: 22 }]} />
      {million && <MaterialCommunityIcons name="crown" size={34} color={GOLD} />}
      <Text style={[styles.resHead, million && { color: GOLD, fontSize: 24 }]}>{head}</Text>
      <Text style={styles.resName}>{name}</Text>
      <Text style={styles.resPoints} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {fmt(g.kept)} <Text style={{ fontSize: 18 }}>points</Text>
      </Text>
      <View style={styles.resGrid}>
        <Stat label="Dernière question" value={`${g.level} / ${g.total}`} />
        <Stat label="Bonnes réponses" value={String(g.right)} />
        <Stat label="Jokers utilisés" value={used.length ? `${used.length} / 3` : 'Aucun'} />
      </View>
      {g.outcome !== 'won' && answer && <Text style={styles.resNote}>La bonne réponse était {answer}.</Text>}
      {g.outcome === 'lost' && (
        <Text style={styles.resNote}>
          {g.kept ? `Ton dernier palier de sécurité : ${fmt(safePoints(g.right))} points.` : 'Tu n’avais pas encore atteint de palier de sécurité.'}
        </Text>
      )}
      {trial && (
        <Text style={styles.resNote}>
          Essai à {g.total} questions : la partie complète en compte {R.full}.
        </Text>
      )}
      <View style={{ flex: 1 }} />
      <Pressable onPress={onReplay} style={({ pressed }) => [{ alignSelf: 'stretch' }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
        <LinearGradient colors={['#FFF0B8', '#E9B949', '#B8862B']} style={styles.readyBtn}>
          <Text style={styles.readyText}>Rejouer</Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onClose} style={styles.resClose} accessibilityRole="button">
        <Text style={styles.resCloseText}>Fermer</Text>
      </Pressable>
    </FadeIn>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#02030F' },
  beam: { position: 'absolute', top: -60, width: 150, height: 520 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 74, height: 26 },
  titleBox: { position: 'absolute', left: 80, right: 80, alignItems: 'center' },
  title: { color: GOLD, fontSize: 21, fontWeight: '900', fontStyle: 'italic', textShadowColor: 'rgba(233,185,73,0.7)', textShadowRadius: 8 },
  headerBtns: { flexDirection: 'row', gap: 8 },
  round: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },

  cam: { borderRadius: 18, overflow: 'hidden', borderWidth: 1.5, borderColor: '#4C7DFF', backgroundColor: '#060828' },
  camFoot: { position: 'absolute', left: 8, right: 8, bottom: 8, alignItems: 'center' },
  camName: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(5,6,28,0.9)',
    borderWidth: 1,
    borderColor: GOLD,
    marginBottom: -3,
    zIndex: 1,
    maxWidth: '92%',
  },
  camPoints: { alignSelf: 'stretch', marginHorizontal: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 16, alignItems: 'center' },
  camPointsText: { color: INK, fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] },
  badges: { position: 'absolute', flexDirection: 'row', gap: 6, alignItems: 'center' },
  trial: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: GOLD, backgroundColor: 'rgba(5,6,28,0.75)' },
  trialText: { color: GOLD, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  micDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(5,6,28,0.75)', alignItems: 'center', justifyContent: 'center' },
  voice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: GOLD,
    backgroundColor: 'rgba(5,6,28,0.75)',
  },
  voiceBars: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 14 },
  voiceBar: { width: 2.5, height: 14, borderRadius: 2, backgroundColor: GOLD },
  voiceText: { color: GOLD, fontSize: 11, fontWeight: '900', fontStyle: 'italic' },
  comments: { position: 'absolute', justifyContent: 'flex-end', overflow: 'hidden' },
  nameText: { color: '#fff', fontSize: 14, fontWeight: '900' },

  guest: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, borderRadius: 14, borderWidth: 1.5, borderColor: GOLD, backgroundColor: 'rgba(8,11,48,0.95)' },
  guestName: { color: '#fff', fontSize: 14, fontWeight: '900' },
  guestLabel: { color: GOLD, fontSize: 11, fontWeight: '800' },
  guestTimer: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  guestSecs: { color: '#fff', fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] },
  guestEnd: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.14)' },
  guestEndText: { color: '#fff', fontSize: 11, fontWeight: '800' },

  info: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1.2,
    borderColor: GOLD,
    backgroundColor: 'rgba(5,6,28,0.8)',
  },
  infoText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  infoBar: { width: 1.5, height: 13, backgroundColor: GOLD2 },
  question: { color: '#fff', fontWeight: '900', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },

  walk: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  walkText: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '800' },
  confirm: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12 },
  confirmText: { color: INK, fontSize: 15, fontWeight: '900' },
  advice: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: GOLD,
    backgroundColor: 'rgba(8,11,48,0.95)',
  },
  adviceText: { flex: 1, color: '#fff', fontSize: 13, fontWeight: '800', fontStyle: 'italic' },

  inputBar: { position: 'absolute', left: 0, right: 0 },

  welcome: { marginTop: 16, alignItems: 'center', gap: 10, paddingHorizontal: 6 },
  welcomeTitle: { color: GOLD, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  welcomeText: { color: '#fff', fontSize: 14, lineHeight: 20, textAlign: 'center', fontWeight: '600' },
  welcomeGo: { color: GOLD, fontSize: 18, fontWeight: '900', marginTop: 8 },
  readyBtn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  readyText: { color: INK, fontSize: 17, fontWeight: '900' },

  pop: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  popCard: {
    alignItems: 'center',
    maxWidth: '88%',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: GOLD,
    backgroundColor: 'rgba(3,4,20,0.88)',
  },
  popPoints: { color: GOLD, fontSize: 54, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 12, fontVariant: ['tabular-nums'] },
  popLabel: { color: '#fff', fontSize: 16, fontWeight: '900', letterSpacing: 4, marginTop: -6, textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 8 },
  popSafe: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: GOLD },
  popSafeText: { color: INK, fontSize: 13, fontWeight: '900', letterSpacing: 1 },

  results: {
    position: 'absolute',
    left: 10,
    right: 10,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: GOLD,
    padding: 16,
    alignItems: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  resHead: { color: '#fff', fontSize: 20, fontWeight: '900', textAlign: 'center' },
  resName: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '700' },
  resPoints: { color: GOLD, fontSize: 40, fontWeight: '900', fontVariant: ['tabular-nums'] },
  resGrid: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginVertical: 8 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  statValue: { color: '#fff', fontSize: 17, fontWeight: '900' },
  statLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  resNote: { color: 'rgba(255,255,255,0.8)', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  resClose: { paddingVertical: 10 },
  resCloseText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '800', textDecorationLine: 'underline' },

  sheetNote: { color: 'rgba(247,241,225,0.62)', fontSize: 12, lineHeight: 17, marginBottom: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  personFace: { width: 42, height: 42, borderRadius: 21 },
  personName: { color: '#F7F1E1', fontSize: 15, fontWeight: '800' },
  personSub: { color: 'rgba(247,241,225,0.62)', fontSize: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  inviteBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: GOLD },
  inviteText: { color: INK, fontSize: 13, fontWeight: '900' },
});
