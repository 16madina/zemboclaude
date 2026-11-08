import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

// Clavier et bas de l'écran, pareil sur iPhone et Android.
// - Android dessine l'app « bord à bord » : la fenêtre ne rapetisse plus quand le clavier s'ouvre,
//   donc les zones de saisie doivent se décaler elles-mêmes (KeyboardAvoidingView aussi sur Android).
// - Pendant qu'on écrit un commentaire dans un live, on cache les boutons (cadeaux, réactions…) :
//   seul le champ de saisie remonte avec le clavier, comme sur TikTok.

/** Le clavier est ouvert */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

/**
 * Marge du bas d'une barre posée tout en bas de l'écran.
 * iPhone : on peut empiéter un peu sur la zone de la barre d'accueil (le trait) ; Android : jamais,
 * pour ne pas passer sous les boutons de navigation (◁ ○ ▢ des Samsung, par exemple).
 */
export function padBottom(inset: number, iosTrim = 0, min = 6) {
  return Platform.OS === 'android' ? Math.max(inset, min) : Math.max(inset - iosTrim, min);
}
