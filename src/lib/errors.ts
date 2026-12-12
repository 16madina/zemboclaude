import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from './firebase';
import { sameError, shrink, type Report } from './errorText';

// Les erreurs de l'app remontent au serveur (fonction clientError), regroupées par type, sans nom ni message privé.
// Elles se lisent dans Administration → Erreurs. Une erreur qui ferme l'app est gardée et envoyée au lancement suivant.

const KEY = 'zembo.errors.pending';
const MAX_PER_RUN = 15;
const send = httpsCallable<Report, { ok: boolean }>(getFunctions(app, 'europe-west1'), 'clientError');
const version = `${Constants.expoConfig?.version ?? '?'} · ${Updates.updateId?.slice(0, 8) ?? 'local'}`;
const seen = new Set<string>();

export function reportError(where: string, e: unknown, fatal = false) {
  const r = shrink(where, e, { fatal, platform: `${Platform.OS} ${String(Platform.Version)}`, version });
  const id = sameError(r);
  if (seen.has(id) || seen.size >= MAX_PER_RUN) return;
  seen.add(id);
  if (__DEV__) return; // pendant le développement, l'erreur est déjà à l'écran
  if (fatal) void AsyncStorage.setItem(KEY, JSON.stringify(r)).catch(() => {});
  send(r)
    .then(() => (fatal ? AsyncStorage.removeItem(KEY) : undefined))
    .catch(() => {});
}

type Handler = (e: unknown, fatal?: boolean) => void;
type Globals = {
  ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void };
  HermesInternal?: { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void };
};

let installed = false;
/** À appeler une fois, tout au début de l'app */
export function installErrorReports() {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as Globals;
  const before = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((e, fatal) => {
    reportError('app', e, !!fatal);
    before?.(e, fatal);
  });
  if (!__DEV__) g.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_id, e) => reportError('promesse', e) });
  // l'erreur qui avait fermé l'app la dernière fois
  AsyncStorage.getItem(KEY)
    .then(async (raw) => {
      if (!raw) return;
      await AsyncStorage.removeItem(KEY);
      await send(JSON.parse(raw) as Report);
    })
    .catch(() => {});
}
