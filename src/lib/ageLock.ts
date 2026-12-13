import AsyncStorage from '@react-native-async-storage/async-storage';
import { MIN_AGE } from './age';

// Protection des mineurs : quelqu'un qui a donné une date de moins de 18 ans ne peut pas simplement en essayer une autre.
// Le téléphone s'en souvient pendant 24 heures (la date elle-même n'est pas gardée).

const KEY = 'zembo.age.refused';
const DAY = 86_400_000;
export const TOO_YOUNG = `Zembo est réservé aux ${MIN_AGE} ans et plus.`;
export const AGE_LOCKED = `Zembo est réservé aux ${MIN_AGE} ans et plus. Une date de moins de ${MIN_AGE} ans a été donnée sur ce téléphone : l’inscription est fermée pendant 24 heures. Si c’est une erreur, écris-nous sur zembo-claude.web.app/support.`;

export const rememberMinor = () => AsyncStorage.setItem(KEY, String(Date.now())).catch(() => {});
export async function ageLocked() {
  const at = Number(await AsyncStorage.getItem(KEY).catch(() => null)) || 0;
  return at > 0 && Date.now() - at < DAY;
}
