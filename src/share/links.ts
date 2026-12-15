import { Platform } from 'react-native';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from '../lib/firebase';
import type { Post } from '../data/feed';

// Partager une vidéo ou un live : les liens web, les textes envoyés aux autres applis,
// et les deux compteurs tenus par le serveur (partages, vues).

export const WEB = 'https://zembo-claude.web.app';

/** Lien web d'une publication */
export const postLink = (postId: string) => `${WEB}/v/${encodeURIComponent(postId)}`;
/** Lien web d'un live (sans salle : la page d'accueil) */
export const liveLink = (room: string | null | undefined) => (room ? `${WEB}/live/${encodeURIComponent(room)}` : WEB);

/** Ce qu'on partage : une publication, ou un live */
export type ShareTarget =
  | { kind: 'post'; post: Post }
  | {
      kind: 'live';
      /** salle du live (null : pas encore en direct) */
      room: string | null;
      hostUid: string;
      hostPseudo: string;
      /** titre du live, ou nom du format */
      title: string;
      /** photo de couverture (lien) */
      thumb?: string;
    };

/** Le lien d'une cible de partage */
export function linkOf(t: ShareTarget) {
  if (t.kind === 'post') return t.post.uid ? postLink(t.post.id) : WEB;
  return liveLink(t.room);
}

/** Le texte qui accompagne le lien (sans le lien) */
export function textOf(t: ShareTarget, me: string | null) {
  if (t.kind === 'post') {
    const what = t.post.kind === 'photo' ? 'cette photo' : 'cette vidéo';
    return `Regarde ${what} de @${t.post.user.handle} sur Zembo 🎬`;
  }
  const title = t.title ? ` : ${t.title}` : '';
  return t.hostUid && t.hostUid === me ? `Je suis en live sur Zembo${title} 🎥 Viens me voir !` : `Viens voir le live de @${t.hostPseudo || 'Zembo'} sur Zembo${title} 🎥`;
}

/** Les adresses des applis de partage */
export const appUrl = {
  whatsapp: (text: string, link: string) => `whatsapp://send?text=${encodeURIComponent(`${text} ${link}`)}`,
  facebook: (_text: string, link: string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`,
  messenger: (_text: string, link: string) => `fb-messenger://share?link=${encodeURIComponent(link)}`,
  telegram: (text: string, link: string) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`,
  sms: (text: string, link: string) => `sms:${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(`${text} ${link}`)}`,
};

export type ShareHow = 'dm' | 'repost' | 'whatsapp' | 'facebook' | 'messenger' | 'telegram' | 'sms' | 'native' | 'copy';

const fns = getFunctions(app, 'europe-west1');
const sharedFn = httpsCallable<{ postId: string; how: ShareHow }, { counted: boolean }>(fns, 'postShared');
const viewedFn = httpsCallable<{ postId: string }, { counted: boolean }>(fns, 'postViewed');

/** Un partage réussi d'une publication : le serveur le compte (sans attendre, sans erreur visible) */
export function postShared(postId: string, how: ShareHow) {
  if (!auth.currentUser) return;
  void sharedFn({ postId, how }).catch(() => {});
}

/** Une publication regardée (le serveur ne compte qu'une vue par personne et par jour) */
export function postViewed(postId: string) {
  if (!auth.currentUser) return;
  void viewedFn({ postId }).catch(() => {});
}
