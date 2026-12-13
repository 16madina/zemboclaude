import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo-modules-core';

// Suivi du visage du micro Zembo : présent seulement dans les versions de l'app construites avec ce module.
// Coordonnées entre 0 et 1 dans l'image de la caméra remise droite (non miroir), origine en haut à gauche.

export type FaceInfo =
  { face: false } | { face: true; mouthX: number; mouthY: number; noseY: number; chinY: number; faceW: number; faceH: number; aspect: number; roll: number };

/**
 * beauté de 0 à 1 ; arrière-plan : rien, flou (0 à 1), une image ou une vidéo du téléphone (file://…) ;
 * `scale` et `x` : taille de la personne devant son décor (1 : plein cadre) et place, de gauche (0) à droite (1)
 */
export type NativeLook = { beauty: number; background: 'none' | 'blur' | 'image' | 'video'; blur?: number; uri?: string; scale?: number; x?: number; /** caméra arrière : sans personne dans l'image, montrer ce qu'elle filme */ openWhenEmpty?: boolean; /** la personne en miroir, son décor à l'endroit */ flip?: boolean };

type ZemboFaceNative = {
  isReady(): boolean;
  setLook?(look: NativeLook): Promise<boolean>;
  canShareScreen?(): boolean;
  showScreenPicker?(): Promise<boolean>;
  canFloat?(): boolean;
  mirrorFloat?(on: boolean): Promise<boolean>;
  addListener(event: 'onFace', listener: (f: FaceInfo) => void): EventSubscription;
  addListener(event: 'onScreen' | 'onCamera', listener: (e: { on: boolean }) => void): EventSubscription;
};

const native = requireOptionalNativeModule<ZemboFaceNative>('ZemboFace');

/** Le suivi du visage existe dans cette version de l'app */
export const faceTrackingAvailable = !!native;
/** Nom de l'effet à poser sur la caméra du live pour que ses images passent par le suivi */
export const FACE_EFFECT = 'zemboFace';

export function addFaceListener(cb: (f: FaceInfo) => void): EventSubscription | null {
  if (!native) return null;
  native.isReady();
  return native.addListener('onFace', cb);
}

// ── beauté et arrière-plan (iPhone, versions de l'app qui les contiennent) ──
export const lookAvailable = !!native?.setLook;
/** Nom de l'effet à poser sur la caméra du live */
export const LOOK_EFFECT = 'zemboLook';
/** Faux si l'image d'arrière-plan n'a pas pu être lue */
export const setNativeLook = async (look: NativeLook) => (native?.setLook ? native.setLook(look) : false);

// ── partage d'écran ──
/** Le partage d'écran est dans cette version de l'app (iPhone et Android) */
export const screenShareAvailable = !!native?.canShareScreen?.();
/** iPhone : la fenêtre d'Apple qui démarre la diffusion (Android demande lui-même, au moment de publier) */
export const showScreenPicker = async () => (native?.showScreenPicker ? native.showScreenPicker() : false);
/** La diffusion de l'écran a commencé ou s'est arrêtée */
export const addScreenListener = (cb: (on: boolean) => void): EventSubscription | null => (native?.showScreenPicker ? native.addListener('onScreen', (e) => cb(e.on)) : null);

// ── mini lecteur : ma caméra reste ouverte hors de Zembo (iPhone, iOS 18 et plus) ──
export const floatAvailable = !!native?.canFloat?.();
/** Le mini lecteur en miroir ; faux s'il n'est pas encore prêt */
export const mirrorFloat = async (on: boolean) => (native?.mirrorFloat ? native.mirrorFloat(on) : false);
/** L'iPhone a coupé ma caméra (mini lecteur fermé, autre app qui s'en sert), ou l'a rendue */
export const addCameraListener = (cb: (on: boolean) => void): EventSubscription | null => (native?.canFloat ? native.addListener('onCamera', (e) => cb(e.on)) : null);
