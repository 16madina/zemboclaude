// Fait entrer le plateau 3D dans le live « Défi des Champions » en cours (essai sur ce Mac).
// Attend qu'une salle champions-<uid> existe sur LiveKit (le live lancé depuis l'app), crée un jeton « animateur »
// et lance le plateau sans écran (Chrome) dans cette salle. Le plateau doit tourner : `npm run dev`.
//   LIVEKIT_URL=wss://… LIVEKIT_API_KEY=… LIVEKIT_API_SECRET=… node scripts/join-live.mjs [deena|yves]
// (scripts/join-live.sh demande les clés dans le terminal, sans les enregistrer.)
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import puppeteer from 'puppeteer-core';

const host = process.argv[2] === 'yves' ? 'yves' : 'deena';
const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
const stage = process.env.STAGE_URL || 'http://localhost:5174';
if (!url || !key || !secret) {
  console.error('Il manque LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET.');
  process.exit(1);
}
const rooms = new RoomServiceClient(url.replace(/^wss:/, 'https:'), key, secret);

// le plateau tourne-t-il ?
try {
  await fetch(stage, { method: 'HEAD' });
} catch {
  console.error(`Le plateau ne répond pas sur ${stage} : lance d'abord « npm run dev » dans avatar/.`);
  process.exit(1);
}

console.log('En attente du live… Lance « Le Défi des Champions » depuis l’app Zembo.');
let room = null;
for (;;) {
  let list;
  try {
    list = await rooms.listRooms();
  } catch (e) {
    console.error('LiveKit refuse la connexion (clés ?) :', e.message ?? String(e));
    process.exit(1);
  }
  // le plus récent des lives du Défi des Champions où quelqu'un est présent
  const live = list
    .filter((r) => r.name.startsWith('champions-') && r.numParticipants > 0)
    .sort((a, b) => Number(b.creationTime) - Number(a.creationTime));
  if (live.length) {
    room = live[0].name;
    break;
  }
  await new Promise((r) => setTimeout(r, 3000));
}
console.log(`Live trouvé : ${room}. ${host === 'deena' ? 'Deena' : 'Yves'} entre sur le plateau…`);

const at = new AccessToken(key, secret, { identity: 'animateur', name: 'Animateur IA', ttl: '4h' });
// droits limités : publier son image et sa voix, recevoir les ordres du jeu ; pas d'administration
at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
const token = await at.toJwt();

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  // Chrome met une vingtaine de secondes à démarrer sans écran sur ce Mac
  timeout: 90_000,
  protocolTimeout: 120_000,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=720,1280'],
});
const page = await browser.newPage();
await page.setViewport({ width: 720, height: 1280 });
page.on('console', (m) => console.log('[plateau]', m.text()));
await page.goto(`${stage}/?host=${host}&lk=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`, { waitUntil: 'load', timeout: 90_000 });
console.log('Le plateau est dans le live. Ctrl+C pour l’arrêter.');
process.on('SIGINT', async () => {
  await browser.close();
  process.exit(0);
});
