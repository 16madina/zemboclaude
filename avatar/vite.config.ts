import { defineConfig, loadEnv, type Plugin } from 'vite';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';

// La voix de l'animateur, servie au plateau sur /tts :
// - AZURE SPEECH (si la clé est enregistrée dans .env.local) : voix française naturelle + « visèmes »
//   (la forme de bouche à chaque instant), pour des lèvres exactes. La clé reste ici, côté serveur.
// - sinon, voix de secours de macOS (`say`), sur ce Mac seulement, sans visèmes.

const AZURE_VOICES: Record<string, string> = {
  deena: 'fr-FR-DeniseNeural',
  yves: 'fr-FR-HenriNeural',
};
const MAC_VOICES: Record<string, string> = {
  deena: 'Flo (Français (France))',
  yves: 'Eddy (Français (France))',
};

const escapeXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** voix Azure + visèmes (temps en millisecondes depuis le début du son, numéro de forme 0 à 21) */
function azureSpeak(key: string, region: string, voice: string, text: string) {
  return new Promise<{ wav: Buffer; visemes: { t: number; id: number }[] }>((resolve, reject) => {
    const config = sdk.SpeechConfig.fromSubscription(key, region);
    config.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Riff24Khz16BitMonoPcm;
    // pas de haut-parleur côté serveur : on récupère le son
    const synth = new sdk.SpeechSynthesizer(config, null as unknown as sdk.AudioConfig);
    const visemes: { t: number; id: number }[] = [];
    synth.visemeReceived = (_s, e) => visemes.push({ t: Math.round(e.audioOffset / 10000), id: e.visemeId });
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="fr-FR"><voice name="${voice}"><prosody rate="+4%">${escapeXml(text)}</prosody></voice></speak>`;
    synth.speakSsmlAsync(
      ssml,
      (r) => {
        synth.close();
        if (r.reason === sdk.ResultReason.SynthesizingAudioCompleted) resolve({ wav: Buffer.from(r.audioData), visemes });
        else reject(new Error(r.errorDetails || 'Azure : synthèse refusée'));
      },
      (err) => {
        synth.close();
        reject(new Error(String(err)));
      },
    );
  });
}

function voicePlugin(env: Record<string, string>): Plugin {
  const key = env.AZURE_SPEECH_KEY;
  const region = env.AZURE_SPEECH_REGION;
  return {
    name: 'zembo-voice',
    configureServer(server) {
      server.config.logger.info(key && region ? `[voix] Azure Speech (${region})` : '[voix] voix de secours du Mac (pas de clé Azure dans .env.local)');
      server.middlewares.use('/tts', async (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams;
        const text = (q.get('text') ?? '').slice(0, 600);
        const host = q.get('host') === 'yves' ? 'yves' : 'deena';
        if (!text.trim()) {
          res.statusCode = 400;
          return res.end();
        }
        if (key && region) {
          try {
            const { wav, visemes } = await azureSpeak(key, region, AZURE_VOICES[host], text);
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            return res.end(JSON.stringify({ audio: wav.toString('base64'), visemes, voice: AZURE_VOICES[host] }));
          } catch (e) {
            server.config.logger.warn(`[voix] Azure indisponible, voix du Mac : ${String(e)}`);
          }
        }
        const dir = await mkdtemp(join(tmpdir(), 'zembo-tts-'));
        const file = join(dir, 'voix.wav');
        // pas de shell : le texte est passé tel quel, en argument
        execFile('say', ['-v', MAC_VOICES[host], '-r', '190', '-o', file, '--file-format=WAVE', '--data-format=LEI16@22050', text], async (err) => {
          try {
            if (err) {
              res.statusCode = 500;
              return res.end(String(err.message));
            }
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Cache-Control', 'no-store');
            res.end(await readFile(file));
          } finally {
            void rm(dir, { recursive: true, force: true });
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // .env.local (hors Git) : AZURE_SPEECH_KEY, AZURE_SPEECH_REGION — écrit par scripts/set-azure-key.sh
  const env = loadEnv(mode, process.cwd(), 'AZURE_');
  return { plugins: [voicePlugin(env)] };
});
