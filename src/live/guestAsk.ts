// L'hôte peut couper le micro ou la caméra d'un invité, jamais les rallumer à sa place : il le lui demande,
// et l'invité accepte ou refuse. Les demandes passent par la salle vidéo, seulement entre ces deux téléphones.

export const ASK_TOPIC = 'zembo-ask';
export const REPLY_TOPIC = 'zembo-ask-reply';
export type AskWhat = 'cam' | 'mic';

/** Message reçu d'un autre téléphone : on n'accepte que ce qu'on connaît */
export function readAsk(data: unknown): AskWhat | null {
  const w = (data as { what?: unknown } | null)?.what;
  return w === 'cam' || w === 'mic' ? w : null;
}
export function readReply(data: unknown): { what: AskWhat; ok: boolean } | null {
  const what = readAsk(data);
  return what ? { what, ok: (data as { ok?: unknown }).ok === true } : null;
}

/** Une demande par personne toutes les 10 secondes : on ne harcèle pas un invité */
export const ASK_EVERY_MS = 10_000;
export function makeAskLimit(now: () => number = Date.now) {
  const last = new Map<string, number>();
  return (uid: string, what: AskWhat) => {
    const key = `${uid}|${what}`;
    if (now() - (last.get(key) ?? -Infinity) < ASK_EVERY_MS) return false;
    last.set(key, now());
    return true;
  };
}

export type GuestAction = 'mute' | 'unmute' | 'askMic' | 'camOff' | 'camBack' | 'askCam';
/** Ce que l'hôte peut faire sur le micro et la caméra d'un invité, d'après leur état réel */
export function guestActions(g: { muted: boolean; micOn: boolean; camBlocked: boolean; camOn: boolean }): [GuestAction, GuestAction] {
  return [g.muted ? 'unmute' : g.micOn ? 'mute' : 'askMic', g.camBlocked ? 'camBack' : g.camOn ? 'camOff' : 'askCam'];
}

// Salon audio : tout le monde peut lever la main, et l'hôte donne la parole.
export type RaisedHand = { uid: string; name: string; seated: boolean };
/** Les mains levées, dans l'ordre à servir : les personnes déjà montées, puis celles qui écoutent */
export function raisedHands(hands: string[], seated: { uid: string; name: string }[], asks: { uid: string; pseudo: string }[]): RaisedHand[] {
  const up = hands.flatMap((u) => seated.filter((s) => s.uid === u)).map((s) => ({ uid: s.uid, name: s.name, seated: true }));
  const listening = asks.filter((r) => !seated.some((s) => s.uid === r.uid)).map((r) => ({ uid: r.uid, name: r.pseudo || 'Quelqu’un', seated: false }));
  return [...up, ...listening];
}
/** Donner la parole : faire monter, rendre le micro, demander de l'ouvrir, ou rien s'il est déjà ouvert */
export const floorAction = (g: { seated: boolean; muted: boolean; micOn: boolean }): 'rise' | 'unmute' | 'askMic' | 'none' =>
  !g.seated ? 'rise' : g.muted ? 'unmute' : g.micOn ? 'none' : 'askMic';

/** Une fois accepté(e) par l'hôte, on a une minute pour se préparer et monter ; ensuite la place est rendue */
export const SEAT_MS = 60_000;
export const secondsLeft = (from: number, now: number) => Math.max(0, Math.ceil((from + SEAT_MS - now) / 1000));

/** Caméra et micro ne partent que pour l'hôte, ou pour un invité qui a dit oui dans l'aperçu */
export const mayPublish = (role: 'host' | 'guest' | 'viewer', ready: boolean) => role === 'host' || (role === 'guest' && ready);
