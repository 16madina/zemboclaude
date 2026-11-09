// Jeton LiveKit pour que le plateau 3D rejoigne un live comme « animateur » (prototype).
// Les clés LiveKit sont lues dans l'environnement : tu les tapes toi-même dans le terminal, elles ne sont jamais écrites ici.
//   LIVEKIT_API_KEY=… LIVEKIT_API_SECRET=… node scripts/token.mjs champions-<uid de l'hôte>
// En production, c'est une fonction serveur Zembo qui créera ce jeton au lancement du live.
import { AccessToken } from 'livekit-server-sdk';

const room = process.argv[2];
const { LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
if (!room || !room.startsWith('champions-')) {
  console.error('Donne la salle du live : champions-<uid de l’hôte>');
  process.exit(1);
}
if (!key || !secret) {
  console.error('Il manque LIVEKIT_API_KEY / LIVEKIT_API_SECRET dans le terminal.');
  process.exit(1);
}
const at = new AccessToken(key, secret, { identity: 'animateur', name: 'Animateur IA', ttl: '4h' });
// droits limités : publier son image et sa voix, recevoir les ordres ; pas d'administration
at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
console.log(await at.toJwt());
