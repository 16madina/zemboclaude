import { Room, RoomEvent, Track, type RemoteParticipant } from 'livekit-client';
import { HOST_TOPIC, parseCommand, type HostCommand } from './protocol';

// Le plateau rejoint la salle LiveKit du live comme un participant « animateur » :
// - il publie l'image du plateau (le canvas 3D) et la voix, ensemble (lèvres et son restent synchronisés) ;
// - il reçoit les ordres du jeu sur le sujet « zembo-host », seulement de l'hôte du live (salle = champions-{uid de l'hôte}).
// Il n'a aucun droit d'administration sur le live (jeton limité : publier son image et sa voix, recevoir des messages).

export const AVATAR_IDENTITY = 'animateur';

export async function joinLive(opts: { url: string; token: string; canvas: HTMLCanvasElement; voice: MediaStream; onCommand: (c: HostCommand) => void }) {
  const room = new Room({ adaptiveStream: false, dynacast: false });
  await room.connect(opts.url, opts.token, { autoSubscribe: false });
  const hostUid = room.name.split('-')[1] ?? '';

  const video = opts.canvas.captureStream(30).getVideoTracks()[0];
  await room.localParticipant.publishTrack(video, {
    name: 'plateau',
    source: Track.Source.Camera,
    simulcast: false,
    videoEncoding: { maxBitrate: 2_200_000, maxFramerate: 30 },
  });
  const audio = opts.voice.getAudioTracks()[0];
  if (audio) await room.localParticipant.publishTrack(audio, { name: 'voix', source: Track.Source.Microphone, dtx: false, red: true });

  room.on(RoomEvent.DataReceived, (payload: Uint8Array, from?: RemoteParticipant, _kind?: unknown, topic?: string) => {
    if (topic !== HOST_TOPIC || !from || from.identity !== hostUid) return;
    try {
      const cmd = parseCommand(JSON.parse(new TextDecoder().decode(payload)));
      if (cmd) opts.onCommand(cmd);
    } catch {
      // message illisible : ignoré
    }
  });
  return room;
}
