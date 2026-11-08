// Sous-titres en direct de Mic d'Or Thérapie.
//
// Quand un passage commence, le serveur Zembo (fonction slamSubtitles) appelle cet agent dans la salle du live.
// L'agent entre sans se montrer, écoute SEULEMENT la voix de la personne au mic (la mélodie n'est pas dans
// ce son : chaque téléphone la joue lui-même), l'envoie à AssemblyAI ou Deepgram (français) et renvoie le texte à tout le live
// par le canal de données (sujet « zembo-subs ») : d'abord des mots provisoires, puis la phrase confirmée.
// Il s'arrête quand la personne n'est plus au mic, ou au plus tard à la fin prévue du passage.

import { AutoSubscribe, ServerOptions, WorkerPermissions, cli, defineAgent, stt, type JobContext } from '@livekit/agents';
import * as assemblyai from '@livekit/agents-plugin-assemblyai';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import { AudioStream, RoomEvent, TrackKind, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from '@livekit/rtc-node';
import { fileURLToPath } from 'node:url';

const TOPIC = 'zembo-subs';
const enc = new TextEncoder();

type Meta = { performer?: string; language?: string; maxSeconds?: number };

export default defineAgent({
  entry: async (ctx: JobContext) => {
    let meta: Meta = {};
    try {
      meta = JSON.parse(ctx.job.metadata || '{}') as Meta;
    } catch {
      // métadonnées illisibles : rien à faire
    }
    const performer = meta.performer;
    if (!performer) return ctx.shutdown('pas de personne au mic');
    const language = meta.language || 'fr';

    await ctx.connect(undefined, AutoSubscribe.SUBSCRIBE_NONE);
    const room = ctx.room;

    // garde-fou : jamais plus longtemps que le passage prévu (+ marge)
    const limit = setTimeout(() => ctx.shutdown('fin du temps de passage'), Math.min(600, meta.maxSeconds || 240) * 1000);
    ctx.addShutdownCallback(async () => clearTimeout(limit));

    const send = (msg: { i: number; t: string; f: boolean }) =>
      room.localParticipant
        ?.publishData(enc.encode(JSON.stringify({ u: performer, ...msg, at: Date.now() })), { reliable: true, topic: TOPIC })
        .catch(() => {});

    let running = false;
    const transcribe = async (track: RemoteTrack) => {
      if (running) return;
      running = true;
      console.info('sous-titres : écoute de la personne au mic', { room: room.name });
      // service de reconnaissance : AssemblyAI si sa clé est fournie, sinon Deepgram
      const recognizer = process.env.ASSEMBLYAI_API_KEY
        ? new assemblyai.STT({
            // modèle multilingue en direct (français, anglais, espagnol, portugais…)
            speechModel: 'universal-streaming-multilingual',
            // isole la voix principale et atténue le fond sonore (la mélodie qui sort du haut-parleur)
            voiceFocus: 'near-field',
            formatTurns: true,
            // une pause d'environ 0,6 s termine une phrase (le slam a des respirations)
            minTurnSilence: 600,
          })
        : new deepgram.STT({
            model: 'nova-3',
            language,
            interimResults: true,
            punctuate: true,
            smartFormat: true,
            endpointing: 400,
            fillerWords: false,
            keyterm: ['Zembo', 'slam', "Mic d'Or"],
          });
      console.info('sous-titres : service', { service: process.env.ASSEMBLYAI_API_KEY ? 'assemblyai' : 'deepgram' });
      // les erreurs de Deepgram (clé refusée, réglage non pris en charge…) arrivent ici
      recognizer.on('error', (e: { error?: unknown; recoverable?: boolean }) =>
        console.warn('sous-titres : le service de reconnaissance a refusé', { error: String(e?.error ?? e), recoverable: e?.recoverable }),
      );
      const stream = recognizer.stream();
      const audio = new AudioStream(track, 16000, 1);
      // voix → Deepgram
      void (async () => {
        let frames = 0;
        try {
          for await (const frame of audio) {
            stream.pushFrame(frame);
            frames += 1;
            if (frames === 1 || frames % 500 === 0) console.info('sous-titres : son reçu', { frames, rate: frame.sampleRate });
          }
        } catch (e) {
          console.warn('sous-titres : son coupé', String(e));
        } finally {
          console.info('sous-titres : fin du son', { frames });
          stream.endInput();
        }
      })();
      // texte → tout le live
      let seg = 0;
      try {
        for await (const ev of stream) {
          if (ev.type === stt.SpeechEventType.START_OF_SPEECH || ev.type === stt.SpeechEventType.END_OF_SPEECH) console.info('sous-titres : événement', { type: ev.type });
          if (ev.type !== stt.SpeechEventType.INTERIM_TRANSCRIPT && ev.type !== stt.SpeechEventType.FINAL_TRANSCRIPT) continue;
          const text = ev.alternatives?.[0]?.text?.trim();
          if (!text) continue;
          const final = ev.type === stt.SpeechEventType.FINAL_TRANSCRIPT;
          void send({ i: seg, t: text.slice(0, 300), f: final });
          if (final) {
            seg += 1;
            // dans les journaux : seulement le nombre de mots (pas ce que la personne a dit)
            console.info('sous-titres : phrase reconnue', { room: room.name, words: text.split(/\s+/).length });
          }
        }
      } catch (e) {
        console.warn('sous-titres : erreur de reconnaissance', String(e));
      }
      console.info('sous-titres : fin de la reconnaissance', { phrases: seg });
      running = false;
    };

    const wanted = (p: RemoteParticipant, pub: RemoteTrackPublication) => p.identity === performer && pub.kind === TrackKind.KIND_AUDIO;

    // n'écouter que le micro de la personne au mic
    room.on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (wanted(p, pub)) pub.setSubscribed(true);
    });
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (wanted(p, pub)) void transcribe(track);
    });
    // la personne quitte le mic ou le live : on s'arrête
    room.on(RoomEvent.TrackUnpublished, (pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (wanted(p, pub)) ctx.shutdown('micro coupé');
    });
    room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
      if (p.identity === performer) ctx.shutdown('personne partie');
    });

    // déjà là quand l'agent arrive
    const p = room.remoteParticipants.get(performer);
    for (const pub of p?.trackPublications.values() ?? []) if (p && wanted(p, pub)) pub.setSubscribed(true);
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    // appelé seulement à la demande (fonction slamSubtitles du serveur Zembo)
    agentName: 'zembo-subtitles',
    // invisible dans le live : il écoute et envoie du texte, rien d'autre
    permissions: new WorkerPermissions(false, true, true, false, [], true),
  }),
);
