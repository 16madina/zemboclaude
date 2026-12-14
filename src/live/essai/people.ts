// Le public fictif de la répétition. Leurs identifiants commencent par « essai- » : partout où une action toucherait
// un vrai compte (suivre, bloquer, signaler, inviter…), l'app les reconnaît et n'envoie rien.

export type Fake = { uid: string; pseudo: string };
const NAMES = ['Awa', 'Marco', 'Sophie', 'Junior', 'Kader', 'Fatou', 'Inès', 'Moussa', 'Chloé', 'Samir', 'Nadia', 'Théo', 'Yasmine', 'Jordan'];
const idOf = (n: string) => `essai-${n.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()}`;
export const CROWD: Fake[] = NAMES.map((pseudo) => ({ uid: idOf(pseudo), pseudo }));
/** Celui qui embête : pour essayer la sourdine et l'exclusion */
export const TROLL = CROWD[CROWD.length - 1].uid;
export const isFake = (uid: string | null | undefined) => !!uid && uid.startsWith('essai-');
export const fakeOf = (uid: string) => CROWD.find((p) => p.uid === uid);
export const fakePhoto = (uid: string) => `https://i.pravatar.cc/200?u=zembo-${encodeURIComponent(fakeOf(uid)?.pseudo ?? uid)}`;
