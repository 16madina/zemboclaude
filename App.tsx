import { useCallback, useEffect, useRef, useState } from 'react';
import { setAudioModeAsync } from 'expo-audio';
import { Alert, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors } from './src/theme';
import { HomeScreen } from './src/screens/HomeScreen';
import { DiscoverScreen } from './src/screens/DiscoverScreen';
import { InboxScreen } from './src/screens/InboxScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { BottomNav, type MainTab } from './src/components/BottomNav';
import { CreateSheet } from './src/components/CreateSheet';
import { TableScreen } from './src/table/TableScreen';
import { TableSetupSheet } from './src/table/TableSetupSheet';
import type { TableConfig } from './src/table/data';
import { WorldProvider } from './src/world/store';
import { SessionProvider, useSession } from './src/lib/session';
import { SafetyProvider } from './src/lib/safety';
import { ESSAI_FORMATS, EssaiViewer, type EssaiFormat } from './src/live/essai/EssaiViewer';
import { useEssai, useEssaiRole } from './src/live/essai/mode';
import { NoticeGate } from './src/lib/notices';
import { ErrorScreen } from './src/components/ErrorScreen';
import { AgeGate } from './src/components/AgeGate';
import { AuthGate } from './src/auth/AuthScreen';
import { WorldRoom } from './src/world/WorldRoom';
import { TalkShowPicker } from './src/talk/TalkShowPicker';
import { SlamTherapie } from './src/talk/SlamTherapie';
import { MicroOuvert } from './src/talk/MicroOuvert';
import type { TalkFormat } from './src/talk/TalkShowPicker';
import { KaraokeSetup } from './src/karaoke/KaraokeSetup';
import { KaraokeLive } from './src/karaoke/KaraokeRoom';
import type { KaraokeRoomConfig } from './src/karaoke/types';
import { TalkSetup } from './src/talk/TalkSetup';
import { LettresDor } from './src/games/LettresDor';
import { MotDor } from './src/games/MotDor';
import { ChampionsSetup, type ChampStart } from './src/champions/ChampionsSetup';
import { ChampionsShow } from './src/champions/ChampionsShow';
import { MillionSetup } from './src/million/MillionSetup';
import { SimpleLive } from './src/live/SimpleLive';
import type { LiveConfig } from './src/live/LivePrepare';
import { forgetSeat, lastSeat } from './src/games/presence';
import { PublishScreen } from './src/post/PublishScreen';
import { SplashVideo } from './src/components/SplashVideo';
import { usePush, type PushData } from './src/lib/push';
import { isAdmin } from './src/lib/admin';
import { STORE } from './src/lib/edition';
import { AdminScreen, type AdminTab } from './src/admin/AdminScreen';
import { InAppBanner } from './src/components/InAppBanner';
import { GiftFxLayer } from './src/gifts/GiftFx';
import { PendingLiveBanner } from './src/live/PendingLiveBanner';
import { useEnsurePublicIdentity } from './src/lib/profiles';
import { UserProfile, type ProfileTarget } from './src/post/UserProfile';
import { VideoViewer } from './src/components/VideoViewer';
import { toPost } from './src/post/posts';
import type { Post } from './src/data/feed';
import { deleteDoc, doc, getDoc } from 'firebase/firestore';
import { HOST_GONE_MS, useOnAirLive, type OnAirLive, type TalkConfig } from './src/live/onair';
import { db } from './src/lib/firebase';
import type { MediaKind } from './src/post/posts';


export default function App() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <SafetyProvider>
          <WorldProvider>
            <ErrorScreen>
              <Main />
            </ErrorScreen>
            <AuthGate />
            <NoticeGate />
            <AgeGate />
          </WorldProvider>
        </SafetyProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

function Main() {
  const { requireAuth, user, profile, authPrompt } = useSession();
  // les sons (musiques, sons repris) jouent aussi quand l'iPhone est en mode silencieux
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);
  const [tab, setTab] = useState<MainTab>('home');
  const essai = useEssai();
  const essaiRole = useEssaiRole();
  const [watch, setWatch] = useState<EssaiFormat | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [table, setTable] = useState<TableConfig | null>(null);
  const [inboxBadge, setInboxBadge] = useState(9);
  const [worldOpen, setWorldOpen] = useState(false);
  const [worldGoTo, setWorldGoTo] = useState<{ tab: 'hellos' | 'messages'; n: number } | null>(null);
  const [liveToOpen, setLiveToOpen] = useState<{ room: string; n: number } | null>(null);
  // une notification de message privé touchée : la conversation s'ouvre dans l'onglet Messages
  const [chatToOpen, setChatToOpen] = useState<{ uid: string; pseudo?: string; n: number } | null>(null);
  // ouverts depuis une notification (bandeau Zembo ou notification du téléphone)
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [postOpen, setPostOpen] = useState<Post | null>(null);
  const [talkOpen, setTalkOpen] = useState(false);
  const [talk, setTalk] = useState<TalkFormat | null>(null);
  const [talkSetup, setTalkSetup] = useState<TalkFormat | null>(null);
  const [talkConfig, setTalkConfig] = useState<TalkConfig | null>(null);
  // Karaoké Live : création de la salle, puis le live
  const [karaokeSetup, setKaraokeSetup] = useState(false);
  const [karaoke, setKaraoke] = useState<KaraokeRoomConfig | null>(null);
  const [gameOpen, setGameOpen] = useState(false);
  const [motOpen, setMotOpen] = useState(false);
  // Le Défi des Champions : choix de l'animateur et réglages, puis l'émission
  const [champSetup, setChampSetup] = useState(false);
  const [champ, setChamp] = useState<ChampStart | null>(null);
  // Le Million d'Or : réglages puis la partie (un candidat, 15 questions, 3 jokers)
  const [millionOpen, setMillionOpen] = useState(false);
  // « Lancer un live » : le live normal (caméra plein écran, invités qui montent)
  const [liveOpen, setLiveOpen] = useState(false);
  // l'hôte rouvre l'app après une coupure (batterie, app fermée) : sa partie en live l'attend encore
  const [resumeGame, setResumeGame] = useState<'lettres' | 'motdor' | null>(null);
  // …ou son live normal : on le reprend avec ses réglages, sans décompte
  const [resumeLive, setResumeLive] = useState<LiveConfig | null>(null);
  // mon live est encore à l'antenne alors que je ne suis pas dedans (coupure, app quittée) : bandeau « Reprendre »
  const myLive = useOnAirLive(user?.uid && !liveOpen ? `live-${user.uid}` : null);
  const pendingLive = !liveOpen && myLive ? myLive : null;
  const resumeMyLive = (l: OnAirLive) => {
    setResumeLive({
      title: l.title === 'Live' ? '' : l.title,
      category: l.category || 'Discussion',
      audience: l.audience === 'followers' ? 'followers' : 'all',
      comments: l.comments ?? 'all',
      mode: l.mode === 'audio' ? 'audio' : 'video',
      ...(typeof l.cover === 'string' ? { cover: l.cover } : {}),
    });
    setLiveOpen(true);
  };
  const endMyLive = () =>
    Alert.alert('Terminer ton live ?', 'Il s’arrête pour tout le monde.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Terminer', style: 'destructive', onPress: () => user && void deleteDoc(doc(db, 'onAir', `live-${user.uid}`)).catch(() => {}) },
    ]);
  const resumeAsked = useRef('');
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || resumeAsked.current === uid) return;
    resumeAsked.current = uid;
    let off = false;
    void (async () => {
      // le live normal d'abord : ses spectateurs attendent devant « Ton hôte revient bientôt »
      const ld = await getDoc(doc(db, 'onAir', `live-${uid}`)).catch(() => null);
      const lv = ld?.data();
      const lat = (lv?.aliveAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      if (lv && Date.now() - lat <= HOST_GONE_MS) {
        if (off) return;
        Alert.alert('Ton live est encore en cours', 'Ta connexion a été coupée. Tes spectateurs t’attendent : tu veux reprendre ton live ?', [
          { text: 'Terminer le live', style: 'destructive', onPress: () => void deleteDoc(doc(db, 'onAir', `live-${uid}`)).catch(() => {}) },
          {
            text: 'Reprendre',
            onPress: () => {
              setResumeLive({
                title: typeof lv.title === 'string' ? lv.title : '',
                category: typeof lv.category === 'string' ? lv.category : 'Discussion',
                audience: lv.audience === 'followers' ? 'followers' : 'all',
                comments: lv.comments ?? 'all',
                mode: lv.mode === 'audio' ? 'audio' : 'video',
                ...(typeof lv.cover === 'string' ? { cover: lv.cover } : {}),
              });
              setLiveOpen(true);
            },
          },
        ]);
        return;
      }
      for (const f of ['lettres', 'motdor'] as const) {
        const d = await getDoc(doc(db, 'onAir', `${f}-${uid}`)).catch(() => null);
        const at = (d?.data()?.aliveAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        if (!d?.exists() || Date.now() - at > HOST_GONE_MS) continue;
        if (off) return;
        const name = f === 'lettres' ? 'Lettres d’Or' : 'Mot d’Or';
        Alert.alert('Ta partie est encore en cours', `${name} : tes joueurs t’attendent depuis la coupure. Tu veux reprendre ?`, [
          { text: 'Terminer le live', style: 'destructive', onPress: () => void deleteDoc(doc(db, 'onAir', `${f}-${uid}`)).catch(() => {}) },
          {
            text: 'Reprendre',
            onPress: () => {
              setResumeGame(f);
              if (f === 'lettres') setGameOpen(true);
              else setMotOpen(true);
            },
          },
        ]);
        return;
      }
      // joueur sur scène chez quelqu'un, sorti de l'app (appel, mise à jour) : sa place l'attend encore
      const seat = await lastSeat();
      if (!seat || off) return;
      const [air, live] = await Promise.all([
        getDoc(doc(db, 'onAir', seat.room)).catch(() => null),
        getDoc(doc(db, 'lives', seat.room)).catch(() => null),
      ]);
      const at = (air?.data()?.aliveAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const onStage = ((live?.data()?.stage as string[] | undefined) ?? []).includes(uid);
      if (!air?.exists() || Date.now() - at > HOST_GONE_MS || !onStage) return forgetSeat();
      if (off) return;
      const host = (air.data()?.pseudo as string | undefined) || 'ton hôte';
      Alert.alert('Ta partie est encore en cours', `Tu étais sur scène dans le live de ${host}. Ta place t’attend encore : tu veux revenir ?`, [
        { text: 'Non merci', style: 'cancel', onPress: forgetSeat },
        {
          text: 'Revenir',
          onPress: () => {
            setTab('home');
            setLiveToOpen({ room: seat.room, n: Date.now() });
          },
        },
      ]);
    })();
    return () => {
      off = true;
    };
  }, [user?.uid]);
  const [publish, setPublish] = useState<MediaKind | null>(null);

  const [adminAt, setAdminAt] = useState<AdminTab | null>(null);
  // notifications push : on range l'adresse du téléphone, et une alerte touchée ouvre le bon onglet
  const openPush = useCallback((d: PushData) => {
    // nouvel ami : son profil (pour l'ajouter en retour)
    if (d.kind === 'follow' && (d.uid || d.from)) {
      const uid = (d.uid || d.from)!;
      setProfileOf({ uid, pseudo: d.pseudo ?? '', name: d.pseudo ?? '' });
    }
    // j'aime, commentaire : la publication elle-même
    else if ((d.kind === 'like' || d.kind === 'comment') && d.postId) {
      getDoc(doc(db, 'posts', d.postId))
        .then((snap) => snap.exists() && setPostOpen(toPost(snap.id, snap.data())))
        .catch(() => setTab('inbox'));
    } else if (d.kind === 'like' || d.kind === 'comment' || d.kind === 'follow') setTab('inbox');
    // un live, ou ma demande acceptée dans un live : on y va
    else if (d.kind === 'live' || d.kind === 'accepted') {
      setTab('home');
      if (d.room) setLiveToOpen({ room: d.room, n: Date.now() });
    }
    else if (d.kind === 'dm' && d.from) {
      setTab('inbox');
      setChatToOpen({ uid: d.from, pseudo: d.pseudo, n: Date.now() });
    }
    // l'administration : un signalement ou un message d'aide
    else if ((d.kind === 'report' || d.kind === 'support') && isAdmin()) setAdminAt(d.kind === 'report' ? 'reports' : 'support');
    else if (d.kind === 'meet' && !STORE) {
      setWorldGoTo({ tab: d.tab === 'messages' ? 'messages' : 'hellos', n: Date.now() });
      setWorldOpen(true);
    }
  }, []);
  usePush(user && profile ? user.uid : null, openPush);
  useEnsurePublicIdentity(user && profile ? user.uid : null, profile?.pseudo, [profile?.prenom, profile?.nom].filter(Boolean).join(' '));
  const [homeTop, setHomeTop] = useState(0);
  // animation d'ouverture : l'accueil attend qu'elle soit finie pour lancer ses vidéos
  const [splash, setSplash] = useState(true);
  const endSplash = useCallback(() => setSplash(false), []);
  // un onglet visité reste monté pour garder sa position et son état
  const [visited, setVisited] = useState<Record<string, boolean>>({ home: true });
  const onUnread = useCallback((n: number) => setInboxBadge(n), []);

  // le bouton « + » ouvre le menu de création au lieu de changer d'onglet
  // la loupe de l'accueil : Découvrir, barre de recherche ouverte
  const [searchAt, setSearchAt] = useState(0);
  const onTab = (t: MainTab) => {
    if (t === 'create') return requireAuth('Connecte-toi pour lancer un live sur Zembo.', () => setCreateOpen(true));
    setVisited((v) => (v[t] ? v : { ...v, [t]: true }));
    setTab(t);
  };
  const page = (t: MainTab) => [StyleSheet.absoluteFill, { display: tab === t ? ('flex' as const) : ('none' as const) }];

  return (
    <>
      <StatusBar style="light" />
      <View style={styles.root}>
        <View style={styles.content}>
          {/* L'accueil reste monté pour garder la position dans le fil */}
          <HomeScreen
            // la page de connexion ouverte : le fil se tait (le live en aperçu aussi)
            focused={!splash && !authPrompt && tab === 'home' && !createOpen && !setupOpen && !table && !worldOpen && !talkOpen && !talkSetup && !talk && !karaokeSetup && !karaoke && !gameOpen && !motOpen && !champSetup && !champ && !millionOpen && !liveOpen && !publish && !watch}
            jumpTop={homeTop}
            openRoom={liveToOpen}
            onSearch={() => {
              setSearchAt(Date.now());
              onTab('discover');
            }}
          />
          {visited.discover && (
            <View style={page('discover')}>
              <DiscoverScreen focusSearch={searchAt} />
            </View>
          )}
          <View style={page('inbox')} pointerEvents={tab === 'inbox' ? 'auto' : 'none'}>
            {/* toujours monté pour tenir le badge des messages à jour */}
            <InboxScreen
              onUnread={onUnread}
              focused={tab === 'inbox'}
              openChat={chatToOpen}
              onOpenLive={(room) => {
                setTab('home');
                setLiveToOpen({ room, n: Date.now() });
              }}
              onOpenMeet={STORE ? undefined : () => {
                setWorldGoTo({ tab: 'hellos', n: Date.now() });
                setWorldOpen(true);
              }}
            />
          </View>
          {visited.profile && (
            <View style={page('profile')}>
              <ProfileScreen
                onStartTable={() => requireAuth('Connecte-toi pour lancer ta Zembo Table.', () => setSetupOpen(true))}
                onPublish={() => requireAuth('Connecte-toi pour publier sur Zembo.', () => setPublish('video'))}
              />
            </View>
          )}
        </View>
        <BottomNav value={tab} onChange={onTab} inboxBadge={inboxBadge} />
      </View>
      <CreateSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onPublish={(k) => {
          setCreateOpen(false);
          setTimeout(() => setPublish(k), 350);
        }}
        onPick={(kind) => {
          setCreateOpen(false);
          // répétition en spectateur : on entre dans un live fictif déjà commencé
          if (essai && essaiRole === 'viewer' && kind in ESSAI_FORMATS) return void setTimeout(() => setWatch(ESSAI_FORMATS[kind as keyof typeof ESSAI_FORMATS]), 350);
          if (kind === 'world') setTimeout(() => setWorldOpen(true), 250);
          else if (kind === 'talk') setTimeout(() => setTalkOpen(true), 350);
          else if (kind === 'game') setTimeout(() => setGameOpen(true), 350);
          else if (kind === 'motdor') setTimeout(() => setMotOpen(true), 350);
          else if (kind === 'champions') setTimeout(() => setChampSetup(true), 350);
          else if (kind === 'live' && pendingLive) {
            // un live déjà en cours : on le reprend plutôt que d'en lancer un second
            const l = pendingLive;
            Alert.alert('Tu as déjà un live en cours', 'Tes spectateurs t’attendent. Tu veux le reprendre ?', [
              { text: 'Annuler', style: 'cancel' },
              { text: 'Terminer ce live', style: 'destructive', onPress: endMyLive },
              { text: 'Reprendre', onPress: () => setTimeout(() => resumeMyLive(l), 350) },
            ]);
          } else if (kind === 'live') setTimeout(() => setLiveOpen(true), 350);
          else if (kind === 'million') setTimeout(() => setMillionOpen(true), 350);
          else setTimeout(() => setSetupOpen(true), 350);
        }}
      />
      <EssaiViewer format={watch} onClose={() => setWatch(null)} />
      <TableSetupSheet
        visible={setupOpen}
        onClose={() => setSetupOpen(false)}
        onStart={(c) => {
          setSetupOpen(false);
          setTimeout(() => setTable(c), 300);
        }}
      />
      <TableScreen config={table} onClose={() => setTable(null)} />
      <WorldRoom open={worldOpen} goTo={worldGoTo} onClose={() => setWorldOpen(false)} />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
      <VideoViewer posts={postOpen ? [postOpen] : []} start={postOpen ? 0 : null} onClose={() => setPostOpen(null)} />
      <TalkShowPicker
        visible={talkOpen}
        onClose={() => setTalkOpen(false)}
        onPick={(f) => {
          setTalkOpen(false);
          // avant le live : le formulaire (titre, description, commentaires, règles) ; le karaoké a le sien
          setTimeout(() => (f === 'karaoke' ? setKaraokeSetup(true) : setTalkSetup(f)), 400);
        }}
      />
      <TalkSetup
        format={talkSetup}
        onClose={() => setTalkSetup(null)}
        onStart={(f, c) => {
          setTalkConfig(c);
          setTalkSetup(null);
          setTimeout(() => setTalk(f), 400);
        }}
      />
      <SlamTherapie open={talk === 'slam'} config={talkConfig} onClose={() => setTalk(null)} />
      <MicroOuvert open={talk === 'open-mic'} config={talkConfig} onClose={() => setTalk(null)} />
      <KaraokeSetup
        open={karaokeSetup}
        onClose={() => setKaraokeSetup(false)}
        onStart={(c) => {
          setKaraokeSetup(false);
          setTimeout(() => setKaraoke(c), 400);
        }}
      />
      <KaraokeLive config={karaoke} onClose={() => setKaraoke(null)} />
      <LettresDor
        open={gameOpen}
        resume={resumeGame === 'lettres'}
        onClose={() => {
          setGameOpen(false);
          setResumeGame(null);
        }}
      />
      <ChampionsSetup open={champSetup} onClose={() => setChampSetup(false)} />
      <ChampionsShow start={champ} onClose={() => setChamp(null)} />
      <SimpleLive
        open={liveOpen}
        resume={resumeLive}
        onClose={() => {
          setLiveOpen(false);
          setResumeLive(null);
        }}
        onGame={(g) => {
          // la préparation se ferme (et rend la caméra), puis le jeu s'ouvre
          setLiveOpen(false);
          setTimeout(() => (g === 'game' ? setGameOpen(true) : g === 'motdor' ? setMotOpen(true) : setChampSetup(true)), 450);
        }}
      />
      <MillionSetup open={millionOpen} onClose={() => setMillionOpen(false)} />
      <MotDor
        open={motOpen}
        resume={resumeGame === 'motdor'}
        onClose={() => {
          setMotOpen(false);
          setResumeGame(null);
        }}
      />
      <PublishScreen
        kind={publish}
        onClose={() => setPublish(null)}
        onPublished={() => {
          setPublish(null);
          // retour sur l'accueil, tout en haut : la nouvelle publication est la première
          setVisited((v) => ({ ...v, home: true }));
          setTab('home');
          setHomeTop((n) => n + 1);
        }}
      />
      <AdminScreen open={!!adminAt} start={adminAt ?? 'home'} onClose={() => setAdminAt(null)} />
      {/* bandeau Zembo des notifications, quand l'app est ouverte */}
      {!splash && <InAppBanner onOpen={openPush} />}
      {!splash && pendingLive && tab === 'home' && !createOpen && <PendingLiveBanner onResume={() => resumeMyLive(pendingLive)} onEnd={endMyLive} />}
      {/* grands cadeaux en plein écran, par-dessus le live */}
      <GiftFxLayer />
      {splash && <SplashVideo onDone={endSplash} />}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1 },
});
