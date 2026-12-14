// Le public fictif de la répétition. Leurs identifiants commencent par « essai- » : partout où une action toucherait
// un vrai compte (suivre, bloquer, signaler, inviter…), l'app les reconnaît et n'envoie rien.

export type Fake = { uid: string; pseudo: string };
// prénom → visage (numéro de photo sur pravatar.cc, assorti au prénom)
const FACES: Record<string, number> = { Awa: 49, Marco: 11, Sophie: 44, Junior: 52, Kader: 59, Fatou: 41, Inès: 20, Moussa: 60, Chloé: 26, Samir: 68, Nadia: 38, Théo: 14, Yasmine: 31, Jordan: 15 };
const idOf = (n: string) => `essai-${n.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()}`;
export const CROWD: Fake[] = Object.keys(FACES).map((pseudo) => ({ uid: idOf(pseudo), pseudo }));
/** Qui anime le live quand je répète en spectateur */
export const HOST: Fake = { uid: 'essai-aissatou', pseudo: 'Aïssatou' };
/** Celui qui embête : pour essayer la sourdine et l'exclusion */
export const TROLL = CROWD[CROWD.length - 1].uid;
export const isFake = (uid: string | null | undefined) => !!uid && uid.startsWith('essai-');
export const fakeOf = (uid: string) => (uid === HOST.uid ? HOST : CROWD.find((p) => p.uid === uid));
/** L'hôte d'une salle est écrit dans son nom (« table-identifiant ») */
export const hostOfRoom = (room: string) => room.slice(room.indexOf('-') + 1);
/** Ce live est animé par une personne fictive : je le répète en spectateur */
export const fakeRoom = (room: string | null | undefined) => !!room && isFake(hostOfRoom(room));
export const fakePhoto = (uid: string) => `https://i.pravatar.cc/200?img=${FACES[fakeOf(uid)?.pseudo ?? ''] ?? 47}`;
