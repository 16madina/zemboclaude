import { defineConfig, type Plugin } from 'vite';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Voix PROVISOIRE pour le prototype (sur ce Mac seulement) : la synthèse vocale de macOS (`say`).
// En production, la voix viendra d'Azure Speech (avec les données des lèvres) ou d'ElevenLabs / Cartesia.
const MAC_VOICES: Record<string, string> = {
  deena: 'Flo (Français (France))',
  yves: 'Eddy (Français (France))',
};

function macVoice(): Plugin {
  return {
    name: 'zembo-mac-voice',
    configureServer(server) {
      server.middlewares.use('/tts', async (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams;
        const text = (q.get('text') ?? '').slice(0, 400);
        const voice = MAC_VOICES[q.get('host') ?? 'deena'] ?? MAC_VOICES.deena;
        if (!text.trim()) {
          res.statusCode = 400;
          return res.end();
        }
        const dir = await mkdtemp(join(tmpdir(), 'zembo-tts-'));
        const file = join(dir, 'voix.wav');
        // pas de shell : le texte est passé tel quel, en argument
        execFile('say', ['-v', voice, '-r', '190', '-o', file, '--file-format=WAVE', '--data-format=LEI16@22050', text], async (err) => {
          try {
            if (err) {
              res.statusCode = 500;
              return res.end(String(err.message));
            }
            const wav = await readFile(file);
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Cache-Control', 'no-store');
            res.end(wav);
          } finally {
            void rm(dir, { recursive: true, force: true });
          }
        });
      });
    },
  };
}

export default defineConfig({ plugins: [macVoice()] });
