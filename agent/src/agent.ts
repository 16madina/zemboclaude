// Sous-titres en direct de Mic d'Or Thérapie.
//
// Quand un passage commence, le serveur Zembo (fonction slamSubtitles) appelle cet agent dans la salle du live.
// L'agent entre sans se montrer, écoute SEULEMENT la voix de la personne au mic (la mélodie n'est pas dans
// ce son : chaque téléphone la joue lui-même), l'envoie à AssemblyAI ou Deepgram (français) et renvoie le texte à tout le live
// par le canal de données (sujet « zembo-subs ») : d'abord des mots provisoires, puis la phrase confirmée.
// Il s'arrête quand la personne n'est plus au mic, ou au plus tard à la fin prévue du passage.
//
// Mode « réponse » (Le Défi des Champions) : l'agent reste dans le live pendant la partie et garde en mémoire
// la dernière seconde et demie de la voix de chaque joueur. Quand l'hôte (son téléphone fait tourner le jeu) lui dit
// qui a la parole (sujet « zembo-floor »), il transcrit SEULEMENT ce joueur, en commençant par cette seconde et demie
// (rien n'est perdu au début de la réponse), et renvoie le texte sur le sujet « zembo-answer ». Le jeu le compare
// à la bonne réponse. Rien n'est enregistré : la mémoire est écrasée en continu.

import { AutoSubscribe, ServerOptions, WorkerPermissions, cli, defineAgent, stt, type JobContext } from '@livekit/agents';
import * as assemblyai from '@livekit/agents-plugin-assemblyai';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import { AudioStream, RoomEvent, TrackKind, type AudioFrame, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from '@livekit/rtc-node';
import { fileURLToPath } from 'node:url';
import { Segmenter, isFiller } from './vad.js';

const TOPIC = 'zembo-subs';
const enc = new TextEncoder();

type Meta = {
  performer?: string;
  language?: string;
  maxSeconds?: number;
  mode?: 'answer';
  host?: string;
  /** Le Défi des Champions : où envoyer chaque réponse pour la faire reconnaître (serveur Zembo), avec le jeton du live */
  hear?: { url: string; token: string };
};

/** Service de reconnaissance : AssemblyAI si sa clé est fournie, sinon Deepgram ; `short` : réponses courtes (jeu) */
function recognizer(language: string, short = false) {
  return process.env.ASSEMBLYAI_API_KEY
    ? new assemblyai.STT({
        // modèle multilingue en direct (français, anglais, espagnol, portugais…)
        speechModel: 'universal-streaming-multilingual',
        // isole la voix principale et atténue le fond sonore (la mélodie qui sort du haut-parleur)
        voiceFocus: 'near-field',
        formatTurns: true,
        // une pause termine une phrase (le slam a des respirations ; une réponse de jeu est courte)
        minTurnSilence: short ? 350 : 600,
      })
    : new deepgram.STT({
        model: 'nova-3',
        language,
        interimResults: true,
        punctuate: !short,
        smartFormat: true,
        endpointing: short ? 250 : 400,
        fillerWords: false,
        keyterm: short ? [] : ['Zembo', 'slam', "Mic d'Or"],
      });
}

const FLOOR = 'zembo-floor';
const ANSWER = 'zembo-answer';
const dec = new TextDecoder();

/** Le Défi des Champions : transcrire la réponse du joueur qui a la parole */
async function answerMode(ctx: JobContext, meta: Meta) {
  const host = meta.host;
  if (!host) return ctx.shutdown('pas d’hôte');
  const language = meta.language || 'fr';
  await ctx.connect(undefined, AutoSubscribe.SUBSCRIBE_NONE);
  const room = ctx.room;
  const limit = setTimeout(() => ctx.shutdown('fin de la partie'), Math.min(4 * 3600, meta.maxSeconds || 3 * 3600) * 1000);
  ctx.addShutdownCallback(async () => clearTimeout(limit));
  console.info('jeu : écoute des réponses', { room: room.name, service: meta.hear?.url ? 'zembo-azure' : 'continu' });

  // la dernière seconde et demie de chaque voix (écrasée en continu)
  const KEEP_MS = 1500;
  const recent = new Map<string, { frames: AudioFrame[]; ms: number }>();
  /** la réponse en cours de transcription */
  let session: {
    u: string;
    k: string;
    stream: ReturnType<ReturnType<typeof recognizer>['stream']>;
    until: ReturnType<typeof setTimeout>;
    /** pour les journaux : son reçu pendant la réponse et son niveau (jamais le contenu) */
    frames: number;
    peak: number;
  } | null = null;
  /** micros des joueurs effectivement écoutés */
  const heardFrom = new Set<string>();

  // ── reconnaissance par le serveur Zembo (Azure) : chaque prise de parole du joueur est envoyée entière ──
  const hear = meta.hear?.url && meta.hear.token ? meta.hear : null;
  let turn: { u: string; k: string; seg: Segmenter; until: ReturnType<typeof setTimeout>; hints: string[] } | null = null;
  const say = (u: string, k: string, t: string, f: boolean, alt?: string[]) =>
    room.localParticipant
      ?.publishData(enc.encode(JSON.stringify({ u, k, t: t.slice(0, 200), f, ...(alt?.length ? { alt: alt.slice(0, 4).map((a) => a.slice(0, 200)) } : {}), at: Date.now() })), {
        reliable: true,
        topic: ANSWER,
      })
      .catch(() => {});
  const recognize = async (u: string, k: string, pcm: Int16Array, ms: number, peak: number, hints: string[]) => {
    const t0 = Date.now();
    try {
      const res = await fetch(hear!.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-room': room.name ?? '',
          'x-token': hear!.token,
          // les réponses possibles de la question : la reconnaissance les préfère quand le son y ressemble
          ...(hints.length ? { 'x-hints': Buffer.from(JSON.stringify(hints), 'utf8').toString('base64') } : {}),
        },
        body: new Blob([new Uint8Array(pcm.buffer as ArrayBuffer, pcm.byteOffset, pcm.byteLength)]),
      });
      if (!res.ok) return console.warn('jeu : reconnaissance refusée', { status: res.status });
      const j = (await res.json()) as { text?: string; alt?: string[]; status?: string };
      const text = (j.text ?? '').trim();
      // dans les journaux : la durée et le nombre de mots, jamais ce que le joueur a dit
      console.info('jeu : réponse reconnue', { ms: Math.round(ms), niveau: Math.round(peak * 100) / 100, mots: text ? text.split(/\s+/).length : 0, statut: j.status, delai: Date.now() - t0 });
      if (!text || isFiller(text)) return;
      await say(u, k, text, true, j.alt);
    } catch (e) {
      console.warn('jeu : reconnaissance en panne', String(e));
    }
  };
  const endTurn = () => {
    const t = turn;
    turn = null;
    if (t) clearTimeout(t.until);
  };
  const startTurn = (u: string, k: string, hints: string[]) => {
    if (turn?.u === u && turn.k === k) {
      // rappel de l'hôte : les indices arrivent parfois après (l'agent venait d'entrer)
      if (hints.length) turn.hints = hints;
      return;
    }
    endTurn();
    // on reprend la dernière demi-seconde : la première syllabe n'est pas perdue
    const pre = (recent.get(u)?.frames ?? []).slice(-50).map((f) => f.data as Int16Array);
    const until = setTimeout(() => {
      if (turn?.u === u && turn.k === k) endTurn();
    }, 20000);
    turn = { u, k, seg: new Segmenter({ pre }), until, hints };
    console.info('jeu : le joueur a la parole', { micEcoute: heardFrom.has(u) });
  };

  const stop = () => {
    const s = session;
    session = null;
    if (!s) return;
    clearTimeout(s.until);
    try {
      s.stream.endInput();
    } catch {
      // déjà fermé
    }
  };

  const start = (u: string, k: string) => {
    if (session?.u === u && session.k === k) return;
    stop();
    const engine = recognizer(language, true);
    engine.on('error', (e: { error?: unknown; recoverable?: boolean }) =>
      console.warn('jeu : le service de reconnaissance a refusé', { error: String(e?.error ?? e), recoverable: e?.recoverable }),
    );
    const stream = engine.stream();
    // au plus 15 s par réponse
    const until = setTimeout(() => {
      if (session?.stream === stream) stop();
    }, 15000);
    session = { u, k, stream, until, frames: 0, peak: 0 };
    const cur = session;
    console.info('jeu : le joueur a la parole', { micEcoute: heardFrom.has(u), memoire: recent.get(u)?.frames.length ?? 0 });
    // le début de la réponse, gardé en mémoire
    for (const f of recent.get(u)?.frames ?? []) stream.pushFrame(f);
    void (async () => {
      let n = 0;
      let interim = 0;
      try {
        for await (const ev of stream) {
          if (ev.type !== stt.SpeechEventType.INTERIM_TRANSCRIPT && ev.type !== stt.SpeechEventType.FINAL_TRANSCRIPT) continue;
          const text = ev.alternatives?.[0]?.text?.trim();
          if (!text) continue;
          const f = ev.type === stt.SpeechEventType.FINAL_TRANSCRIPT;
          if (!f) interim += 1;
          await room.localParticipant
            ?.publishData(enc.encode(JSON.stringify({ u, k, t: text.slice(0, 200), f, at: Date.now() })), { reliable: true, topic: ANSWER })
            .catch(() => {});
          if (f) n += 1;
        }
      } catch (e) {
        console.warn('jeu : erreur de reconnaissance', String(e));
      }
      // dans les journaux : seulement le nombre de phrases (pas ce que le joueur a dit)
      console.info('jeu : réponse transcrite', { phrases: n, provisoires: interim, son: cur.frames, niveau: Math.round(cur.peak * 1000) / 1000 });
    })();
  };

  const listen = (p: RemoteParticipant, track: RemoteTrack) => {
    const id = p.identity;
    const audio = new AudioStream(track, 16000, 1);
    heardFrom.add(id);
    console.info('jeu : micro d’un joueur écouté');
    void (async () => {
      try {
        for await (const frame of audio) {
          let r = recent.get(id);
          if (!r) recent.set(id, (r = { frames: [], ms: 0 }));
          r.frames.push(frame);
          r.ms += (frame.samplesPerChannel / frame.sampleRate) * 1000;
          while (r.frames.length > 1 && r.ms - (r.frames[0].samplesPerChannel / r.frames[0].sampleRate) * 1000 >= KEEP_MS) {
            const old = r.frames.shift()!;
            r.ms -= (old.samplesPerChannel / old.sampleRate) * 1000;
          }
          if (turn?.u === id) {
            const r = turn.seg.push(frame.data as Int16Array);
            // la voix commence : tout le live voit qu'il parle
            if (r === 'start') void say(turn.u, turn.k, '…', false);
            else if (r) void recognize(turn.u, turn.k, r.pcm, r.ms, r.peak, turn.hints);
          }
          if (session?.u === id) {
            session.stream.pushFrame(frame);
            session.frames += 1;
            // niveau du son (0 = silence, 1 = maximum) : pour savoir si le micro envoie vraiment la voix
            const d = frame.data;
            let pk = 0;
            for (let i = 0; i < d.length; i += 8) pk = Math.max(pk, Math.abs(d[i]) / 32768);
            if (pk > session.peak) session.peak = pk;
          }
        }
      } catch (e) {
        console.warn('jeu : son coupé', String(e));
      }
      recent.delete(id);
      heardFrom.delete(id);
    })();
  };

  // les micros des joueurs (pas le plateau 3D « animateur », pas les autres agents)
  const wanted = (p: RemoteParticipant, pub: RemoteTrackPublication) =>
    pub.kind === TrackKind.KIND_AUDIO && p.identity !== 'animateur' && !p.identity.startsWith('agent');
  room.on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (wanted(p, pub)) pub.setSubscribed(true);
  });
  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (wanted(p, pub)) listen(p, track);
  });
  for (const p of room.remoteParticipants.values()) for (const pub of p.trackPublications.values()) if (wanted(p, pub)) pub.setSubscribed(true);

  // l'hôte dit qui a la parole (ou que plus personne ne l'a)
  room.on(RoomEvent.DataReceived, (payload: Uint8Array, p?: RemoteParticipant, _kind?: unknown, topic?: string) => {
    if (topic !== FLOOR || p?.identity !== host) return;
    try {
      const m = JSON.parse(dec.decode(payload)) as { u?: string | null; k?: string; h?: unknown };
      const hints = Array.isArray(m.h) ? m.h.filter((t): t is string => typeof t === 'string').slice(0, 12) : [];
      // avec le serveur Zembo (Azure) quand il est branché ; sinon l'ancien service en continu
      if (hear) {
        if (m.u && m.k) startTurn(m.u, m.k, hints);
        else endTurn();
      } else if (m.u && m.k) start(m.u, m.k);
      else stop();
    } catch {
      // message illisible
    }
  });
  room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
    if (p.identity === host) ctx.shutdown('l’hôte est parti');
  });
}

export default defineAgent({
  entry: async (ctx: JobContext) => {
    let meta: Meta = {};
    try {
      meta = JSON.parse(ctx.job.metadata || '{}') as Meta;
    } catch {
      // métadonnées illisibles : rien à faire
    }
    if (meta.mode === 'answer') return answerMode(ctx, meta);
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
      const stt0 = recognizer(language);
      console.info('sous-titres : service', { service: process.env.ASSEMBLYAI_API_KEY ? 'assemblyai' : 'deepgram' });
      // les erreurs de Deepgram (clé refusée, réglage non pris en charge…) arrivent ici
      stt0.on('error', (e: { error?: unknown; recoverable?: boolean }) =>
        console.warn('sous-titres : le service de reconnaissance a refusé', { error: String(e?.error ?? e), recoverable: e?.recoverable }),
      );
      const stream = stt0.stream();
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
