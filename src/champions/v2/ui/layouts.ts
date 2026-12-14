// Disposition de l'écran pour chaque manche, d'après les maquettes (Le Grand Buzz, La Série d'Or, Le Face-à-face).
// Modifier une maquette = modifier ce fichier : le jeu n'en dépend pas.
// Toutes les mesures sont en points d'écran, calculées à partir de la taille du téléphone.

export type Rect = { left: number; top: number; width: number; height: number };

export type Screen = { W: number; H: number; top: number; bottom: number };

/** Ce qui est commun aux trois manches */
export function frame(s: Screen) {
  const chatBottom = s.bottom + 64;
  // trois commentaires entiers (photo, nom, texte) ; deux sur les petits téléphones
  const small = s.H < 740;
  const chatH = small ? 80 : 124;
  // au-dessus : la bulle de l'animateur (manches 2 et 3), qui ne doit jamais couvrir les commentaires
  const captionH = small ? 0 : 54;
  return {
    /** barre « Manche 1/3 · Le Grand Buzz », sous le titre */
    roundBar: { left: 24, top: s.top + 70, width: s.W - 48, height: 32 },
    /** haut de la zone de jeu (sous la barre de manche) */
    playTop: s.top + 112,
    chatBottom,
    chatH,
    captionH,
    /** bas de la zone de jeu (au-dessus des commentaires) */
    playBottom: s.H - chatBottom - chatH - 6,
  };
}

/**
 * Manche 1 (maquette « Le Grand Buzz ») : les 4 candidats en ligne en haut, chacun avec son buzzer en dessous
 * (bleu, rouge quand il a buzzé). La question s'affiche sur le grand mur LED du fond du décor, qui commence à `wallTop`
 * (le décor est cadré pour ça : voir studioFraming). Sous le mur : le narrateur et le chrono.
 */
export function layoutBuzz(s: Screen, n: number) {
  const f = frame(s);
  const cols = Math.max(4, n);
  const side = 6;
  const gap = 5;
  const tileW = (s.W - side * 2 - gap * (cols - 1)) / cols;
  // grandes vignettes, juste sous la barre de la manche (petits écrans : un peu moins hautes pour garder le mur)
  const top = f.roundBar.top + f.roundBar.height + 6;
  const tileH = Math.max(84, Math.min(tileW * 1.32, (f.playBottom - top) * 0.3));
  // le buzzer (maquette) : un dôme sur un socle doré, presque aussi large que la vignette
  const buzzW = tileW * 0.96;
  const buzzH = buzzW * 0.62;
  const buzzTop = top + tileH + 2;
  const tiles: Rect[] = Array.from({ length: n }, (_, i) => ({ left: side + i * (tileW + gap), top, width: tileW, height: tileH }));
  const buzzers: Rect[] = tiles.map((t) => ({ left: t.left + (t.width - buzzW) / 2, top: buzzTop, width: buzzW, height: buzzH }));
  return { ...f, tiles, buzzers, wallTop: buzzTop + buzzH + 6 };
}

/** Manche 2 : trois vignettes en ligne, le candidat en jeu au centre et plus grand ; le chrono en dessous */
export function layoutSerie(s: Screen) {
  const f = frame(s);
  const big = { w: Math.min(160, s.W * 0.4), h: Math.min(140, s.W * 0.35) };
  const small = { w: Math.min(100, s.W * 0.25), h: Math.min(112, s.W * 0.28) };
  const top = f.playTop + 4;
  const center: Rect = { left: (s.W - big.w) / 2, top, width: big.w, height: big.h };
  const side = (left: number): Rect => ({ left, top: top + (big.h - small.h) / 2 + 6, width: small.w, height: small.h });
  const ring = Math.min(s.H < 740 ? 100 : 124, s.W * 0.31);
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

/**
 * Manche 3 (maquette du Face-à-face) : deux grandes caméras côte à côte, les 4 cases au milieu le long de leurs bords
 * intérieurs, la définition dessous, puis « Main à … » et le bouton BUZZ.
 */
export function layoutDuel(s: Screen) {
  const f = frame(s);
  const gap = 8;
  const tileW = (s.W - 16 - gap) / 2;
  const bottom = f.playBottom - f.captionH;
  const avail = bottom - f.playTop;
  const barH = 62;
  const panelH = Math.min(132, Math.max(100, avail * 0.26));
  const tileH = Math.max(150, Math.min(tileW * 1.32, avail - panelH - barH - 34));
  const top = f.playTop + 2;
  const panelTop = top + tileH + 16;
  const barTop = Math.min(panelTop + panelH + 10, bottom - barH);
  const buzzW = Math.min(170, (s.W - 24) * 0.42);
  return {
    ...f,
    tiles: [
      { left: 8, top, width: tileW, height: tileH },
      { left: 8 + tileW + gap, top, width: tileW, height: tileH },
    ] as [Rect, Rect],
    /** colonne des 4 cases, centrée entre les caméras */
    cases: { cx: s.W / 2, top: top + 10, height: tileH - 20 },
    panel: { left: 12, top: panelTop, width: s.W - 24, height: panelH },
    /** candidat : « Main à … » à gauche, BUZZ à droite ; spectateur : « Main à … » sur toute la largeur */
    hand: { left: 12, top: barTop, width: s.W - 24 - buzzW - 10, height: barH },
    handWide: { left: 12, top: barTop, width: s.W - 24, height: barH },
    buzz: { left: s.W - 12 - buzzW, top: barTop - 4, width: buzzW, height: barH + 8 },
  };
}
