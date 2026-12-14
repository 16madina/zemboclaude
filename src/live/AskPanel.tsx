import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { auth } from '../lib/firebase';
import { Avatar } from '../lib/profiles';
import { Sheet, tap } from '../talk/LiveKit';
import { CameraPreview, mediaAvailable } from './media';
import { M } from './mod/ui';
import { askCamera, cameraAccess } from './camAccess';

// Demander à participer : le même panneau dans tous les lives, ouvert par le petit bonhomme « + » de la barre du bas.
// Chaque format dit seulement ce qui change (le titre, le bouton, les places) ; la file d'attente vient du serveur.
// Le live continue derrière. Fermer le panneau ne retire pas la demande.

export type AskUp = {
  /** « Demander à jouer à Lettres d'Or » */
  title: string;
  /** le bouton : « Envoyer une demande », « Demander à jouer »… */
  cta: string;
  /** places libres maintenant ; null : ce format n'a pas de places (chacun passe à son tour) */
  free: number | null;
  /** quand on monte, une fois la demande envoyée : « Tu montes à la prochaine manche » */
  when: string;
  /** ma demande est partie */
  asked: boolean;
  /** l'hôte a fermé les demandes (ou les réserve à ses amis) : dit pourquoi */
  closed?: string | null;
  /** jeux : la caméra s'allume en montant ; on demande l'accès avant, et on se voit pendant l'attente */
  camera?: boolean;
  send: () => Promise<unknown> | void;
  cancel: () => Promise<unknown>;
};
/** Au-delà, une demande sans réponse est retirée par le serveur (functions/index.js : ASK_MIN) */
const EXPIRES = 44 * 60_000;

/** Ce qui est arrivé à ma dernière demande, quand elle a disparu sans que je la retire */
export type AskEnd = 'refused' | 'expired' | null;
export function useAskEnd(asked: boolean, onStage: boolean): { end: AskEnd; cancelled: () => void; clear: () => void } {
  const [end, setEnd] = useState<AskEnd>(null);
  const was = useRef(0);
  const mine = useRef(false);
  useEffect(() => {
    if (asked) {
      was.current = Date.now();
      mine.current = false;
      return;
    }
    if (!was.current || onStage) {
      was.current = 0;
      return;
    }
    const age = Date.now() - was.current;
    // l'hôte vient peut-être de me faire monter : la demande disparaît un instant avant que la scène change
    const t = setTimeout(() => {
      was.current = 0;
      if (!mine.current) setEnd(age > EXPIRES ? 'expired' : 'refused');
    }, 1500);
    return () => clearTimeout(t);
  }, [asked, onStage]);
  // une nouvelle demande est partie : l'ancienne réponse ne compte plus
  return { end: asked ? null : end, cancelled: () => void (mine.current = true), clear: () => setEnd(null) };
}

const people = (n: number) => `${n} personne${n > 1 ? 's' : ''}`;
const places = (n: number) => `${n} place${n > 1 ? 's' : ''} libre${n > 1 ? 's' : ''}`;

export function AskPanel({ open, onClose, ask, order, host, end, onCancel }: { open: boolean; onClose: () => void; ask: AskUp | null; /** les demandes en attente, dans l'ordre (uid) */ order: string[]; host: { uid: string; name: string }; end: AskEnd; onCancel: () => void }) {
  // le panneau garde son contenu pendant qu'il descend
  const [last, setLast] = useState(ask);
  if (ask && ask !== last) setLast(ask);
  const a = ask ?? last;
  return (
    <Sheet open={open && !!ask} onClose={onClose} dark>
      {a && <Body key={String(a.asked)} a={a} order={order} host={host} end={end} open={open} onCancel={onCancel} />}
    </Sheet>
  );
}

function Body({ a, order, host, end, open, onCancel }: { a: AskUp; order: string[]; host: { uid: string; name: string }; end: AskEnd; open: boolean; onCancel: () => void }) {
  const me = auth.currentUser?.uid ?? '';
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'cam' | 'net' | null>(null);
  const place = order.indexOf(me) + 1;
  const waiting = order.length;
  const send = async () => {
    if (busy) return;
    tap();
    setBusy(true);
    setProblem(null);
    try {
      if (a.camera && !(await askCamera())) return (setBusy(false), setProblem('cam'));
      await a.send();
      // partie : le panneau change dès que la demande est enregistrée (pas de deuxième envoi entre-temps)
      setTimeout(() => setBusy(false), 4000);
    } catch {
      setBusy(false);
      setProblem('net');
    }
  };
  const cancel = () => {
    if (busy) return;
    tap();
    setBusy(true);
    onCancel();
    a.cancel()
      .catch(() => setProblem('net'))
      .finally(() => setBusy(false));
  };
  const count = waiting ? `${people(waiting)} ${waiting > 1 ? 'ont envoyé' : 'a envoyé'} une demande` : 'Aucune demande en attente';

  if (a.asked)
    return (
      <View style={styles.body}>
        {a.camera ? <Mirror open={open} /> : <Waiting uid={me} />}
        <Text style={styles.title}>Demande envoyée</Text>
        {place > 0 && (
          <Text style={styles.place}>
            {place === 1 ? 'Tu es le prochain sur la liste' : `Tu es en ${place}e position`}
          </Text>
        )}
        <Facts list={[waiting > 1 ? `${people(waiting)} en attente` : 'Tu es seul(e) à attendre', a.free === null ? null : a.free ? places(a.free) : 'Toutes les places sont prises']} />
        <Text style={styles.note}>{a.when} Tu peux fermer ce panneau : ta demande reste active.</Text>
        {problem === 'net' && <Text style={styles.problem}>Connexion perdue. Réessaie dans un instant.</Text>}
        <Pressable onPress={cancel} disabled={busy} style={({ pressed }) => [styles.btn, styles.ghost, (pressed || busy) && { opacity: 0.6 }]} accessibilityRole="button">
          <Text style={styles.ghostText}>Annuler ma demande</Text>
        </Pressable>
      </View>
    );

  return (
    <View style={styles.body}>
      <View style={styles.faces}>
        <View style={styles.face}>
          <Avatar uid={host.uid} name={host.name} size={72} />
        </View>
        <View style={[styles.face, { marginLeft: -14 }]}>
          <Avatar uid={me} name="Toi" size={72} />
        </View>
      </View>
      <Text style={styles.title}>{a.title}</Text>
      <Text style={styles.sub}>{count}</Text>
      {end && <Text style={styles.problem}>{end === 'refused' ? 'L’hôte n’a pas accepté ta demande cette fois. Tu peux redemander.' : 'Ta demande a expiré sans réponse. Tu peux redemander.'}</Text>}
      {a.free !== null && <Facts list={[a.free ? places(a.free) : 'Toutes les places sont prises']} />}
      <Text style={styles.note}>
        {a.closed ?? (a.free === 0 ? 'Tu rejoindras la file d’attente, dans l’ordre d’arrivée.' : a.camera ? 'Ta caméra s’allumera quand tu monteras.' : 'Tu vérifieras ta caméra et ton micro avant d’être en direct.')}
      </Text>
      {problem === 'cam' && (
        <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button">
          <Text style={styles.problem}>
            Il faut ta caméra et ton micro pour jouer. <Text style={{ textDecorationLine: 'underline' }}>Ouvrir les réglages</Text>
          </Text>
        </Pressable>
      )}
      {problem === 'net' && <Text style={styles.problem}>Ta demande n’est pas partie. Réessaie dans un instant.</Text>}
      <Pressable onPress={() => void send()} disabled={busy || !!a.closed} style={({ pressed }) => [{ alignSelf: 'stretch' }, (busy || !!a.closed) && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
        <LinearGradient colors={['#F0D58A', '#D9B85D', '#B8913A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.btn}>
          <Text style={styles.btnText}>{busy ? 'Envoi…' : a.cta}</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

function Facts({ list }: { list: (string | null)[] }) {
  return (
    <View style={styles.facts}>
      {list.map(
        (x) =>
          !!x && (
            <View key={x} style={styles.fact}>
              <Text style={styles.factText}>{x}</Text>
            </View>
          ),
      )}
    </View>
  );
}

/** Deux ondes dorées autour de moi : la demande attend une réponse */
function Waiting({ uid }: { uid: string }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 2200, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [v]);
  const wave = (from: number) => {
    const at = Animated.modulo(Animated.add(v, from), 1);
    return { opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }), transform: [{ scale: at.interpolate({ inputRange: [0, 1], outputRange: [1, 1.75] }) }] };
  };
  return (
    <View style={styles.waiting} accessibilityLabel="En attente de la réponse de l’hôte">
      <Animated.View style={[styles.wave, wave(0)]} />
      <Animated.View style={[styles.wave, wave(0.5)]} />
      <View style={styles.face}>
        <Avatar uid={uid} name="Toi" size={72} />
      </View>
      <Hourglass />
    </View>
  );
}
/** Le sablier se retourne toutes les deux secondes : on attend une réponse */
function Hourglass({ corner }: { corner?: boolean }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([Animated.delay(1500), Animated.timing(v, { toValue: 1, duration: 500, easing: Easing.inOut(Easing.cubic), useNativeDriver: true })]));
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <View style={[styles.glass, corner && { right: 8 }]}>
      <Animated.View style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
        <MaterialCommunityIcons name="timer-sand" size={15} color={M.ink} />
      </Animated.View>
    </View>
  );
}

/** Jeux : je me vois pendant l'attente ; personne d'autre ne me voit encore */
function Mirror({ open }: { open: boolean }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    void cameraAccess().then(setOk);
  }, []);
  if (!ok || !mediaAvailable) return <Waiting uid={auth.currentUser?.uid ?? ''} />;
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <View style={styles.mirror}>
        <CameraPreview active={open} style={StyleSheet.absoluteFill as object} />
        <Hourglass corner />
      </View>
      <Text style={styles.small}>Toi seul(e) te vois pour l’instant</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', gap: 10, paddingTop: 12 },
  faces: { flexDirection: 'row', marginBottom: 2 },
  face: { borderRadius: 42, borderWidth: 2, borderColor: M.gold, padding: 2, backgroundColor: M.bg },
  title: { color: M.text, fontSize: 21, lineHeight: 26, fontWeight: '800', textAlign: 'center', marginTop: 4 },
  sub: { color: M.dim, fontSize: 15, textAlign: 'center' },
  place: { color: M.goldLight, fontSize: 16.5, fontWeight: '800', textAlign: 'center' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  fact: { height: 32, paddingHorizontal: 13, borderRadius: 16, justifyContent: 'center', backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  factText: { color: M.text, fontSize: 13, fontWeight: '700' },
  note: { color: M.faint, fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 12 },
  small: { color: M.faint, fontSize: 12 },
  problem: { color: '#FFB4AE', fontSize: 13.5, lineHeight: 19, fontWeight: '600', textAlign: 'center' },
  btn: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  btnText: { color: M.ink, fontSize: 17, fontWeight: '800' },
  ghost: { alignSelf: 'stretch', backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  ghostText: { color: M.text, fontSize: 16, fontWeight: '700' },
  waiting: { height: 104, width: 180, alignItems: 'center', justifyContent: 'center' },
  wave: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 1.5, borderColor: M.gold },
  glass: { position: 'absolute', bottom: 8, right: 46, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: M.gold },
  mirror: { width: 118, height: 158, borderRadius: 18, overflow: 'hidden', borderWidth: 2, borderColor: M.gold, backgroundColor: '#17171B' },
});
