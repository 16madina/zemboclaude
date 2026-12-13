import { Alert } from 'react-native';
import { auth } from '../lib/firebase';
import { useFollows } from '../post/social';
import { silenceText } from './chatText';
import { useMySilence } from './commentState';
import { DEFAULT_RULES, type OnAirLive } from './onair';

/**
 * Qui peut écrire dans le chat d'un Talk Show (choisi par l'hôte avant le live) :
 * tout le monde, seulement ses abonnés, ou personne (mode écoute) ; et pas les personnes en sourdine. Les règles Firebase vérifient la même chose.
 */
export function useChatAccess(air: OnAirLive | null | undefined, isHost: boolean): { canChat: boolean; note: string | null } {
  const me = auth.currentUser?.uid ?? null;
  const mode = air?.comments ?? 'all';
  const follows = useFollows(me, mode === 'followers' && !isHost ? air?.uid : null);
  const quiet = useMySilence(air?.room, isHost);
  if (quiet) return { canChat: false, note: `🔇 Tu es en sourdine ${silenceText(quiet)} : tu peux regarder, mais pas écrire.` };
  if (isHost || mode === 'all') return { canChat: true, note: null };
  if (mode === 'none') return { canChat: false, note: '🎧 Mode écoute : les commentaires sont fermés pour ce live.' };
  return follows ? { canChat: true, note: null } : { canChat: false, note: `💬 Seuls les abonnés de @${air?.pseudo || 'l’hôte'} peuvent écrire.` };
}

/** « À propos du live » : titre, description et règles choisis par l'hôte */
export function showLiveInfo(title: string, description?: string, rules?: string) {
  Alert.alert(title, [description?.trim(), `📄 Règles du live\n${rules?.trim() || DEFAULT_RULES}`].filter(Boolean).join('\n\n'));
}
