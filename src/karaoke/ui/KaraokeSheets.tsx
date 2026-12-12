import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../../theme';
import { Sheet, tap } from '../../talk/LiveKit';
import { Avatar } from '../../lib/profiles';
import type { MixerCapabilities } from '../audio/KaraokeAudioMixer';
import { STATUS_LABEL, pending, waiting } from '../session/queue';
import type { KaraokeSessionState, QueueEntry, Singer, SingerAudioSettings } from '../types';

// Les feuilles de la salle de karaoké : file d'attente, réglages audio du chanteur.

// ───────── File d'attente ─────────

export function QueueSheet({
  open,
  onClose,
  state,
  me,
  isHost,
  candidates,
  onAccept,
  onRefuse,
  onMove,
  onCall,
  onStart,
  onInvite,
  onLeave,
  onAsk,
}: {
  open: boolean;
  onClose: () => void;
  state: KaraokeSessionState | null;
  me: string;
  isHost: boolean;
  /** personnes que l'hôte peut inviter directement (celles qui écrivent dans le chat) */
  candidates: Singer[];
  onAccept: (uid: string) => void;
  onRefuse: (uid: string) => void;
  onMove: (uid: string, dir: -1 | 1) => void;
  onCall: (uid: string) => void;
  onStart: (uid: string) => void;
  onInvite: (who: Singer) => void;
  onLeave: () => void;
  onAsk: () => void;
}) {
  const queue = state?.queue ?? [];
  const line = waiting(queue);
  const asks = pending(queue);
  const mine = queue.find((e) => e.uid === me);
  const free = !state?.performance;
  const inQueue = new Set(queue.map((e) => e.uid));
  const invitable = candidates.filter((c) => !inQueue.has(c.uid) && c.uid !== me && c.uid !== state?.performance?.singer.uid).slice(0, 8);

  const entry = (e: QueueEntry, pos: number | null) => (
    <View key={e.uid} style={styles.row}>
      {pos !== null ? <Text style={styles.pos}>{pos}</Text> : <Ionicons name="hand-left-outline" size={15} color={colors.goldLight} style={{ width: 20 }} />}
      <Avatar uid={e.uid} name={e.pseudo} size={38} />
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {e.pseudo}
          {e.uid === me ? ' (toi)' : ''}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {e.song ? `${e.song.title} · ${e.song.artist}` : 'Chanson pas encore choisie'}
        </Text>
        <Text style={[styles.status, (e.status === 'ready' || e.status === 'next') && { color: colors.goldLight }]}>{STATUS_LABEL[e.status]}</Text>
      </View>
      {isHost && e.status === 'requested' && (
        <>
          <IconBtn icon="close" onPress={() => onRefuse(e.uid)} label="Refuser" />
          <IconBtn icon="checkmark" gold onPress={() => onAccept(e.uid)} label="Accepter" />
        </>
      )}
      {isHost && e.status !== 'requested' && (
        <>
          <IconBtn icon="chevron-up" onPress={() => onMove(e.uid, -1)} label="Monter dans la file" />
          <IconBtn icon="chevron-down" onPress={() => onMove(e.uid, 1)} label="Descendre dans la file" />
          <IconBtn icon="trash-outline" onPress={() => onRefuse(e.uid)} label="Retirer" />
          {!!e.song &&
            (free && (e.status === 'ready' || e.status === 'next') ? (
              <IconBtn icon="mic" gold onPress={() => onStart(e.uid)} label="Faire monter sur scène" />
            ) : (
              e.status === 'accepted' && <IconBtn icon="notifications-outline" onPress={() => onCall(e.uid)} label="Appeler" />
            ))}
        </>
      )}
    </View>
  );

  return (
    <Sheet open={open} onClose={onClose} title="File d’attente" subtitle={line.length ? `${line.length} ${line.length > 1 ? 'personnes attendent' : 'personne attend'} leur tour` : 'Personne n’attend pour le moment'}>
      <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
        {line.map((e, i) => entry(e, i + 1))}
        {asks.length > 0 && <Text style={styles.label}>{isHost ? 'DEMANDES À VALIDER' : 'EN ATTENTE DE L’HÔTE'}</Text>}
        {asks.map((e) => entry(e, null))}
        {isHost && invitable.length > 0 && (
          <>
            <Text style={styles.label}>INVITER DIRECTEMENT</Text>
            {invitable.map((c) => (
              <View key={c.uid} style={styles.row}>
                <View style={{ width: 20 }} />
                <Avatar uid={c.uid} name={c.pseudo} size={38} />
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>
                  {c.pseudo}
                </Text>
                <Pressable onPress={() => (tap(), onInvite(c))} style={styles.ghost}>
                  <Text style={styles.ghostText}>Inviter à chanter</Text>
                </Pressable>
              </View>
            ))}
          </>
        )}
      </ScrollView>
      {!isHost &&
        (mine ? (
          <Pressable onPress={() => (tap(), onLeave())} style={[styles.cta, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
            <Text style={{ color: colors.text, fontWeight: '800' }}>Quitter la file</Text>
          </Pressable>
        ) : (
          state?.mode !== 'solo' && (
            <Pressable onPress={() => (tap(), onAsk())}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Text style={{ color: '#1D1405', fontWeight: '900' }}>🎤 Je veux chanter</Text>
              </LinearGradient>
            </Pressable>
          )
        ))}
    </Sheet>
  );
}

function IconBtn({ icon, onPress, gold, label }: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; gold?: boolean; label: string }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} hitSlop={4} accessibilityLabel={label} style={[styles.iconBtn, gold && { backgroundColor: colors.gold }]}>
      <Ionicons name={icon} size={15} color={gold ? '#1D1405' : colors.text} />
    </Pressable>
  );
}

// ───────── Réglages audio du chanteur ─────────

function Level({ label, value, onChange, disabled, hint }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; hint?: string }) {
  const steps = 10;
  return (
    <View style={[styles.level, disabled && { opacity: 0.4 }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={styles.levelLabel}>{label}</Text>
        <Text style={styles.levelValue}>{disabled ? (hint ?? 'Bientôt') : `${Math.round(value * 100)} %`}</Text>
      </View>
      <View style={styles.segs}>
        {Array.from({ length: steps }, (_, i) => (
          <Pressable key={i} disabled={disabled} onPress={() => (tap(), onChange((i + 1) / steps === value ? i / steps : (i + 1) / steps))} style={styles.segHit}>
            <View style={[styles.seg, i < Math.round(value * steps) && !disabled && { backgroundColor: colors.gold }]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Toggle({ label, sub, on, onChange, disabled }: { label: string; sub?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable disabled={disabled} onPress={() => (tap(), onChange(!on))} style={[styles.toggle, disabled && { opacity: 0.4 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.levelLabel}>{label}</Text>
        {!!sub && <Text style={styles.sub}>{sub}</Text>}
      </View>
      <View style={[styles.switch, on && !disabled && { backgroundColor: colors.gold }]}>
        <View style={[styles.knob, on && !disabled && { alignSelf: 'flex-end', backgroundColor: '#1D1405' }]} />
      </View>
    </Pressable>
  );
}

export function AudioSettingsSheet({
  open,
  onClose,
  settings,
  onChange,
  caps,
  hasGuide,
  micHeard,
  micOpen,
}: {
  open: boolean;
  onClose: () => void;
  settings: SingerAudioSettings;
  onChange: (patch: Partial<SingerAudioSettings>) => void;
  caps: MixerCapabilities;
  /** la chanson en cours a une voix guide */
  hasGuide: boolean;
  /** test du micro : le live entend ta voix en ce moment */
  micHeard: boolean;
  micOpen: boolean;
}) {
  const lat = settings.outputLatencyMs;
  return (
    <Sheet open={open} onClose={onClose} title="Réglages audio" subtitle="🎧 Chante avec des écouteurs : ton micro n’envoie que ta voix.">
      <ScrollView style={{ maxHeight: 460 }}>
        <View style={styles.micTest}>
          <Ionicons name={micHeard ? 'mic' : 'mic-outline'} size={18} color={micHeard ? '#7FD8A8' : colors.textDim} />
          <Text style={[styles.sub, { flex: 1, marginTop: 0 }, micHeard && { color: '#7FD8A8' }]}>
            {!micOpen ? 'Test du micro : il s’ouvre quand tu es sur scène.' : micHeard ? 'On t’entend bien ✓' : 'Test du micro : dis quelques mots…'}
          </Text>
        </View>
        <Level label="Volume de la musique" value={settings.instrumentalVolume} onChange={(v) => onChange({ instrumentalVolume: v })} disabled={!caps.instrumentalVolume} />
        <Level label="Volume du micro" value={settings.micVolume} onChange={(v) => onChange({ micVolume: v })} disabled={!caps.micVolume} />
        <Toggle
          label="Voix guide"
          sub={hasGuide ? 'Une mélodie qui t’aide à suivre (toi seul l’entends pour l’instant).' : 'Pas de voix guide pour cette chanson.'}
          on={settings.guideVocalOn}
          onChange={(v) => onChange({ guideVocalOn: v })}
          disabled={!caps.guideVocal || !hasGuide}
        />
        {settings.guideVocalOn && hasGuide && <Level label="Volume de la voix guide" value={settings.guideVocalVolume} onChange={(v) => onChange({ guideVocalVolume: v })} />}
        <Toggle
          label="Mode chant"
          sub={caps.singingMode ? 'Retire le filtre pensé pour la parole, qui coupe les notes tenues. Écouteurs obligatoires.' : 'Pas encore disponible sur ce téléphone.'}
          on={settings.noiseReduction}
          onChange={(v) => onChange({ noiseReduction: v })}
          disabled={!caps.singingMode}
        />
        <Level label="Réverbération" value={settings.reverb} onChange={(v) => onChange({ reverb: v })} disabled={!caps.reverb} />
        <View style={styles.level}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.levelLabel}>Décalage des écouteurs</Text>
            <Text style={styles.levelValue}>{lat} ms</Text>
          </View>
          <Text style={styles.sub}>Avec des écouteurs Bluetooth, la musique t’arrive en retard. Augmente si le public t’entend en avance sur les paroles.</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {[0, 100, 200, 300].map((v) => (
              <Pressable key={v} onPress={() => (tap(), onChange({ outputLatencyMs: v }))} style={[styles.chip, lat === v && { backgroundColor: colors.gold, borderColor: colors.gold }]}>
                <Text style={[styles.chipText, lat === v && { color: '#1D1405' }]}>{v === 0 ? 'Filaire' : `${v} ms`}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Level label="Tonalité" value={0.5} onChange={() => {}} disabled hint={caps.keyShift ? undefined : 'Bientôt'} />
        <Level label="Tempo" value={0.5} onChange={() => {}} disabled hint={caps.tempo ? undefined : 'Bientôt'} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  pos: { width: 20, color: colors.goldLight, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  name: { color: colors.text, fontSize: 14, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 12, marginTop: 2 },
  status: { color: colors.textFaint, fontSize: 11, fontWeight: '700', marginTop: 1 },
  label: { color: colors.textFaint, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2, marginTop: 14, marginBottom: 4 },
  iconBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  ghost: { paddingHorizontal: 12, height: 32, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)', justifyContent: 'center' },
  ghostText: { color: colors.goldLight, fontSize: 12, fontWeight: '800' },
  cta: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  level: { paddingVertical: 9 },
  levelLabel: { color: colors.text, fontSize: 14, fontWeight: '800' },
  levelValue: { color: colors.goldLight, fontSize: 12.5, fontWeight: '800' },
  segs: { flexDirection: 'row', gap: 4, marginTop: 6 },
  segHit: { flex: 1, paddingVertical: 8 },
  seg: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  switch: { width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.white },
  micTest: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', marginBottom: 4 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', justifyContent: 'center' },
  chipText: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
});
