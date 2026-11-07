import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useWorld } from './store';
import { WorldIntro, WorldOnboarding } from './Onboarding';
import { WorldDiscover } from './Discover';
import { HelloFlow, type HelloStep } from './HelloFlow';
import { WorldHellos, WorldMessages, WorldThread, useMutualTodo } from './Tabs';
import { unreadOf } from './data';
import { WorldMyProfile } from './MyProfile';
import { WorldDock, WorldToast, worldBg, type WorldTab } from './ui';

// Zembo Meet : un espace à part dans Zembo, avec sa propre barre d'onglets
export function WorldRoom({ open, onClose, goTo }: { open: boolean; onClose: () => void; goTo?: { tab: WorldTab; n: number } | null }) {
  const { height } = useWindowDimensions();
  const y = useRef(new Animated.Value(height)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    Animated.timing(y, {
      toValue: open ? 0 : height,
      duration: open ? 380 : 280,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => finished && !open && setMounted(false));
  }, [open, height, y]);

  if (!mounted) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.layer, { transform: [{ translateY: y }] }]}>
      <Room onClose={onClose} goTo={goTo ?? null} />
    </Animated.View>
  );
}

function Room({ onClose, goTo }: { onClose: () => void; goTo: { tab: WorldTab; n: number } | null }) {
  const w = useWorld();
  if (!w.loaded)
    return (
      <View style={[styles.fill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={{ fontSize: 34 }}>🌍</Text>
        <ActivityIndicator color={colors.gold} style={{ marginTop: 14 }} />
      </View>
    );
  return <RoomReady onClose={onClose} goTo={goTo} />;
}

function RoomReady({ onClose, goTo }: { onClose: () => void; goTo: { tab: WorldTab; n: number } | null }) {
  const w = useWorld();
  const insets = useSafeAreaInsets();
  // profil d'une ancienne version (photos restées sur le téléphone) : on redemande les photos
  const [screen, setScreen] = useState<'intro' | 'onboarding' | 'main'>(w.needsPhotos ? 'onboarding' : w.profile.completed ? 'main' : 'intro');
  const [startStep, setStartStep] = useState(w.needsPhotos ? 2 : 1);
  const [tab, setTab] = useState<WorldTab>(goTo?.tab ?? 'discover');
  const [hello, setHello] = useState<{ id: string; step: HelloStep } | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const mutualTodo = useMutualTodo();
  const { touch, celebrate, clearCelebrate, showToast, refreshPeople } = w;

  // les profils à découvrir sont chargés à l'ouverture de Zembo Meet
  useEffect(() => {
    refreshPeople();
  }, [refreshPeople]);

  // une alerte touchée (nouveau Hello, message…) ouvre le bon onglet
  useEffect(() => {
    if (goTo && screen === 'main') {
      setTab(goTo.tab);
      setThread(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo?.n]);
  useEffect(() => {
    if (w.needsPhotos) showToast('Ajoute à nouveau tes photos pour que les autres puissent les voir');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // « je suis là » tant que Zembo Meet est ouvert
  useEffect(() => {
    if (screen !== 'main') return;
    touch();
    const t = setInterval(touch, 120_000);
    return () => clearInterval(t);
  }, [screen, touch]);
  // Hello mutuel tout juste arrivé : on fête ça
  useEffect(() => {
    if (!celebrate || screen !== 'main') return;
    setThread(null);
    setHello({ id: celebrate, step: 'celebration' });
    clearCelebrate();
  }, [celebrate, screen, clearCelebrate]);

  if (screen === 'intro')
    return (
      <View style={styles.fill}>
        <WorldIntro
          onBack={onClose}
          onStart={() => {
            setStartStep(1);
            setScreen('onboarding');
          }}
        />
        <WorldToast />
      </View>
    );

  if (screen === 'onboarding')
    return (
      <View style={styles.fill}>
        <WorldOnboarding
          key={startStep}
          start={startStep}
          onExit={() => setScreen(w.profile.completed ? 'main' : 'intro')}
          onDone={() => setScreen('main')}
        />
        <WorldToast />
      </View>
    );

  const unreadMsgs = w.connections.filter((c) => unreadOf(c.match, w.me ?? '')).length;
  const edit = (step: number) => {
    setStartStep(step);
    setScreen('onboarding');
  };

  return (
    <View style={styles.fill}>
      <View style={{ flex: 1 }}>
        {tab === 'discover' && (
          <WorldDiscover />
        )}
        {tab === 'hellos' && <WorldHellos onOpen={(id, step) => setHello({ id, step })} />}
        {tab === 'messages' && <WorldMessages onThread={setThread} onHellos={() => setTab('hellos')} />}
        {tab === 'profile' && (
          <WorldMyProfile
            onEdit={edit}
            onMessages={() => setTab('messages')}
            onQuit={() =>
              Alert.alert(
                'Quitter Zembo Meet ?',
                'Ton profil Zembo Meet, tes photos, tes Hellos, tes connexions et tes conversations Zembo Meet seront supprimés. Ton compte Zembo reste.',
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Quitter',
                    style: 'destructive',
                    onPress: () => {
                      void w.resetProfile();
                      w.showToast('Profil Zembo Meet supprimé');
                      setScreen('intro');
                    },
                  },
                ],
              )
            }
          />
        )}
      </View>
      <WorldDock value={tab} onChange={setTab} badges={{ hellos: w.pending.length + mutualTodo, messages: unreadMsgs }} />

      {/* sortir de Zembo Meet → retour à Zembo */}
      {tab !== 'discover' && (
        <Pressable onPress={onClose} hitSlop={10} style={[styles.exit, { top: insets.top + 12 }]}>
          <Ionicons name="close" size={18} color={colors.text} />
        </Pressable>
      )}
      {tab === 'discover' && (
        <Pressable onPress={onClose} hitSlop={10} style={[styles.exitDiscover, { top: insets.top + 70 }]}>
          <Ionicons name="chevron-down" size={14} color={colors.text} />
          <Text style={styles.exitText}>Zembo</Text>
        </Pressable>
      )}

      {thread && (
        <View style={StyleSheet.absoluteFill}>
          <WorldThread id={thread} onBack={() => setThread(null)} />
        </View>
      )}
      {hello && (
        <HelloFlow
          key={`${hello.id}-${hello.step}`}
          personId={hello.id}
          initial={hello.step}
          onClose={() => setHello(null)}
          onOpenThread={(id) => {
            setHello(null);
            setTab('messages');
            setThread(id);
          }}
        />
      )}
      <WorldToast />
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 60, backgroundColor: worldBg },
  fill: { flex: 1, backgroundColor: worldBg },
  exit: {
    position: 'absolute',
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitDiscover: {
    position: 'absolute',
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  exitText: { color: colors.text, fontSize: 11, fontWeight: '700' },
});
