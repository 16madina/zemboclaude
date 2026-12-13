import { useEffect, useState } from 'react';
import { Asset } from 'expo-asset';
import { LOOK_EFFECT, lookAvailable, setNativeLook } from '../../modules/zembo-face';

// Beauté et arrière-plan : la retouche se fait dans le téléphone de la personne filmée, avant l'envoi (module natif
// ZemboLook). Tout le monde la voit, sans rien installer. Seulement dans les versions de l'app qui la contiennent.

export type BackgroundId = 'none' | 'flou' | 'flou-fort' | 'plateau' | 'monde' | 'photo' | 'vert';
export type MyLook = {
  beauty: number;
  background: BackgroundId;
  /** ma photo (arrière-plan « photo ») */ photo?: string;
  /** écran vert : ce qui passe derrière moi, et ma place devant */ green?: { kind: 'image' | 'video'; uri: string };
  place: PlaceId;
};
export type PlaceId = 'plein' | 'gauche' | 'centre' | 'droite';
/** Écran vert : taille et place de la personne, telles que le public les voit */
export const PLACES: { id: PlaceId; name: string; scale: number; x: number }[] = [
  { id: 'plein', name: 'En grand', scale: 1, x: 0.5 },
  { id: 'gauche', name: 'À gauche', scale: 0.5, x: 0 },
  { id: 'centre', name: 'Au centre', scale: 0.6, x: 0.5 },
  { id: 'droite', name: 'À droite', scale: 0.5, x: 1 },
];
export const MY_LOOK: MyLook = { beauty: 0, background: 'none', place: 'plein' };
/** Un décor à moi peut contenir du texte : il reste à l'endroit, et c'est moi seule qui suis en miroir (dans l'image envoyée) */
export const seenAsPublic = (l: MyLook) => l.background === 'vert' || l.background === 'photo';
export const BEAUTY: { value: number; name: string; emoji: string }[] = [
  { value: 0, name: 'Sans', emoji: '🚫' },
  { value: 0.4, name: 'Légère', emoji: '🌿' },
  { value: 0.7, name: 'Douce', emoji: '🌸' },
  { value: 1, name: 'Forte', emoji: '✨' },
];
export const BACKGROUNDS: { id: BackgroundId; name: string; emoji?: string; image?: number }[] = [
  { id: 'none', name: 'Aucun', emoji: '🚫' },
  { id: 'flou', name: 'Flou', emoji: '🌫️' },
  { id: 'flou-fort', name: 'Très flou', emoji: '☁️' },
  { id: 'plateau', name: 'Plateau', image: require('../../assets/champions/plateau.jpg') as number },
  { id: 'monde', name: 'Monde doré', image: require('../../assets/world/hello-decor.jpg') as number },
  { id: 'photo', name: 'Ma photo', emoji: '🖼️' },
];

type Media = { status: string; facing: 'user' | 'environment'; setCameraEffect: (name: string | null) => boolean; myCameraId: string | null };

/** Applique ma retouche à ma caméra, et la remet quand la caméra redémarre ; `onFail` : l'image n'a pas pu être lue */
export function useMyLook(media: Media, look: MyLook, onFail: () => void) {
  const on = lookAvailable && media.status === 'on' && (look.beauty > 0 || look.background !== 'none');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!lookAvailable) return;
    let off = false;
    void (async () => {
      const image = BACKGROUNDS.find((b) => b.id === look.background)?.image;
      const green = look.background === 'vert' ? look.green : undefined;
      const uri = green ? green.uri : look.background === 'photo' ? look.photo : image ? (await Asset.fromModule(image).downloadAsync()).localUri : null;
      if (off) return;
      const place = PLACES.find((p) => p.id === (green ? look.place : 'plein')) ?? PLACES[0];
      const blur = look.background === 'flou' ? 0.15 : look.background === 'flou-fort' ? 1 : null;
      const ok = await setNativeLook({
        beauty: look.beauty,
        background: blur !== null ? 'blur' : green ? green.kind : uri ? 'image' : 'none',
        blur: blur ?? 0,
        uri: uri ?? '',
        scale: place.scale,
        x: place.x,
        openWhenEmpty: media.facing === 'environment',
        flip: media.facing === 'user' && seenAsPublic(look),
      });
      if (off) return;
      setReady(true);
      if (!ok) onFail();
    })().catch(() => !off && onFail());
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look.beauty, look.background, look.photo, look.green, look.place, media.facing]);
  // le live fini, la prochaine caméra repart sans retouche
  useEffect(() => () => void setNativeLook({ beauty: 0, background: 'none' }), []);
  const { setCameraEffect } = media;
  useEffect(() => {
    if (!on || !ready) return;
    setCameraEffect(LOOK_EFFECT);
    return () => {
      setCameraEffect(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ready, media.myCameraId]);
}
