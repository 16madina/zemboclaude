import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Keyboard } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { auth } from '../lib/firebase';
import { useSession } from '../lib/session';
import { Avatar } from '../lib/profiles';
import { showMenu, useSafety } from '../lib/safety';
import { useKeyboardOpen } from '../lib/keyboard';
import { GIFTS } from '../lib/features';
import { CameraFeed, useLiveMedia } from '../live/media';
import { roomOf, sendLiveMessage, useHostOnAir, useLiveChatFeed, useOnAirLive, useWatching, type OnAirLive } from '../live/onair';
import { showLiveInfo, useChatAccess } from '../live/chatAccess';
import { useStage } from '../live/stage';
import { InviteSheet } from '../live/InviteSheet';
import { LiveShareSheet } from '../live/LiveShareSheet';
import { useModeration } from '../live/mod/Moderation';
import { ModBadge } from '../live/mod/ModBadge';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { useFollows } from '../post/social';
import { FadeIn, LiveBadge, Pill, Sheet, TINTS, Toast, tap, useFloaters, useToast } from '../talk/LiveKit';
import { CountNumber } from '../talk/SlamTherapie';
import { SlamActionSheet } from '../talk/SlamSheets';
import { useKaraokeCatalog } from './catalog';
import { deviceTerritory } from './catalog/MusicCatalogService';
import { modeName } from './KaraokeSetup';
import { activeIndex, battleReady, canVote, voteSecondsLeft } from './session/battle';
import { countdownDigit, isLive, isOver } from './session/performance';
import { canAsk, nextUp, positionOf, waiting } from './session/queue';
import { onStageUids } from './session/session';
import { useKaraokePlayback } from './session/useKaraokePlayback';
import { useKaraokeSession } from './session/useKaraokeSession';
import type { KaraokeRoomConfig, Singer, SongRef } from './types';
import { AudioSettingsSheet, QueueSheet } from './ui/KaraokeSheets';
import { LyricsView, useLyricsFrame } from './ui/LyricsView';
import { SongPicker } from './ui/SongPicker';

// La salle de karaoké en direct.
// Elle repose sur les briques communes des lives de Zembo : salle vidéo (LiveKit), scène, mise à l'antenne,
// chat, invitations, partage, modération. Ce qui est propre au karaoké (chansons, paroles, file, battle,
// synchronisation) vient du module src/karaoke.

const FX_TOPIC = 'zembo-karaoke-fx';
const REACTIONS = ['👏', '❤️', '🔥', '🤩'];

/** L'hôte ouvre sa salle (depuis le menu « + ») */
export function KaraokeLive({ config, onClose }: { config: KaraokeRoomConfig | null; onClose: () => void }) {
  return (
    <Modal visible={!!config} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
        <View style={{ flex: 1, backgroundColor: '#000' }}>{config && <KaraokeRoom config={config} onClose={onClose} />}</View>
      </SafeAreaProvider>
    </Modal>
  );
}

type Picking = 'sing' | 'ask' | 'choose' | null;

export function KaraokeRoom({ onClose, hostRoom, start, config }: { onClose: () => void; hostRoom?: string; start?: OnAirLive; config?: KaraokeRoomConfig }) {
  const insets = useSafeAreaInsets();
  const T = insets.top;
  const { profile } = useSession();
  const me = auth.currentUser?.uid ?? '';
  const pseudo = profile?.pseudo ?? '';
  const isHost = !hostRoom;
  const room = hostRoom ?? (me ? roomOf('karaoke', me) : null);
  const catalog = useKaraokeCatalog(me);
  const safety = useSafety();

  // ── briques communes des lives ──
  const stage = useStage(room, { host: isHost, slots: 2, pseudo, capacity: 3 });
  const hostAir = useHostOnAir('karaoke', {
    active: isHost,
    title: config?.title || 'Karaoké Live',
    pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    config: config ? { description: `Karaoké · ${modeName(config.mode)}`, comments: config.comments, rules: '' } : undefined,
  });
  useWatching(isHost ? null : room);
  useEffect(() => {
    if (hostAir.stopped) onClose();
  }, [hostAir.stopped, onClose]);
  const air = useOnAirLive(room);
  const ended = !isHost && air === null;
  const viewers = isHost ? hostAir.viewers : (air?.viewers ?? 0);
  const liveTitle = (isHost ? config?.title : air?.title || start?.title) || 'Karaoké Live';
  const chatAccess = useChatAccess(air ?? start, isHost);

  // ── état de la salle ──
  const session = useKaraokeSession({ room, isHost, me, pseudo, config, viewers, territory: deviceTerritory() });
  const state = session.state;
  const perf = state?.performance ?? null;
  const battle = state?.battle ?? null;
  const live = !!perf && !isOver(perf.status);
  const amSinger = live && perf.singer.uid === me;
  const hostUid = state?.hostUid || stage.hostUid;
  const hostName = stage.names[hostUid] || air?.pseudo || start?.pseudo || (isHost ? pseudo : 'Hôte');
  const onStage = useMemo(() => onStageUids(state), [state]);
  const stageKey = onStage.join(',');
  const imOnStage = onStage.includes(me);
  const nameOf = (uid: string) =>
    uid === hostUid ? hostName : (perf?.singer.uid === uid ? perf.singer.pseudo : battle?.singers.find((s) => s.uid === uid)?.pseudo) || stage.names[uid] || 'Invité';

  // l'hôte fait monter et descendre les chanteurs : être sur scène donne le droit d'envoyer caméra et micro
  useEffect(() => {
    if (!isHost || !stage.ready) return;
    const people = onStage.filter((u) => u !== me).map((uid) => ({ uid, pseudo: nameOf(uid) }));
    stage.setStageList(people).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, stage.ready, stageKey]);

  // ── caméras et micros ──
  const [myCam, setMyCam] = useState(true);
  const [myMic, setMyMic] = useState(true);
  const publishing = isHost || imOnStage;
  // le micro du chanteur s'ouvre dès qu'il est prêt (vérification du micro) ; celui de l'hôte se coupe pendant une chanson ;
  // en battle, seul le chanteur dont c'est le tour a le micro
  const singerMic = live && perf.status !== 'LOADING' && perf.status !== 'ERROR';
  const micOpen = myMic && (amSinger ? singerMic : isHost ? !(live && isLive(perf.status)) : false);
  const media = useLiveMedia(room, { publish: publishing, camera: myCam, mic: micOpen, name: pseudo });
  const camOf = (uid: string | null | undefined) => (uid ? media.cameraOf(uid === me ? 'me' : uid) : null);

  // ── musique et paroles ──
  const [musicMuted, setMusicMuted] = useState(false);
  const play = useKaraokePlayback({ session, media, catalog, me, muted: musicMuted });
  const { frame, positionMs } = useLyricsFrame(play.lyrics, play.position, live);
  const digit = live && (perf.status === 'COUNTDOWN' || perf.status === 'READY') ? countdownDigit(positionMs) : null;

  // ── chat ──
  const feed = useLiveChatFeed(room, 30);
  const mod = useModeration(room, isHost);
  const [draft, setDraft] = useState('');
  const [chatBig, setChatBig] = useState(false);
  const kbOpen = useKeyboardOpen();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const say = (t: string) => {
    if (room && pseudo) sendLiveMessage(room, pseudo, t).catch(() => {});
  };
  const send = () => {
    const t = draft.trim();
    if (!t) return;
    tap();
    say(t);
    setDraft('');
  };
  const chatters = useMemo(() => {
    const by = new Map<string, Singer>();
    for (const m of feed) if (m.uid && m.uid !== me) by.set(m.uid, { uid: m.uid, pseudo: m.pseudo });
    return [...by.values()].reverse();
  }, [feed, me]);

  // ── applaudissements et réactions : légers, envoyés par la salle vidéo ──
  const floaters = useFloaters();
  const toast = useToast();
  const react = (emoji: string, gift = false) => {
    tap();
    floaters.add(emoji);
    media.sendData(FX_TOPIC, { e: emoji, g: gift });
    if (isHost && live) session.applaud(emoji === '👏' ? 1 : 0, gift ? 1 : 0);
  };
  const fx = useRef({ live, session, add: floaters.add });
  useEffect(() => {
    fx.current = { live, session, add: floaters.add };
  });
  useEffect(
    () =>
      media.subscribeData(FX_TOPIC, (data) => {
        const d = data as { e?: unknown; g?: unknown };
        if (typeof d.e !== 'string' || d.e.length > 8) return;
        fx.current.add(d.e, undefined, undefined, d.g === true);
        if (fx.current.session.isHost && fx.current.live) fx.current.session.applaud(d.e === '👏' ? 1 : 0, d.g === true ? 1 : 0);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [media.status],
  );

  // ── feuilles et petites fenêtres ──
  const [picking, setPicking] = useState<Picking>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [battlePick, setBattlePick] = useState<Singer[] | null>(null);

  // ── ma place dans la file ──
  const queue = useMemo(() => state?.queue ?? [], [state?.queue]);
  const mine = queue.find((e) => e.uid === me) ?? null;
  const myPos = positionOf(queue, me);
  const isFollower = useFollows(me, state?.join === 'followers' && !isHost ? hostUid : null);
  const mayAsk = !!state && state.mode !== 'solo' && (isHost || canAsk(state.join, { isFollower: !!isFollower, invited: !!mine }));
  const myBattleIdx = battle ? battle.singers.findIndex((s) => s.uid === me) : -1;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (battle?.phase !== 'voting') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [battle?.phase]);
  // mon vote ne vaut que pour la battle en cours
  const [voted, setVoted] = useState<{ battle: string; choice: 0 | 1 } | null>(null);
  const myVote = voted && voted.battle === battle?.id ? voted.choice : null;

  // l'hôte a choisi une première chanson avant d'ouvrir la salle : il chante en premier
  const firstDone = useRef(false);
  useEffect(() => {
    if (!isHost || !stage.ready || firstDone.current || !config?.firstSong || !me) return;
    firstDone.current = true;
    session.sing({ uid: me, pseudo }, config.firstSong);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, stage.ready, me]);

  // conseil au chanteur, une fois par performance
  const tipFor = useRef('');
  useEffect(() => {
    if (amSinger && perf && tipFor.current !== perf.id) {
      tipFor.current = perf.id;
      toast.show('🎧 Mets tes écouteurs : ton micro n’enverra que ta voix');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amSinger, perf?.id]);

  const onPicked = (ref: SongRef) => {
    const why = picking;
    setPicking(null);
    if (why === 'choose') session.chooseSong(ref);
    else if (why === 'sing' && isHost && !live && !battle) session.sing({ uid: me, pseudo }, ref);
    else {
      session.askToSing(ref);
      toast.show(isHost ? 'Tu es dans la file 🎤' : 'Demande envoyée à l’hôte…');
    }
  };

  const openBattlePick = () => setBattlePick([]);
  const battleCandidates: Singer[] = useMemo(
    () => [{ uid: me, pseudo: pseudo || 'Moi' }, ...queue.map((e) => ({ uid: e.uid, pseudo: e.pseudo }))],
    [me, pseudo, queue],
  );
  const launchBattle = () => {
    if (!battlePick || battlePick.length !== 2) return;
    const [a, b] = battlePick;
    session.openBattle(a, b);
    // les chansons déjà choisies dans la file suivent leurs chanteurs
    for (const s of [a, b]) {
      const e = queue.find((x) => x.uid === s.uid);
      if (e?.song && s.uid !== me) session.removeFromQueue(s.uid);
    }
    setBattlePick(null);
  };

  // ── ce qu'on voit en grand ──
  const bIdx = activeIndex(battle);
  const bigUid = live ? perf.singer.uid : battle && battle.phase !== 'result' ? battle.singers[bIdx ?? 0].uid : hostUid;
  const bigCam = camOf(bigUid);
  const others = [...new Set([hostUid, ...onStage])].filter((u) => u && u !== bigUid);
  const micHeard = media.speakers().has('me');
  const lyricsNote =
    play.prep.state === 'loading' || (live && perf.status === 'LOADING')
      ? 'Chargement de la chanson…'
      : play.prep.state === 'error'
        ? (play.prep.error ?? 'La chanson n’a pas pu être chargée sur ce téléphone.')
        : play.singerLost
          ? 'Connexion du chanteur perdue… on l’attend.'
          : null;
  const last = state?.last ?? null;
  const upNext = nextUp(queue);
  const run = (label: string, f: () => void) => () => {
    tap();
    f();
    if (label) toast.show(label);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {/* la scène : le chanteur en grand (ou l'hôte entre deux chansons) */}
      {bigCam ? (
        <CameraFeed trackRef={bigCam} mirror={bigUid === me && media.facing === 'user'} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.noCam]}>
          <LinearGradient colors={['#3A2B10', '#150F06', '#070503']} style={StyleSheet.absoluteFill} />
          <View style={styles.bigAvatar}>
            <Avatar uid={bigUid} name={nameOf(bigUid)} size={104} />
          </View>
        </View>
      )}
      <LinearGradient colors={['rgba(0,0,0,0.8)', 'rgba(0,0,0,0)']} style={[styles.shade, { top: 0, height: 210 }]} pointerEvents="none" />
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.94)']} style={[styles.shade, { bottom: 0, height: 460 }]} pointerEvents="none" />

      {/* en-tête : salle, LIVE, spectateurs, hôte, fermer */}
      <View style={[styles.header, { top: T + 4 }]} pointerEvents="box-none">
        <Avatar uid={hostUid} name={hostName} size={34} />
        <Pressable style={{ flex: 1 }} onPress={() => showLiveInfo(liveTitle, `Karaoké · ${modeName(state?.mode ?? config?.mode ?? 'party')}`, air?.rules)} hitSlop={4}>
          <Text style={styles.roomTitle} numberOfLines={1}>
            {liveTitle}
          </Text>
          <Text style={styles.roomHost} numberOfLines={1}>
            👑 {hostName} · {modeName(state?.mode ?? config?.mode ?? 'party')}
          </Text>
        </Pressable>
        <LiveBadge />
        <Pill>
          <Ionicons name="people" size={11} color={colors.text} />
          <Text style={styles.pillText}>{viewers}</Text>
        </Pill>
        <Pressable onPress={() => setInviteOpen(true)} hitSlop={8} style={styles.round} accessibilityLabel="Inviter des amis">
          <Ionicons name="person-add-outline" size={15} color={colors.text} />
        </Pressable>
        <Pressable
          onPress={() =>
            showMenu('Karaoké Live', [
              { label: '↗️ Partager le live', onPress: () => setShareOpen(true) },
              ...(mod.can ? [{ label: '🛡 Modération', onPress: () => setTimeout(() => mod.openPanel(), 350) }] : []),
              ...(isHost ? [] : [{ label: '🚩 Signaler le live', onPress: () => safety.report({ type: 'live', ref: room ?? 'karaoke', uid: hostUid, pseudo: hostName }) }]),
            ])
          }
          hitSlop={8}
          style={styles.round}
          accessibilityLabel="Plus"
        >
          <Ionicons name="ellipsis-horizontal" size={16} color={colors.text} />
        </Pressable>
        <Pressable onPress={onClose} hitSlop={8} style={styles.round} accessibilityLabel="Fermer">
          <Ionicons name="close" size={17} color={colors.text} />
        </Pressable>
      </View>

      {/* qui chante */}
      <View style={[styles.who, { top: T + 50 }]} pointerEvents="box-none">
        <View style={styles.tag}>
          <Text style={styles.tagText}>{live ? '🎤 AU MICRO' : battle ? '⚔️ BATTLE' : '✨ SCÈNE LIBRE'}</Text>
        </View>
        <Text style={styles.singer} numberOfLines={1}>
          {live ? perf.singer.pseudo : battle ? `${battle.singers[0].pseudo} vs ${battle.singers[1].pseudo}` : hostName}
        </Text>
        {live && perf.status === 'PAUSED' && <Text style={styles.paused}>⏸ En pause</Text>}
      </View>

      {/* vignettes : l'hôte quand il ne chante pas, l'autre chanteur d'une battle (et, plus tard, la deuxième voix d'un duo) */}
      <View style={[styles.pips, { top: T + 54 }]} pointerEvents="none">
        {others.slice(0, 2).map((uid) => {
          const cam = camOf(uid);
          return (
            <View key={uid} style={styles.pip}>
              {cam ? <CameraFeed trackRef={cam} mirror={uid === me} style={StyleSheet.absoluteFill} /> : <Avatar uid={uid} name={nameOf(uid)} size={58} />}
              <View style={styles.pipName}>
                <Text style={styles.pipText} numberOfLines={1}>
                  {uid === hostUid ? '👑 ' : ''}
                  {nameOf(uid)}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {/* au centre : décompte, préparation, erreur, fin de chanson, battle, mon tour */}
      <View style={[styles.center, { top: T + 120 }]} pointerEvents="box-none">
        {live && digit !== null && (
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.countLabel}>{amSinger ? 'À TOI DE CHANTER' : `${perf.singer.pseudo.toUpperCase()} VA CHANTER`}</Text>
            <CountNumber key={digit} value={String(digit)} />
          </View>
        )}
        {live && perf.status === 'READY' && digit === null && (
          <FadeIn style={styles.card}>
            <Text style={styles.cardTitle}>{amSinger ? 'Prêt à chanter ?' : `${perf.singer.pseudo} se prépare…`}</Text>
            <Text style={styles.cardSub}>
              {perf.song.title} · {perf.song.artist}
            </Text>
            {amSinger && (
              <>
                <Text style={styles.check}>🎧 Écouteurs branchés : le micro n’entendra que ta voix</Text>
                <Text style={[styles.check, micHeard && { color: '#7FD8A8' }]}>{micHeard ? '🎙 Micro : on t’entend ✓' : '🎙 Micro : dis quelques mots pour le tester'}</Text>
                <Pressable onPress={run('', play.begin)} style={{ alignSelf: 'stretch' }}>
                  <LinearGradient colors={goldGradient} style={styles.cta}>
                    <Text style={styles.ctaText}>C’est parti !</Text>
                  </LinearGradient>
                </Pressable>
              </>
            )}
            {isHost && !amSinger && (
              <Pressable onPress={run('', () => session.setStatus('COUNTDOWN'))} style={styles.ghost}>
                <Text style={styles.ghostText}>Lancer le décompte</Text>
              </Pressable>
            )}
          </FadeIn>
        )}
        {live && perf.status === 'LOADING' && (
          <FadeIn style={styles.card}>
            <ActivityIndicator color={colors.gold} />
            <Text style={styles.cardSub}>Chargement de « {perf.song.title} »…</Text>
          </FadeIn>
        )}
        {live && perf.status === 'ERROR' && (
          <FadeIn style={styles.card}>
            <Text style={styles.cardTitle}>La chanson n’a pas pu démarrer</Text>
            <Text style={styles.cardSub}>{perf.error || 'Un problème est survenu.'}</Text>
            {(amSinger || isHost) && (
              <View style={styles.rowBtns}>
                {amSinger && (
                  <Pressable onPress={run('', play.retry)} style={{ flex: 1 }}>
                    <LinearGradient colors={goldGradient} style={styles.cta}>
                      <Text style={styles.ctaText}>Réessayer</Text>
                    </LinearGradient>
                  </Pressable>
                )}
                <Pressable onPress={run('', () => (amSinger ? play.finish('CANCELLED') : session.cancel()))} style={[styles.ghost, { flex: 1 }]}>
                  <Text style={styles.ghostText}>Annuler</Text>
                </Pressable>
              </View>
            )}
          </FadeIn>
        )}

        {/* fin de chanson */}
        {!live && last && (!battle || battle.phase === 'second') && (
          <FadeIn style={styles.card}>
            <Text style={styles.cardTitle}>👏 Bravo {last.singer.pseudo} !</Text>
            <Text style={styles.cardSub}>
              {last.song.title} · {last.song.artist}
            </Text>
            <View style={styles.stats}>
              <Text style={styles.stat}>👏 {last.applause}</Text>
              {GIFTS && <Text style={styles.stat}>🎁 {last.gifts}</Text>}
            </View>
            {last.singer.uid !== me && (
              <Pressable onPress={() => react('👏')} style={styles.ghost}>
                <Text style={styles.ghostText}>👏 Applaudir</Text>
              </Pressable>
            )}
            {!battle && last.singer.uid === me && state?.mode !== 'battle' && (
              <Pressable onPress={() => (tap(), setPicking(isHost ? 'sing' : 'ask'))} style={{ alignSelf: 'stretch' }}>
                <LinearGradient colors={goldGradient} style={styles.cta}>
                  <Text style={styles.ctaText}>Chanter une autre chanson</Text>
                </LinearGradient>
              </Pressable>
            )}
            {isHost && !battle && (
              <View style={styles.rowBtns}>
                {upNext && (
                  <Pressable onPress={run('', () => session.startNext())} style={{ flex: 1 }}>
                    <LinearGradient colors={goldGradient} style={styles.cta}>
                      <Text style={styles.ctaText}>Au suivant : {upNext.pseudo}</Text>
                    </LinearGradient>
                  </Pressable>
                )}
                <Pressable onPress={run('', session.clearLast)} style={[styles.ghost, { flex: 1 }]}>
                  <Text style={styles.ghostText}>Fermer</Text>
                </Pressable>
              </View>
            )}
          </FadeIn>
        )}

        {/* battle : préparation, vote, résultat */}
        {battle && !live && (
          <FadeIn style={styles.card}>
            {(battle.phase === 'setup' || battle.phase === 'first' || battle.phase === 'second') && (
              <>
                <Text style={styles.cardTitle}>⚔️ {battle.phase === 'second' ? 'Deuxième prestation' : 'La battle se prépare'}</Text>
                {battle.singers.map((s, i) => (
                  <View key={s.uid} style={styles.duel}>
                    <Avatar uid={s.uid} name={s.pseudo} size={34} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.duelName} numberOfLines={1}>
                        {s.pseudo}
                      </Text>
                      <Text style={styles.cardSub} numberOfLines={1}>
                        {battle.songs[i] ? `${battle.songs[i]!.title} · ${battle.songs[i]!.artist}` : 'choisit sa chanson…'}
                      </Text>
                    </View>
                    {battle.phase === 'setup' && s.uid === me && (
                      <Pressable onPress={() => (tap(), setPicking('choose'))} style={styles.ghostSmall}>
                        <Text style={styles.ghostText}>{battle.songs[i] ? 'Changer' : 'Choisir'}</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
                {isHost && (battle.phase === 'second' || battleReady(battle)) && (
                  <Pressable onPress={run('', session.startBattleTurn)} style={{ alignSelf: 'stretch' }}>
                    <LinearGradient colors={goldGradient} style={styles.cta}>
                      <Text style={styles.ctaText}>{battle.phase === 'second' ? `Au tour de ${battle.singers[1].pseudo}` : 'Lancer la battle'}</Text>
                    </LinearGradient>
                  </Pressable>
                )}
                {isHost && battle.phase === 'setup' && (
                  <Pressable onPress={run('', session.closeBattle)} style={styles.ghost}>
                    <Text style={styles.ghostText}>Annuler la battle</Text>
                  </Pressable>
                )}
              </>
            )}
            {battle.phase === 'voting' && (
              <>
                <Text style={styles.cardTitle}>🗳 Qui a gagné ?</Text>
                <Text style={styles.timer}>{voteSecondsLeft(battle, now)} s</Text>
                <View style={styles.rowBtns}>
                  {battle.singers.map((s, i) => {
                    const can = canVote(battle, me, now);
                    const chosen = myVote === i;
                    return (
                      <Pressable
                        key={s.uid}
                        disabled={!can}
                        onPress={() => {
                          tap();
                          setVoted({ battle: battle.id, choice: i as 0 | 1 });
                          session.vote(i as 0 | 1);
                        }}
                        style={[styles.vote, chosen && styles.voteOn, !can && { opacity: 0.75 }]}
                      >
                        <Avatar uid={s.uid} name={s.pseudo} size={44} />
                        <Text style={styles.duelName} numberOfLines={1}>
                          {s.pseudo}
                        </Text>
                        <Text style={styles.voteCount}>{battle.tally[i]}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.cardSub}>{myBattleIdx >= 0 ? 'Le public vote…' : myVote === null ? 'Touche ton chanteur préféré. Une voix par personne.' : 'Vote enregistré ✓ (tu peux encore changer)'}</Text>
              </>
            )}
            {battle.phase === 'result' && (
              <>
                <CountNumber value={battle.winner === 'tie' ? '🤝' : '🏆'} />
                <Text style={styles.cardTitle}>{battle.winner === 'tie' ? 'Égalité parfaite !' : `${battle.singers[battle.winner ?? 0].pseudo} gagne la battle !`}</Text>
                <Text style={styles.cardSub}>
                  {battle.singers[0].pseudo} {battle.tally[0]} — {battle.tally[1]} {battle.singers[1].pseudo}
                </Text>
                {isHost && (
                  <View style={styles.rowBtns}>
                    <Pressable onPress={run('', () => (session.closeBattle(), openBattlePick()))} style={{ flex: 1 }}>
                      <LinearGradient colors={goldGradient} style={styles.cta}>
                        <Text style={styles.ctaText}>Nouvelle battle</Text>
                      </LinearGradient>
                    </Pressable>
                    <Pressable onPress={run('', session.closeBattle)} style={[styles.ghost, { flex: 1 }]}>
                      <Text style={styles.ghostText}>Terminer</Text>
                    </Pressable>
                  </View>
                )}
              </>
            )}
          </FadeIn>
        )}

        {/* mon tour approche / l'hôte m'invite */}
        {!live && mine?.status === 'next' && (
          <FadeIn style={styles.card}>
            <Text style={styles.cardTitle}>🎤 C’est bientôt à toi !</Text>
            <Text style={styles.cardSub}>Mets tes écouteurs et dis à l’hôte que tu es prêt.</Text>
            <Pressable onPress={run('L’hôte sait que tu es prêt ✓', session.confirmReady)} style={{ alignSelf: 'stretch' }}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Text style={styles.ctaText}>Je suis prêt</Text>
              </LinearGradient>
            </Pressable>
          </FadeIn>
        )}
        {mine?.status === 'invited' && (
          <FadeIn style={styles.card}>
            <Text style={styles.cardTitle}>🎤 {hostName} t’invite à chanter</Text>
            <View style={styles.rowBtns}>
              <Pressable onPress={() => (tap(), setPicking('choose'))} style={{ flex: 1 }}>
                <LinearGradient colors={goldGradient} style={styles.cta}>
                  <Text style={styles.ctaText}>Choisir ma chanson</Text>
                </LinearGradient>
              </Pressable>
              <Pressable onPress={run('', session.leaveQueue)} style={[styles.ghost, { flex: 1 }]}>
                <Text style={styles.ghostText}>Non merci</Text>
              </Pressable>
            </View>
          </FadeIn>
        )}
      </View>

      {floaters.layer}

      {/* en bas, empilés (ils ne se recouvrent jamais) : paroles, commentaires, actions, saisie */}
      <KeyboardAvoidingView behavior="padding" style={styles.bottom} pointerEvents="box-none">
        {live && perf.status !== 'ERROR' && (
          <LyricsView title={perf.song.title} artist={perf.song.artist} frame={frame} positionMs={positionMs} durationMs={play.player.durationMs || perf.song.durationMs} hasLyrics={!!play.lyrics?.lines.length} note={lyricsNote} />
        )}

        {mod.notice}
        <View style={styles.chat} pointerEvents="box-none">
          {feed.slice(chatBig ? -7 : -2).map((m, i, arr) => (
            <Pressable key={m.id} onPress={() => mod.openMsg({ id: m.id, uid: m.uid, user: m.pseudo, text: m.text })} style={[styles.msg, { opacity: Math.max(0.35, 1 - (arr.length - 1 - i) * 0.12) }]}>
              <Avatar uid={m.uid} name={m.pseudo} size={20} />
              <Text style={styles.msgText} numberOfLines={chatBig ? 3 : 1}>
                <Text style={{ color: m.uid === me ? colors.gold : TINTS[(i + 1) % TINTS.length], fontWeight: '800' }}>{m.pseudo}{!!m.uid && mod.mods.has(m.uid) && <ModBadge />} </Text>
                {m.text}
              </Text>
            </Pressable>
          ))}
          {feed.length > 2 && (
            <Pressable onPress={() => (tap(), setChatBig((v) => !v))} hitSlop={8} style={styles.chatToggle} accessibilityLabel={chatBig ? 'Réduire les commentaires' : 'Agrandir les commentaires'}>
              <Ionicons name={chatBig ? 'chevron-down' : 'chevron-up'} size={13} color={colors.text} />
              <Text style={styles.chatToggleText}>{chatBig ? 'Réduire' : 'Voir plus'}</Text>
            </Pressable>
          )}
        </View>

        {/* actions selon le rôle : chanteur, hôte, spectateur */}
        {!kbOpen && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions} keyboardShouldPersistTaps="handled">
            {amSinger && (
              <>
                <Act icon={myMic ? 'mic' : 'mic-off'} label="Micro" on={myMic} onPress={() => setMyMic((v) => !v)} />
                <Act icon="options" label="Réglages" onPress={() => setAudioOpen(true)} />
                {perf.status === 'PLAYING' && <Act icon="pause" label="Pause" onPress={play.pause} />}
                {perf.status === 'PAUSED' && <Act icon="play" label="Reprise" gold onPress={play.resume} />}
                {(perf.status === 'PLAYING' || perf.status === 'PAUSED' || perf.status === 'READY') && <Act icon="stop" label="Terminer" onPress={() => play.finish('CANCELLED')} />}
                <Act icon={myCam ? 'videocam' : 'videocam-off'} label="Caméra" on={myCam} onPress={() => setMyCam((v) => !v)} />
              </>
            )}
            {isHost && !amSinger && (
              <>
                {!live && !battle && state?.mode !== 'battle' && <Act icon="musical-notes" label="Chanter" gold onPress={() => setPicking('sing')} />}
                {!live && !battle && state?.mode === 'battle' && <Act icon="flash" label="Battle" gold onPress={openBattlePick} />}
                {live && perf.status === 'PLAYING' && <Act icon="pause" label="Pause" onPress={() => session.setStatus('PAUSED')} />}
                {live && perf.status === 'PAUSED' && <Act icon="play" label="Reprise" onPress={() => session.setStatus('PLAYING')} />}
                {live && <Act icon="stop" label="Arrêter" onPress={() => session.cancel(Math.max(0, play.position()))} />}
                <Act icon={myMic ? 'mic' : 'mic-off'} label={live && isLive(perf.status) ? 'Coupé' : 'Micro'} on={myMic && !(live && isLive(perf.status))} onPress={() => (live && isLive(perf.status) ? toast.show('Ton micro se rallume à la fin de la chanson') : setMyMic((v) => !v))} />
                <Act icon={myCam ? 'videocam' : 'videocam-off'} label="Caméra" on={myCam} onPress={() => setMyCam((v) => !v)} />
              </>
            )}
            {!isHost && !amSinger && mayAsk && !mine && myBattleIdx < 0 && <Act icon="mic" label="Chanter" gold onPress={() => setPicking('ask')} />}
            {!isHost && !amSinger && !!mine && <Act icon="time" label={myPos ? `#${myPos}` : 'En attente'} onPress={() => setQueueOpen(true)} />}
            {state?.mode !== 'solo' && <Act icon="list" label="File" badge={isHost ? queue.filter((e) => e.status === 'requested').length : waiting(queue).length} onPress={() => setQueueOpen(true)} />}
            {!amSinger && REACTIONS.map((e) => <Act key={e} emoji={e} label={e === '👏' ? 'Bravo' : ''} onPress={() => react(e)} />)}
            {GIFTS && !amSinger && live && <Act icon="gift" label="Cadeau" onPress={() => setGiftOpen(true)} />}
            {!amSinger && live && <Act icon={musicMuted ? 'volume-mute' : 'volume-high'} label="Musique" on={!musicMuted} onPress={() => (setMusicMuted((v) => !v), toast.show(musicMuted ? 'Musique remise' : 'Musique coupée pour toi (les paroles continuent)'))} />}
            <Act icon="arrow-redo" label="Partager" onPress={() => setShareOpen(true)} />
          </ScrollView>
        )}

        {chatAccess.canChat ? (
          <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <View style={styles.input}>
              <Pressable onPress={() => (input.current?.blur(), setEmojiOpen(true))} hitSlop={6} accessibilityLabel="Émojis">
                <Ionicons name="happy-outline" size={19} color="rgba(255,255,255,0.75)" />
              </Pressable>
              <TextInput ref={input} value={draft} onChangeText={setDraft} placeholder="Écris un message…" placeholderTextColor="rgba(255,255,255,0.55)" style={styles.inputText} onSubmitEditing={send} returnKeyType="send" selectionColor={colors.gold} maxLength={200} />
              {!!draft.trim() && (
                <Pressable onPress={() => (Keyboard.dismiss(), send())} hitSlop={6} accessibilityLabel="Envoyer">
                  <LinearGradient colors={goldGradient} style={styles.sendIn}>
                    <Ionicons name="send" size={14} color="#1D1405" />
                  </LinearGradient>
                </Pressable>
              )}
            </View>
          </View>
        ) : (
          <Text style={[styles.chatClosed, { paddingBottom: Math.max(insets.bottom, 10) }]}>{chatAccess.note}</Text>
        )}
      </KeyboardAvoidingView>

      <Toast text={toast.text} top={T + 96} />

      {/* feuilles */}
      <QueueSheet
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        state={state}
        me={me}
        isHost={isHost}
        candidates={chatters}
        onAccept={session.accept}
        onRefuse={session.removeFromQueue}
        onMove={session.move}
        onCall={session.callNext}
        onStart={(uid) => (setQueueOpen(false), session.startNext(uid))}
        onInvite={(who) => (session.invite(who), toast.show(`${who.pseudo} est invité à chanter`))}
        onLeave={() => (session.leaveQueue(), setQueueOpen(false))}
        onAsk={() => (setQueueOpen(false), mayAsk ? setTimeout(() => setPicking('ask'), 250) : toast.show(state?.join === 'followers' ? 'Seuls les abonnés de l’hôte peuvent chanter ici' : 'Ici, c’est l’hôte qui invite à chanter'))}
      />
      <AudioSettingsSheet open={audioOpen} onClose={() => setAudioOpen(false)} settings={play.settings} onChange={play.setSettings} caps={play.capabilities} hasGuide={play.hasGuide} micHeard={micHeard} micOpen={amSinger && micOpen} />
      <Sheet open={!!battlePick} onClose={() => setBattlePick(null)} title="Nouvelle battle" subtitle="Choisis les deux chanteurs. Ils passeront l’un après l’autre, puis le public votera.">
        <ScrollView style={{ maxHeight: 360 }}>
          {battleCandidates.map((c) => {
            const on = !!battlePick?.some((x) => x.uid === c.uid);
            return (
              <Pressable
                key={c.uid}
                onPress={() => (tap(), setBattlePick((l) => (!l ? l : on ? l.filter((x) => x.uid !== c.uid) : l.length < 2 ? [...l, c] : l)))}
                style={[styles.duel, { paddingVertical: 8 }]}
              >
                <Avatar uid={c.uid} name={c.pseudo} size={38} />
                <Text style={[styles.duelName, { flex: 1 }]} numberOfLines={1}>
                  {c.uid === me ? `${c.pseudo} (moi)` : c.pseudo}
                </Text>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? colors.gold : colors.textFaint} />
              </Pressable>
            );
          })}
          {battleCandidates.length < 2 && <Text style={styles.cardSub}>Personne dans la file pour l’instant. Tes spectateurs peuvent toucher « Chanter » pour s’inscrire.</Text>}
        </ScrollView>
        <Pressable onPress={launchBattle} disabled={battlePick?.length !== 2} style={{ opacity: battlePick?.length === 2 ? 1 : 0.4, marginTop: 10 }}>
          <LinearGradient colors={goldGradient} style={styles.cta}>
            <Text style={styles.ctaText}>Préparer la battle</Text>
          </LinearGradient>
        </Pressable>
      </Sheet>
      <SlamActionSheet
        kind={giftOpen ? 'gift' : null}
        onClose={() => setGiftOpen(false)}
        performer={perf?.singer.pseudo ?? hostName}
        onToast={toast.show}
        onQuit={onClose}
        onGift={(g) => {
          setGiftOpen(false);
          react(g.emoji, true);
          say(`a envoyé ${g.emoji} ${g.name}`);
        }}
        onZems={() => setGiftOpen(false)}
      />
      <InviteSheet room={room} open={inviteOpen} onClose={() => setInviteOpen(false)} what="à son Karaoké Live" />
      <LiveShareSheet open={shareOpen} onClose={() => setShareOpen(false)} room={room} hostUid={hostUid || (isHost ? me : '')} hostPseudo={hostName} title="Karaoké Live" gold={colors.gold} onModerate={mod.can ? () => mod.openPanel() : undefined} />
      {mod.layer}
      <EmojiSheet open={emojiOpen} draft={draft} gold={colors.gold} onClose={() => setEmojiOpen(false)} onPick={(e) => setDraft((d) => (d + e).slice(0, 200))} onBack={() => setDraft((d) => dropLast(d))} onSend={() => (send(), setEmojiOpen(false))} />
      <SongPicker
        open={!!picking}
        onClose={() => setPicking(null)}
        catalog={catalog}
        onPick={onPicked}
        title={picking === 'ask' ? 'Je veux chanter…' : 'Choisis ta chanson'}
        action={picking === 'ask' && !isHost ? 'Demander' : 'Choisir'}
      />

      {ended && (
        <View style={styles.endWrap}>
          <View style={styles.card}>
            <Avatar uid={hostUid} name={hostName} size={60} />
            <Text style={styles.cardTitle}>Le live est terminé</Text>
            <Text style={styles.cardSub}>Merci d’être passé·e au Karaoké Live de {hostName} !</Text>
            <Pressable onPress={onClose} style={{ alignSelf: 'stretch' }}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Text style={styles.ctaText}>Fermer</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

/** Bouton rond de la barre d'actions */
function Act({ icon, emoji, label, onPress, gold, on, badge }: { icon?: keyof typeof Ionicons.glyphMap; emoji?: string; label: string; onPress: () => void; gold?: boolean; on?: boolean; badge?: number }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={styles.act} accessibilityLabel={label || emoji}>
      {gold ? (
        <LinearGradient colors={goldGradient} style={styles.actBtn}>
          <Ionicons name={icon} size={19} color="#1D1405" />
        </LinearGradient>
      ) : (
        <View style={[styles.actBtn, on === false && { backgroundColor: 'rgba(229,51,75,0.55)' }]}>
          {emoji ? <Text style={{ fontSize: 19 }}>{emoji}</Text> : <Ionicons name={icon} size={19} color={colors.white} />}
        </View>
      )}
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      {!!label && (
        <Text style={styles.actLabel} numberOfLines={1}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  noCam: { alignItems: 'center', justifyContent: 'flex-start' },
  bigAvatar: { marginTop: '42%', borderRadius: 60, borderWidth: 3, borderColor: colors.gold, padding: 3 },
  shade: { position: 'absolute', left: 0, right: 0 },
  header: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 7, zIndex: 5 },
  roomTitle: { color: colors.white, fontSize: 14.5, fontWeight: '900' },
  roomHost: { color: colors.goldLight, fontSize: 11.5, fontWeight: '700', marginTop: 1 },
  pillText: { color: colors.text, fontSize: 11, fontWeight: '800' },
  round: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  who: { position: 'absolute', left: 12, right: 150 },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: 'rgba(212,175,55,0.9)' },
  tagText: { color: '#1D1405', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.6 },
  singer: { color: colors.white, fontSize: 22, fontWeight: '900', marginTop: 4, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
  paused: { color: colors.goldLight, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  pips: { position: 'absolute', right: 10, flexDirection: 'row', gap: 8 },
  pip: { width: 64, height: 86, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,16,10,0.9)', borderWidth: 1.5, borderColor: 'rgba(243,210,122,0.6)' },
  pipName: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 2, backgroundColor: 'rgba(0,0,0,0.6)' },
  pipText: { color: colors.white, fontSize: 9.5, fontWeight: '800', textAlign: 'center' },
  center: { position: 'absolute', left: 18, right: 18, alignItems: 'center', gap: 10 },
  countLabel: { color: colors.goldLight, fontSize: 13, fontWeight: '900', letterSpacing: 2, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
  card: { alignSelf: 'stretch', alignItems: 'center', gap: 8, padding: 16, borderRadius: 20, backgroundColor: 'rgba(15,11,7,0.94)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.4)' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900', textAlign: 'center' },
  cardSub: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  check: { color: colors.text, fontSize: 12.5, fontWeight: '700', alignSelf: 'flex-start' },
  cta: { height: 46, borderRadius: 14, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 14.5, fontWeight: '900' },
  ghost: { height: 46, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)' },
  ghostSmall: { height: 32, paddingHorizontal: 12, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)' },
  ghostText: { color: colors.goldLight, fontSize: 13.5, fontWeight: '800' },
  rowBtns: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  stats: { flexDirection: 'row', gap: 18 },
  stat: { color: colors.goldLight, fontSize: 18, fontWeight: '900' },
  duel: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  duelName: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  timer: { color: colors.goldLight, fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
  vote: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 2, borderColor: 'transparent' },
  voteOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.16)' },
  voteCount: { color: colors.goldLight, fontSize: 20, fontWeight: '900' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 8 },
  chat: { paddingHorizontal: 12, gap: 5, maxWidth: '88%' },
  msg: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  msgText: { flex: 1, color: colors.white, fontSize: 13, lineHeight: 18, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 3 },
  chatToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 9, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.45)' },
  chatToggleText: { color: colors.text, fontSize: 10.5, fontWeight: '800' },
  actions: { paddingHorizontal: 10, gap: 6, alignItems: 'flex-start' },
  act: { alignItems: 'center', width: 52 },
  actBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  actLabel: { color: colors.white, fontSize: 10, fontWeight: '800', marginTop: 2, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  badge: { position: 'absolute', top: -3, right: 2, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#1D1405', fontSize: 10, fontWeight: '900' },
  inputRow: { paddingHorizontal: 12 },
  input: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 21, paddingLeft: 14, paddingRight: 5, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  inputText: { flex: 1, color: colors.white, fontSize: 14.5, paddingVertical: 0 },
  sendIn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  chatClosed: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '700', textAlign: 'center', paddingHorizontal: 16 },
  endWrap: { ...StyleSheet.absoluteFill, zIndex: 80, backgroundColor: 'rgba(0,0,0,0.78)', alignItems: 'center', justifyContent: 'center', padding: 30 },
});
