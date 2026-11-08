import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo-modules-core';

// Suivi du visage du micro Zembo : présent seulement dans les versions de l'app construites avec ce module.
// Coordonnées entre 0 et 1 dans l'image de la caméra remise droite (non miroir), origine en haut à gauche.

export type FaceInfo =
  { face: false } | { face: true; mouthX: number; mouthY: number; noseY: number; chinY: number; faceW: number; faceH: number; aspect: number; roll: number };

type ZemboFaceNative = {
  isReady(): boolean;
  addListener(event: 'onFace', listener: (f: FaceInfo) => void): EventSubscription;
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
