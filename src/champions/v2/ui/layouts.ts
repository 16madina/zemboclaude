// Disposition de l'écran pour chaque manche, d'après les maquettes (Le Grand Buzz, La Série d'Or, Le Face-à-face).
// Modifier une maquette = modifier ce fichier : le jeu n'en dépend pas.
// Toutes les mesures sont en points d'écran, calculées à partir de la taille du téléphone.

export type Rect = { left: number; top: number; width: number; height: number };

export type Screen = { W: number; H: number; top: number; bottom: number };

/** Ce qui est commun aux trois manches */
export function frame(s: Screen) {
  const chatBottom = s.bottom + 64;
  const chatH = 104;
  return {
    /** barre « Manche 1/3 · Le Grand Buzz », sous le titre */
    roundBar: { left: 24, top: s.top + 70, width: s.W - 48, height: 32 },
    /** haut de la zone de jeu (sous la barre de manche) */
    playTop: s.top + 112,
    chatBottom,
    chatH,
    /** bas de la zone de jeu (au-dessus des commentaires) */
    playBottom: s.H - chatBottom - chatH - 6,
  };
}

/** Manche 1 : les candidats en colonne à droite, la boîte de question en bas sur toute la largeur */
export function layoutBuzz(s: Screen, n: number, boxH: number) {
  const f = frame(s);
  const boxTop = f.playBottom - boxH;
  const tileW = Math.min(118, s.W * 0.28);
  const gap = 7;
  const tileH = Math.min(tileW * 0.82, (boxTop - 14 - f.playTop - gap * 3) / Math.max(4, n));
  const tiles: Rect[] = Array.from({ length: n }, (_, i) => ({ left: s.W - 8 - tileW, top: f.playTop + i * (tileH + gap), width: tileW, height: tileH }));
  return { ...f, tiles, box: { left: 12, top: boxTop, width: s.W - 24, height: boxH }, stage: { left: 0, top: f.playTop, width: s.W - tileW - 16, height: boxTop - f.playTop } };
}

/** Manche 2 : trois vignettes en ligne, le candidat en jeu au centre et plus grand ; le chrono en dessous */
export function layoutSerie(s: Screen) {
  const f = frame(s);
  const big = { w: Math.min(160, s.W * 0.4), h: Math.min(140, s.W * 0.35) };
  const small = { w: Math.min(100, s.W * 0.25), h: Math.min(112, s.W * 0.28) };
  const top = f.playTop + 4;
  const center: Rect = { left: (s.W - big.w) / 2, top, width: big.w, height: big.h };
  const side = (left: number): Rect => ({ left, top: top + (big.h - small.h) / 2 + 6, width: small.w, height: small.h });
  const ring = Math.min(124, s.W * 0.31);
  const ringTop = top + big.h + 8;
  return {
    ...f,
    /** [gauche, centre (en jeu), droite] */
    slots: [side(10), center, side(s.W - 10 - small.w)] as [Rect, Rect, Rect],
    ring: { left: (s.W - ring) / 2, top: ringTop, width: ring, height: ring },
    series: { left: 28, top: ringTop + ring - 14, width: s.W - 56, height: 62 },
    theme: { top: ringTop + ring + 56 },
    question: { left: 16, top: ringTop + ring + 70, width: s.W - 32 },
  };
}

/** Manche 3 : les deux finalistes face à face, le panneau de définition et l'échelle 4-3-2-1, le grand bouton BUZZ */
export function layoutDuel(s: Screen) {
  const f = frame(s);
  const tileW = Math.min(150, s.W * 0.37);
  const tileH = Math.min(150, tileW * 1.02);
  const top = f.playTop + 10;
  const buzz = 92;
  const panelTop = top + tileH + 30;
  return {
    ...f,
    tiles: [
      { left: 14, top, width: tileW, height: tileH },
      { left: s.W - 14 - tileW, top, width: tileW, height: tileH },
    ] as [Rect, Rect],
    vs: { left: (s.W - 70) / 2, top: top + tileH / 2 - 34, width: 70, height: 68 },
    panel: { left: 12, top: panelTop, width: s.W - 24, height: Math.max(150, f.playBottom - buzz - 8 - panelTop) },
    buzz: { left: (s.W - buzz * 1.6) / 2, top: f.playBottom - buzz, width: buzz * 1.6, height: buzz },
  };
}
