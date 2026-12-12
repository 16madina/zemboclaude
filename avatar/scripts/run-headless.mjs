// Fait tourner le plateau 3D sans écran (comme sur le serveur avec carte graphique) et le fait entrer dans un live.
//   node scripts/run-headless.mjs <adresse du plateau> <url LiveKit wss://…> <jeton>
// Exemple sur ce Mac (le plateau tourne avec `npm run dev`) :
//   node scripts/run-headless.mjs http://localhost:5174 wss://….livekit.cloud "$(node scripts/token.mjs champions-<uid>)"
// Sur le serveur : Chrome/Chromium avec accès à la carte graphique (--use-gl=angle / --enable-gpu).
import puppeteer from 'puppeteer-core';

const [page_, lk, token, host = 'deena'] = process.argv.slice(2);
if (!page_ || !lk || !token) {
  console.error('Usage : node scripts/run-headless.mjs <adresse du plateau> <url LiveKit> <jeton> [deena|yves]');
  process.exit(1);
}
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
const url = `${page_}/?host=${host}&lk=${encodeURIComponent(lk)}&token=${encodeURIComponent(token)}`;
await page.goto(url, { waitUntil: 'networkidle0' });
console.log('Plateau lancé. Ctrl+C pour arrêter.');
process.on('SIGINT', async () => {
  await browser.close();
  process.exit(0);
});
