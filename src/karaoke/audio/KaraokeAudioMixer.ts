import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';
import { requireOptionalNativeModule } from 'expo';
import { mediaAvailable } from '../../live/media';
import type { AudioDelivery, SingerAudioSettings } from '../types';
import type { KaraokePlayer } from '../player/KaraokePlayer';

// KaraokeAudioMixer : comment la musique et la voix du chanteur arrivent aux spectateurs.
//
// CE QUE PERMET LE SDK ACTUEL (LiveKit React Native 3.1.0, WebRTC 150.1.1, vérifié dans leur code) :
// - depuis l'app, on ne peut PAS ajouter une musique au son envoyé par le micro ;
// - le moteur audio natif prévoit un point de branchement (iPhone : « configureInputFromSource »,
//   Android : remplacement du module audio), mais il faut un module natif Zembo et une nouvelle version de l'app.
//
// Deux mixeurs, une seule interface :
// - LocalSyncMixer (aujourd'hui) : le chanteur entend l'instrumental dans ses écouteurs, son micro n'envoie
//   que sa voix, et chaque spectateur joue l'instrumental chez lui, calé sur la voix reçue (session/sync.ts).
//   Une seule musique par téléphone : pas de double diffusion. Jamais de musique au haut-parleur reprise au micro :
//   sans écouteurs, le chanteur est prévenu.
// - NativeStreamMixer (à venir, module natif « ZemboKaraokeAudio ») : instrumental + micro + voix guide mélangés
//   sur le téléphone du chanteur et envoyés dans UN SEUL flux ; les spectateurs ne jouent alors rien eux-mêmes.
//   Tant que le module n'est pas dans l'app, ce mixeur n'existe pas : rien n'est simulé.

export type MixerCapabilities = {
  delivery: AudioDelivery;
  /** l'instrumental est mélangé dans le flux du chanteur (un seul son pour les spectateurs) */
  injectsIntoStream: boolean;
  instrumentalVolume: boolean;
  /** volume du micro envoyé aux spectateurs */
  micVolume: boolean;
  guideVocal: boolean;
  reverb: boolean;
  /** « mode chant » : le filtre pensé pour la parole est retiré (il coupe les notes tenues) */
  singingMode: boolean;
  keyShift: boolean;
  tempo: boolean;
};

export interface KaraokeAudioMixer {
  readonly capabilities: MixerCapabilities;
  /** Le chanteur monte sur scène : la session audio passe en « lecture + micro » */
  begin(player: KaraokePlayer): Promise<void>;
  /** Applique les réglages du chanteur (ceux que ce mixeur ne sait pas faire sont ignorés) */
  apply(settings: SingerAudioSettings): void;
  /** Le chanteur quitte la scène : tout revient à la normale */
  end(): Promise<void>;
}

/** Session audio pendant qu'on chante : lecture + micro, sans couper le reste (comme Mic d'Or Thérapie) */
const SING_AUDIO = { playsInSilentMode: true, allowsRecording: true, interruptionMode: 'mixWithOthers' as const, shouldRouteThroughEarpiece: false };
/** Session audio d'un spectateur : lecture seule (pas de demande d'accès au micro) */
const LISTEN_AUDIO = { playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' as const };

/** iPhone seulement : sur Android, expo-audio repasse le téléphone en mode « normal », ce qui coupe le micro du live */
export function setKaraokeAudioMode(singing: boolean): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  return setAudioModeAsync(singing ? SING_AUDIO : LISTEN_AUDIO).catch(() => {});
}

type VoiceProcessing = { setVoiceProcessingBypassed(bypassed: boolean): void };
/** Réglage du traitement de la voix du SDK de live (iPhone uniquement, absent dans Expo Go) */
function voiceProcessing(): VoiceProcessing | null {
  if (Platform.OS !== 'ios' || !mediaAvailable) return null;
  try {
    // chargé seulement quand le module vidéo existe dans cette version de l'app (comme src/live/media.tsx)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rtc = require('@livekit/react-native-webrtc') as { AudioDeviceModule?: VoiceProcessing };
    return rtc.AudioDeviceModule ?? null;
  } catch {
    return null;
  }
}

export class LocalSyncMixer implements KaraokeAudioMixer {
  readonly capabilities: MixerCapabilities = {
    delivery: 'local-sync',
    injectsIntoStream: false,
    instrumentalVolume: true,
    micVolume: false,
    guideVocal: true,
    reverb: false,
    singingMode: !!voiceProcessing(),
    keyShift: false,
    tempo: false,
  };
  private player: KaraokePlayer | null = null;
  private bypassed = false;

  async begin(player: KaraokePlayer) {
    this.player = player;
    await setKaraokeAudioMode(true);
  }

  apply(s: SingerAudioSettings) {
    this.player?.setVolume(s.instrumentalVolume);
    this.player?.setGuide(s.guideVocalOn, s.guideVocalVolume);
    this.setSingingMode(s.noiseReduction);
  }

  /**
   * « Mode chant » : retire le traitement de la voix pensé pour la parole (réduction de bruit, anti-écho),
   * qui coupe les notes tenues. Sans anti-écho, les écouteurs sont obligatoires : sinon l'instrumental
   * du haut-parleur repartirait dans le micro.
   */
  private setSingingMode(on: boolean) {
    if (on === this.bypassed) return;
    const vp = voiceProcessing();
    if (!vp) return;
    try {
      vp.setVoiceProcessingBypassed(on);
      this.bypassed = on;
    } catch {
      // réglage refusé par le téléphone : on garde le traitement par défaut
    }
  }

  async end() {
    this.setSingingMode(false);
    this.player = null;
    await setKaraokeAudioMode(false);
  }
}

/** Le module natif de mixage est-il dans cette version de l'app ? (pas encore : il reste à écrire et à construire) */
export const nativeMixerAvailable = !!requireOptionalNativeModule('ZemboKaraokeAudio');

/** Le mixeur à utiliser sur ce téléphone */
export function createKaraokeMixer(): KaraokeAudioMixer {
  // Quand le module natif existera, il sera choisi ici (delivery: 'singer-mix').
  return new LocalSyncMixer();
}
