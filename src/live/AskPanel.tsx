import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { auth } from '../lib/firebase';
import { Avatar } from '../lib/profiles';
import { Sheet, tap } from '../talk/LiveKit';
import { M } from './mod/ui';

// Demander à participer : le même panneau dans tous les lives, ouvert par le petit bonhomme « + » de la barre du bas.
// Chaque format dit seulement ce qui change (le titre, le bouton, les places) ; la file d'attente vient du serveur.
// On envoie, le panneau se ferme ; si on le rouvre, sa place dans la liste est écrite au même endroit (décision de Madina).
// La caméra et le micro ne sont demandés qu'une fois la personne acceptée (GuestPrepare).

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
  /** ce bouton ne demande rien à l'hôte : on monte tout de suite, ou on remplit d'abord quelque chose */
  instant?: boolean;
  /** salon audio : pas de caméra */
  audio?: boolean;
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

const rank = (n: number) => (n === 1 ? 'Tu es 1er(e) sur la liste d’attente' : `Tu es ${n}e sur la liste d’attente`);

export function AskPanel({ open, onClose, ask, order, host, end, onCancel, say }: { open: boolean; onClose: () => void; ask: AskUp | null; /** les demandes en attente, dans l'ordre (uid) */ order: string[]; host: { uid: string; name: string }; end: AskEnd; onCancel: () => void; say: (t: string) => void }) {
  // le panneau garde son contenu pendant qu'il descend
  const [last, setLast] = useState(ask);
  if (ask && ask !== last) setLast(ask);
  const a = ask ?? last;
  return (
    <Sheet open={open && !!ask} onClose={onClose} dark>
      {a && <Body a={a} order={order} host={host} end={end} onCancel={onCancel} onClose={onClose} say={say} />}
    </Sheet>
  );
}

/** Le même écran avant et après : seule la ligne sous le titre dit combien attendent, puis ma place dans la liste */
function Body({ a, order, host, end, onCancel, onClose, say }: { a: AskUp; order: string[]; host: { uid: string; name: string }; end: AskEnd; onCancel: () => void; onClose: () => void; say: (t: string) => void }) {
  const me = auth.currentUser?.uid ?? '';
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const place = order.indexOf(me) + 1;
  const waiting = order.length;
  const act = async (what: () => Promise<unknown> | void, done?: string) => {
    if (busy) return;
    tap();
    setBusy(true);
    setProblem(false);
    try {
      await what();
      // c'est fait : le panneau se ferme tout seul
      onClose();
      if (done) say(done);
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  const send = () => act(a.send, a.instant ? undefined : 'Demande envoyée');
  const cancel = () =>
    act(() => {
      onCancel();
      return a.cancel();
    }, 'Demande annulée');
  const count = waiting ? `${people(waiting)} ${waiting > 1 ? 'ont envoyé' : 'a envoyé'} une demande` : 'Aucune demande en attente';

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
      <Text style={styles.title}>{a.asked ? 'Demande envoyée' : a.title}</Text>
      <Text style={a.asked && place ? styles.place : styles.sub}>{a.asked && place ? rank(place) : count}</Text>
      {end && <Text style={styles.problem}>{end === 'refused' ? 'L’hôte n’a pas accepté ta demande cette fois. Tu peux redemander.' : 'Ta demande a expiré sans réponse. Tu peux redemander.'}</Text>}
      {a.free !== null && <Facts list={[a.free ? places(a.free) : 'Toutes les places sont prises']} />}
      <Text style={styles.note}>{a.asked ? a.when : (a.closed ?? `Tu choisiras ${a.audio ? 'ton micro' : 'ta caméra et ton micro'} ${a.instant ? 'avant de monter' : 'quand tu seras accepté(e)'}.`)}</Text>
      {problem && <Text style={styles.problem}>Connexion perdue. Réessaie dans un instant.</Text>}
      {a.asked ? (
        <Pressable onPress={() => void cancel()} disabled={busy} hitSlop={10} style={styles.cancel} accessibilityRole="button">
          <Text style={styles.cancelText}>Annuler ma demande</Text>
        </Pressable>
      ) : (
        <Pressable onPress={() => void send()} disabled={busy || !!a.closed} style={({ pressed }) => [{ alignSelf: 'stretch' }, (busy || !!a.closed) && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
          <LinearGradient colors={['#F0D58A', '#D9B85D', '#B8913A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.btn}>
            <Text style={styles.btnText}>{busy ? 'Envoi…' : a.cta}</Text>
          </LinearGradient>
        </Pressable>
      )}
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
  problem: { color: '#FFB4AE', fontSize: 13.5, lineHeight: 19, fontWeight: '600', textAlign: 'center' },
  btn: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  btnText: { color: M.ink, fontSize: 17, fontWeight: '800' },
  cancel: { paddingVertical: 12, marginTop: 2 },
  cancelText: { color: M.dim, fontSize: 14.5, fontWeight: '700', textDecorationLine: 'underline' },
});
