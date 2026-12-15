import { useEffect, useReducer, useRef, useState } from 'react';
import { Alert, AppState, Linking, NativeModules, PermissionsAndroid, Platform, TurboModuleRegistry, type ViewStyle } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { LocalVideoTrack, Participant, Room } from 'livekit-client';
import type { VideoTrackProps } from '@livekit/react-native';
import { app, auth } from '../lib/firebase';
import { reportError } from '../lib/errors';
import { keepConnected } from './connection';
import { essai } from './db';
import { useGhost } from './essai/ghost';
import { fakeRoom, isFake } from './essai/people';

// Caméras et micros des lives (LiveKit).
// La vidéo en direct demande du code natif qu'Expo Go n'a pas : dans Expo Go, l'app marche
// normalement mais sans vraie caméra (on garde les photos). Il faut une version installable
// de l'app (build de développement) pour les vraies caméras.

const hasWebRTC = (() => {
  try {
    return !!(TurboModuleRegistry.get('WebRTCModule') ?? NativeModules.WebRTCModule);
  } catch {
    return false;
  }
})();
export const mediaAvailable = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && hasWebRTC;

type RN = typeof import('@livekit/react-native');
type LK = typeof import('livekit-client');
type RTC = typeof import('@livekit/react-native-webrtc');
let rn: RN | null = null;
let lk: LK | null = null;
let rtc: RTC | null = null;
if (mediaAvailable) {
  rn = require('@livekit/react-native') as RN;
  lk = require('livekit-client') as LK;
  rtc = require('@livekit/react-native-webrtc') as RTC;
  rn.registerGlobals();
}

const functions = getFunctions(app, 'europe-west1');
type TokenReply = { url: string; token: string; onStage: boolean; host: boolean };
export type TrackRef = NonNullable<VideoTrackProps['trackRef']>;
export type MediaStatus = 'off' | 'connecting' | 'on' | 'error';

/**
 * Salle vidéo d'un live. Se connecte quand `room` est donné, puis :
 * - `publish` : ta caméra est diffusée (tu es sur scène) ;
 * - `mic` : ton micro est ouvert (coupé pendant le chrono, par exemple).
 */
// La session audio du téléphone est partagée : on ne la coupe que quand plus aucun live ne s'en sert
let audioUsers = 0;
async function audioOn() {
  audioUsers += 1;
  if (audioUsers !== 1) return;
  if (Platform.OS === 'android') {
    // Android : par défaut LiveKit prend tout le son du téléphone (« focus audio ») et les autres lecteurs
    // se taisent (effets sonores de Mot d'Or, mélodie de Mic d'Or). On garde le mode « communication »
    // (anti-écho pour les micros) sans prendre le focus, et le son sort par le haut-parleur.
    await rn!.AudioSession.configureAudio({
      android: {
        preferredOutputList: ['bluetooth', 'headset', 'speaker'],
        audioTypeOptions: { ...rn!.AndroidAudioTypePresets.communication, manageAudioFocus: false },
      },
    }).catch(() => {});
  }
  await rn!.AudioSession.startAudioSession();
}
function audioOff() {
  audioUsers = Math.max(0, audioUsers - 1);
  if (audioUsers === 0) void rn!.AudioSession.stopAudioSession();
}

// ── Caméra et micro bloqués (refusés une fois dans les réglages du téléphone) ──
// Sans accès, la caméra et le micro ne partent pas : les autres ne te voient pas et ne t'entendent pas,
// alors que toi tu les vois et les entends. On le dit clairement, une fois, avec un bouton vers les réglages.
let warned = false;
function warnBlocked(what: string) {
  if (warned) return;
  warned = true;
  Alert.alert(
    what === 'Caméra' ? 'Caméra bloquée' : what === 'Micro' ? 'Micro bloqué' : 'Caméra et micro bloqués',
    `Zembo n’a pas accès à ${what === 'Caméra' ? 'ta caméra' : what === 'Micro' ? 'ton micro' : 'ta caméra et ton micro'} : les autres ne te voient pas ou ne t’entendent pas. Autorise-les dans les réglages du téléphone (Zembo → Autorisations), puis reviens dans le live.`,
    [
      { text: 'Plus tard', style: 'cancel' },
      { text: 'Ouvrir les réglages', onPress: () => void Linking.openSettings().catch(() => {}) },
    ],
  );
}
/** Android : demande l'accès à la caméra et au micro avant de les allumer ; renvoie ce qui est autorisé */
async function askAndroid(cam: boolean, mic: boolean) {
  if (Platform.OS !== 'android') return { cam, mic };
  const want = [...(cam ? [PermissionsAndroid.PERMISSIONS.CAMERA] : []), ...(mic ? [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] : [])];
  if (!want.length) return { cam, mic };
  try {
    const res = await PermissionsAndroid.requestMultiple(want);
    const ok = (p: string) => res[p as keyof typeof res] === PermissionsAndroid.RESULTS.GRANTED;
    const camOk = !cam || ok(PermissionsAndroid.PERMISSIONS.CAMERA);
    const micOk = !mic || ok(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (!camOk || !micOk) warnBlocked(!camOk && !micOk ? 'Caméra et micro' : !camOk ? 'Caméra' : 'Micro');
    return { cam: cam && camOk, mic: mic && micOk };
  } catch {
    return { cam, mic };
  }
}
/** L'allumage a échoué : si c'est un refus d'accès, on le dit */
const failed = (what: string) => (e: unknown) => {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/permission|notallowed|denied|not allowed/i.test(msg)) warnBlocked(what);
};

export function useLiveMedia(live: string | null, opts: { publish: boolean; mic: boolean; name?: string; audio?: boolean; camera?: boolean; /** cette personne est muette chez moi (live à deux) */ hush?: string | null; /** mon écran est partagé (hôte) */ screen?: boolean; onScreenFail?: () => void }) {
  // répétition en spectateur : l'animateur fictif n'a pas de vidéo ; moi, j'ai ma caméra dans ma propre salle, où personne ne peut entrer
  const ghost = useGhost();
  const room = ghost ? null : fakeRoom(live) && auth.currentUser ? `live-${auth.currentUser.uid}` : live;
  const [status, setStatus] = useState<MediaStatus>('off');
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  // on était dans la salle, et la connexion est perdue : on essaie de revenir
  const [lost, setLost] = useState(false);
  // pourquoi on ne peut pas entrer, en clair (exclu, live terminé, autre appareil…) ; null si c'est une simple panne
  const [why, setWhy] = useState<string | null>(null);
  const facingRef = useRef(facing);
  useEffect(() => {
    facingRef.current = facing;
  }, [facing]);
  const roomRef = useRef<Room | null>(null);
  const [, refresh] = useReducer((x: number) => x + 1, 0);
  // petits messages entre téléphones du live (ex. place du micro Zembo), par sujet
  const dataSubs = useRef(new Map<string, Set<(data: unknown, from: string) => void>>());
  const signedIn = !!auth.currentUser;

  useEffect(() => {
    // sans compte : seulement regarder (aperçu d'un live dans le fil) ; le serveur donne alors un accès de visiteur invisible
    if (!mediaAvailable || !rn || !lk || !room || (!signedIn && opts.publish)) return;
    const { Room: LKRoom, RoomEvent } = lk;
    const events = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackPublished,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ParticipantPermissionsChanged,
      RoomEvent.ParticipantNameChanged,
    ];
    const onData = (payload: Uint8Array, participant?: Participant, _kind?: unknown, topic?: string) => {
      const subs = topic ? dataSubs.current.get(topic) : undefined;
      if (!subs?.size || !participant) return;
      try {
        const data = JSON.parse(new TextDecoder().decode(payload)) as unknown;
        subs.forEach((cb) => cb(data, participant.identity));
      } catch {
        // message illisible : ignoré
      }
    };
    // aperçu muet (fil d'accueil) : on ne reçoit que les images
    const videoOnly = opts.audio === false;
    const getToken = httpsCallable<{ room: string; name?: string }, TokenReply>(functions, 'livekitToken');
    // entrer, et revenir tout seul après une coupure (voir connection.ts)
    const link = keepConnected<Room, TokenReply>({
      create: () => {
        const r = new LKRoom({ adaptiveStream: true, dynacast: true });
        events.forEach((e) => r.on(e, refresh));
        r.on(RoomEvent.DataReceived, onData);
        if (videoOnly) {
          r.on(RoomEvent.TrackPublished, (pub) => {
            if (pub.kind === lk!.Track.Kind.Video) pub.setSubscribed(true);
          });
        }
        return r;
      },
      prepare: audioOn,
      token: async () => (await getToken({ room, name: opts.name })).data,
      connect: async (r, access) => {
        await r.connect(access.url, access.token, { autoSubscribe: !videoOnly });
        if (!videoOnly) return;
        r.remoteParticipants.forEach((p) =>
          p.trackPublications.forEach((pub) => {
            if (pub.kind === lk!.Track.Kind.Video) pub.setSubscribed(true);
          }),
        );
      },
      onRoom: (r) => {
        roomRef.current = r;
      },
      onState: (l) => {
        setStatus(l.status);
        setLost(l.lost);
        setError(l.error);
        setWhy(l.why);
      },
      report: (e) => reportError('vidéo du live', e),
    });
    const app = AppState.addEventListener('change', (st) => st === 'active' && link.hurry());
    return () => {
      app.remove();
      link.stop();
      if (link.prepared) audioOff();
      setLost(false);
      setStatus('off');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, signedIn, opts.audio]);

  // caméra et micro suivent ta place : sur scène ou non, chrono en cours ou non
  // (quand l'hôte fait monter quelqu'un, le serveur lui donne le droit d'envoyer : on réessaie alors)
  const perms = status === 'on' ? roomRef.current?.localParticipant.permissions : undefined;
  const canPublish = !!perms?.canPublish;
  // l'hôte a coupé mon micro ou ma caméra : le serveur m'a retiré ce droit (1 = caméra, 2 = micro ; liste vide = tout est permis)
  const may = (source: number) => canPublish && (!perms?.canPublishSources?.length || perms.canPublishSources.some((x) => Number(x) === source));
  const canCam = may(1);
  const canMic = may(2);
  const canScreen = may(3);
  const screenFail = useRef(opts.onScreenFail);
  useEffect(() => {
    screenFail.current = opts.onScreenFail;
  });
  useEffect(() => {
    const r = roomRef.current;
    if (status !== 'on' || !r || !canScreen) return;
    const want = !!opts.screen;
    if (r.localParticipant.isScreenShareEnabled === want) return;
    r.localParticipant
      .setScreenShareEnabled(want, { audio: false })
      .then(refresh)
      .catch(() => want && screenFail.current?.());
  }, [status, canScreen, opts.screen]);
  useEffect(() => {
    const r = roomRef.current;
    if (status !== 'on' || !r) return;
    const can = !!r.localParticipant.permissions?.canPublish;
    const wantCam = can && canCam && opts.publish && opts.camera !== false;
    const wantMic = can && canMic && opts.publish && opts.mic;
    let off = false;
    void (async () => {
      // Android : on demande l'accès d'abord (et on prévient s'il est bloqué) ; iPhone : le système le demande
      const ok = await askAndroid(wantCam, wantMic);
      if (off) return;
      // de retour après une coupure : la même caméra (avant ou arrière) qu'avant
      r.localParticipant.setCameraEnabled(ok.cam, ok.cam && facingRef.current === 'environment' ? { facingMode: 'environment' } : undefined).catch(failed('Caméra'));
      r.localParticipant.setMicrophoneEnabled(ok.mic).catch(failed('Micro'));
    })();
    return () => {
      off = true;
    };
  }, [status, canPublish, canCam, canMic, opts.publish, opts.mic, opts.camera]);

  // le son de `hush` n'est plus reçu ; à chaque changement dans la salle, on vérifie (il peut couper et rouvrir son micro)
  const hushed = useRef<string | null>(null);
  const hush = opts.hush ?? null;
  useEffect(() => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on' || (!hush && !hushed.current)) return;
    const sound = (id: string, on: boolean) =>
      r.remoteParticipants.get(id)?.trackPublications.forEach((pub) => {
        if (pub.kind === lk!.Track.Kind.Audio && pub.isDesired !== on) pub.setSubscribed(on);
      });
    if (hushed.current && hushed.current !== hush) sound(hushed.current, true);
    if (hush) sound(hush, false);
    hushed.current = hush;
  });

  /** Le micro de cette personne est-il vraiment ouvert en ce moment ('me' pour toi) */
  const micOn = (id: string): boolean => {
    if (isFake(id)) return true;
    const r = roomRef.current;
    if (!r || status !== 'on') return false;
    if (id === 'me') return r.localParticipant.isMicrophoneEnabled;
    const p = r.remoteParticipants.get(id);
    return !!p && p.isMicrophoneEnabled;
  };

  /** Cette personne est-elle dans la salle vidéo en ce moment (null : vidéo pas encore branchée) */
  const present = (id: string): boolean | null => {
    if (isFake(id)) return true;
    const r = roomRef.current;
    if (!r || status !== 'on') return null;
    return r.remoteParticipants.has(id);
  };

  /** Identifiants des personnes qui parlent en ce moment ('me' pour toi) */
  const speakers = (): Set<string> => {
    const r = roomRef.current;
    const out = new Set<string>();
    if (live && essai.room() === live && essai.talker()) out.add(essai.talker());
    if (!r || status !== 'on') return out;
    for (const p of r.activeSpeakers) out.add(p === r.localParticipant ? 'me' : p.identity);
    return out;
  };

  /** La caméra d'un joueur ('me' pour toi, sinon son identifiant Zembo), ou null */
  const cameraOf = (who: string): TrackRef | null => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on') return null;
    const p: Participant | undefined = who === 'me' ? r.localParticipant : r.remoteParticipants.get(who);
    const pub = p?.getTrackPublication(lk.Track.Source.Camera);
    if (!p || !pub?.track || pub.isMuted) return null;
    return { participant: p, publication: pub, source: lk.Track.Source.Camera } as TrackRef;
  };

  /** L'écran partagé par cette personne ('me' pour toi), ou null */
  const screenOf = (who: string): TrackRef | null => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on') return null;
    const p: Participant | undefined = who === 'me' ? r.localParticipant : r.remoteParticipants.get(who);
    const pub = p?.getTrackPublication(lk.Track.Source.ScreenShare);
    if (!p || !pub?.track || pub.isMuted) return null;
    return { participant: p, publication: pub, source: lk.Track.Source.ScreenShare } as TrackRef;
  };

  /** Toutes les caméras allumées des autres personnes de la salle (pour les spectateurs) */
  const cameras = (): { id: string; name: string; track: TrackRef }[] => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on') return [];
    const out: { id: string; name: string; track: TrackRef }[] = [];
    r.remoteParticipants.forEach((p) => {
      const pub = p.getTrackPublication(lk!.Track.Source.Camera);
      if (pub?.track && !pub.isMuted) {
        out.push({ id: p.identity, name: p.name || '', track: { participant: p, publication: pub, source: lk!.Track.Source.Camera } as TrackRef });
      }
    });
    return out;
  };

  /** Passe de la caméra avant à la caméra arrière (et inversement) ; faux si l'autre caméra n'a pas pu s'ouvrir */
  const flipping = useRef(false);
  const flipCamera = async (): Promise<boolean> => {
    const r = roomRef.current;
    if (!lk || !r || flipping.current) return false;
    const me = r.localParticipant;
    const camera = () => me.getTrackPublication(lk!.Track.Source.Camera)?.track as LocalVideoTrack | undefined;
    const track = camera();
    if (!track) return false;
    const next = facingRef.current === 'user' ? 'environment' : 'user';
    const now = () => (camera()?.mediaStreamTrack?.getSettings?.() as { facingMode?: string } | undefined)?.facingMode;
    flipping.current = true;
    try {
      await track.restartTrack({ facingMode: next }).catch((e) => reportError('bascule de la caméra', e));
      // l'ancienne caméra est restée : on la ferme, et on rouvre l'autre à neuf
      if (now() !== next) {
        const old = camera();
        if (old) await me.unpublishTrack(old, true);
        await me.setCameraEnabled(true, { facingMode: next });
      }
      facingRef.current = next;
      setFacing(next);
      return true;
    } catch (e) {
      reportError('bascule de la caméra', e);
      // on ne laisse pas la personne sans image
      me.setCameraEnabled(true, { facingMode: facingRef.current }).catch(() => {});
      return false;
    } finally {
      flipping.current = false;
      refresh();
    }
  };

  /** Pose un effet natif sur ma caméra (ex. « zemboFace » : suivi du visage), ou les retire tous (null) */
  const setCameraEffect = (name: string | null) => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on') return false;
    const track = r.localParticipant.getTrackPublication(lk.Track.Source.Camera)?.track;
    const native = track?.mediaStreamTrack as unknown as { _setVideoEffects?: (names: string[]) => void } | undefined;
    if (!native?._setVideoEffects) return false;
    try {
      native._setVideoEffects(name ? [name] : []);
      return true;
    } catch {
      return false;
    }
  };
  /** Identifiant de ma caméra en cours (change quand elle redémarre : il faut alors remettre l'effet) */
  const myCameraId = (() => {
    const r = roomRef.current;
    if (!lk || !r || status !== 'on') return null;
    return r.localParticipant.getTrackPublication(lk.Track.Source.Camera)?.track?.mediaStreamTrack?.id ?? null;
  })();
  /** Envoie un petit message à tout le live (rapide, sans garantie : pour des infos qui se renouvellent) */
  /** `onlyTo` : seulement aux participants dont l'identifiant commence ainsi (ex. « agent ») ; false s'il n'y en a pas */
  const sendData = (topic: string, data: unknown, reliable = false, onlyTo?: string) => {
    const r = roomRef.current;
    if (!r || status !== 'on') return false;
    const to = onlyTo ? [...r.remoteParticipants.values()].map((p) => p.identity).filter((id) => id.startsWith(onlyTo)) : undefined;
    if (to && !to.length) return false;
    r.localParticipant
      .publishData(new TextEncoder().encode(JSON.stringify(data)), { reliable, topic, ...(to ? { destinationIdentities: to } : {}) })
      .catch(() => {});
    return true;
  };
  /** Écoute les messages d'un sujet ; renvoie de quoi arrêter */
  const subscribeData = (topic: string, cb: (data: unknown, from: string) => void) => {
    const map = dataSubs.current;
    if (!map.has(topic)) map.set(topic, new Set());
    map.get(topic)!.add(cb);
    return () => {
      map.get(topic)?.delete(cb);
    };
  };

  return { status, error, why, lost, cameraOf, screenOf, cameras, speakers, micOn, present, flipCamera, facing, setCameraEffect, myCameraId, sendData, subscribeData };
}

export type LiveMedia = ReturnType<typeof useLiveMedia>;

/** Image d'une caméra du live (rien si elle n'est pas disponible) */
/** iPhone : quand on sort de l'app, cette image devient un mini lecteur, et revient à sa place au retour */
const FLOAT = { enabled: true, startAutomatically: true, stopAutomatically: true, preferredSize: { width: 180, height: 320 } };
export function CameraFeed({ trackRef, mirror, style, fit = 'cover', float }: { trackRef: TrackRef | null; mirror?: boolean; style?: ViewStyle; /** contain : l'image entière (écran partagé) */ fit?: 'cover' | 'contain'; /** mini lecteur hors de l'app */ float?: boolean }) {
  if (!rn || !trackRef) return null;
  const Video = rn.VideoTrack;
  return <Video trackRef={trackRef} style={style} objectFit={fit} mirror={mirror} iosPIP={float ? FLOAT : undefined} />;
}

/** Aperçu de ta caméra avant de monter sur scène, sans la diffuser */
export function CameraPreview({ active, style }: { active: boolean; style?: ViewStyle }) {
  const [track, setTrack] = useState<LocalVideoTrack | null>(null);
  useEffect(() => {
    if (!active || !lk) return;
    let alive = true;
    let t: LocalVideoTrack | null = null;
    lk
      .createLocalVideoTrack({ facingMode: 'user' })
      .then((v) => {
        if (!alive) return v.stop();
        t = v;
        setTrack(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
      t?.stop();
      setTrack(null);
    };
  }, [active]);
  const url = (track?.mediaStream as unknown as { toURL?: () => string } | undefined)?.toURL?.();
  if (!rtc || !url) return null;
  const View = rtc.RTCView;
  return <View streamURL={url} style={style} objectFit="cover" mirror />;
}
