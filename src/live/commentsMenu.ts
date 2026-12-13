import { Alert } from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { showMenu } from '../lib/safety';
import { setLiveComments, type CommentsMode } from './onair';

export const COMMENTS: { id: CommentsMode; label: string }[] = [
  { id: 'all', label: 'Tout le monde' },
  { id: 'followers', label: 'Mes abonnés' },
  { id: 'none', label: 'Personne (commentaires fermés)' },
];

/** L'hôte choisit, pendant son live, qui peut commenter ; valable dans tous les formats */
export async function openCommentsMenu(room: string, done?: (text: string) => void) {
  const now = (await getDoc(doc(db, 'onAir', room)).catch(() => null))?.data()?.comments ?? 'all';
  showMenu(
    'Qui peut commenter ?',
    COMMENTS.map((c) => ({
      label: `${c.id === now ? '✓ ' : ''}${c.label}`,
      onPress: () =>
        void setLiveComments(room, c.id)
          .then(() => done?.(c.id === 'none' ? 'Commentaires fermés' : c.id === 'followers' ? 'Seuls tes abonnés peuvent commenter' : 'Tout le monde peut commenter'))
          .catch(() => Alert.alert('Oups', 'Le réglage n’a pas changé. Vérifie ta connexion et réessaie.')),
    })),
  );
}
