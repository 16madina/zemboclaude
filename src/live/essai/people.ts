// Le public fictif de la répétition. Leurs identifiants commencent par « essai- » : partout où une action toucherait
// un vrai compte (suivre, bloquer, signaler, inviter…), l'app les reconnaît et n'envoie rien.

export type Fake = { uid: string; pseudo: string };
// prénom → visage (numéro de photo sur pravatar.cc, assorti au prénom)
const FACES: Record<string, number> = { Awa: 49, Marco: 11, Sophie: 44, Junior: 52, Kader: 59, Fatou: 41, Inès: 20, Moussa: 60, Chloé: 26, Samir: 68, Nadia: 38, Théo: 14, Yasmine: 31, Jordan: 15 };
const idOf = (n: string) => `essai-${n.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()}`;
export const CROWD: Fake[] = Object.keys(FACES).map((pseudo) => ({ uid: idOf(pseudo), pseudo }));
/** Celui qui embête : pour essayer la sourdine et l'exclusion */
export const TROLL = CROWD[CROWD.length - 1].uid;
export const isFake = (uid: string | null | undefined) => !!uid && uid.startsWith('essai-');
export const fakeOf = (uid: string) => CROWD.find((p) => p.uid === uid);
export const fakePhoto = (uid: string) => `https://i.pravatar.cc/200?img=${FACES[fakeOf(uid)?.pseudo ?? 'Awa']}`;
