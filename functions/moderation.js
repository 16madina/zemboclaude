// Filtre automatique des insultes (français et anglais), utilisé à la fois par l'app et par le serveur.
//
// - scan(texte)    → le texte avec les insultes masquées (••••) et le nombre de mots masqués ;
// - badName(nom)   → vrai si un pseudo ou un nom contient une insulte ;
// - setExtraWords  → mots ajoutés par l'administration (Administration → Filtre).
//
// Les ruses courantes sont reconnues : majuscules, accents, chiffres à la place des lettres (s4l0pe),
// lettres répétées (fuuuck), lettres séparées (p u t e, p.u.t.e).

// interdit dès qu'il apparaît dans un mot (racines sans ambiguïté)
const INSIDE = [
  'fuck', 'encul', 'salop', 'connard', 'conard', 'connass', 'conass', 'pouffias', 'poufias', 'bougnoul',
  'nigg', 'nigga', 'bitch', 'biatch', 'whore', 'cunt', 'asshole', 'faggot', 'dickhead', 'motherf',
];
// interdit quand le mot commence ainsi
const START = [
  'pute', 'putain', 'batard', 'enfoire', 'enfoiré', 'negre', 'negro', 'negress', 'tapette', 'tarlouz', 'tafiol',
  'gouine', 'youpin', 'petass', 'grognass', 'couill', 'branleu', 'niquer', 'niquez', 'niqué', 'bastard', 'wanker', 'slut',
];
// interdit seulement comme mot entier
const EXACT = [
  'fdp', 'ntm', 'nique', 'niques', 'nik', 'niker', 'pd', 'pds', 'pede', 'pedes', 'ptn', 'tg', 'ftg', 'bite', 'bites', 'crevard',
  'puta', 'kys', 'stfu', 'gtfo', 'fck', 'fuk', 'fucc', 'shit', 'shitty', 'bullshit', 'dick', 'dicks', 'pussy',
  'fag', 'fags', 'twat', 'retarded', 'bitches', 'hoe', 'hoes',
];
// expressions (mots qui se suivent)
const PHRASES = [
  'ta gueule', 'ta geule', 'ferme ta gueule', 'va te faire foutre', 'va te faire voir', 'suce ma', 'suce moi', 'suce mon',
  'fils de chien', 'fils de chienne', 'je vais te tuer', 'je vais te buter', 'je vais te defoncer', 'va mourir', 'va crever',
  'suicide toi', 'tue toi', 'kill yourself', 'kill urself', 'kill your self', 'go die', 'i will kill you', 'ill kill you',
  'son of a bitch', 'go to hell', 'shut up bitch',
  ...['noir', 'noire', 'noirs', 'arabe', 'arabes', 'juif', 'juive', 'juifs', 'blanc', 'blanche', 'chinois', 'chinoise',
    'africain', 'africaine', 'singe', 'macaque', 'chien', 'chienne', 'race', 'immigre'].map((w) => `sale ${w}`),
];
// mots normaux qui contiennent une racine interdite
const ALLOW = ['salopette', 'salopettes', 'montenegro', 'scunthorpe', 'putative', 'putatif'];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '€': 'e' };

/** minuscules, sans accents, chiffres remplacés par les lettres qu'ils imitent */
function norm(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[013457@$€]/g, (c) => LEET[c] || c);
}
/** même mot, lettres répétées réduites (connnnard → connard, puis conard) */
const squeeze2 = (w) => w.replace(/(.)\1{2,}/g, '$1$1');
const squeeze1 = (w) => w.replace(/(.)\1+/g, '$1');
const forms = (w) => [...new Set([w, squeeze2(w), squeeze1(w)])];

let extraWords = []; // mots entiers ajoutés par l'administration
let extraPhrases = [];

/** Mots ajoutés par l'administration (un mot, ou une expression avec des espaces) */
function setExtraWords(list) {
  const clean = (Array.isArray(list) ? list : []).map((w) => norm(w).replace(/[^a-z\s]/g, ' ').trim().replace(/\s+/g, ' ')).filter((w) => w.length > 1);
  extraWords = clean.filter((w) => !w.includes(' '));
  extraPhrases = clean.filter((w) => w.includes(' ')).map((p) => p.split(' '));
}

const INSIDE_N = INSIDE.map(norm);
const START_N = START.map(norm);
const EXACT_N = new Set(EXACT.map(norm));
const ALLOW_N = new Set(ALLOW.map(norm));
const PHRASES_N = PHRASES.map((p) => norm(p).split(' '));

/** Le mot (déjà normalisé) est-il une insulte ? */
function badWord(w) {
  if (!w || ALLOW_N.has(w)) return false;
  for (const f of forms(w)) {
    if (ALLOW_N.has(f)) return false;
    if (EXACT_N.has(f)) return true;
    if (INSIDE_N.some((r) => f.includes(r))) return true;
    if (START_N.some((r) => f.startsWith(r))) return true;
    if (extraWords.some((x) => f === x || f === `${x}s` || f === `${x}e` || f === `${x}es` || f === `${x}x`)) return true;
  }
  return false;
}
const sameWord = (a, b) => forms(a).some((f) => forms(b).includes(f));

/** Découpe en mots, avec leur place dans le texte ; les lettres isolées qui se suivent (p u t e) forment un mot */
function words(text) {
  const out = [];
  const re = /[\p{L}\p{N}@$€]+/gu;
  let m;
  while ((m = re.exec(text))) out.push({ start: m.index, end: m.index + m[0].length, w: norm(m[0]) });
  const merged = [];
  for (let i = 0; i < out.length; ) {
    let j = i;
    while (j < out.length && out[j].w.length === 1 && (j === i || out[j].start - out[j - 1].end <= 2)) j++;
    if (j - i >= 3) {
      merged.push({ start: out[i].start, end: out[j - 1].end, w: out.slice(i, j).map((x) => x.w).join('') });
      i = j;
    } else {
      merged.push(out[i]);
      i++;
    }
  }
  return merged;
}

/**
 * Masque les insultes d'un texte.
 * @param {string} text
 * @returns {{ text: string, hits: number }}
 */
function scan(text) {
  const src = String(text ?? '');
  const ws = words(src);
  const flagged = new Array(ws.length).fill(false);
  ws.forEach((x, i) => {
    if (badWord(x.w)) flagged[i] = true;
  });
  for (const p of [...PHRASES_N, ...extraPhrases]) {
    for (let i = 0; i + p.length <= ws.length; i++) {
      if (p.every((pw, k) => sameWord(ws[i + k].w, pw))) for (let k = 0; k < p.length; k++) flagged[i + k] = true;
    }
  }
  const hits = flagged.filter(Boolean).length;
  if (!hits) return { text: src, hits: 0 };
  let out = '';
  let at = 0;
  ws.forEach((x, i) => {
    if (!flagged[i]) return;
    out += src.slice(at, x.start) + '•'.repeat(Math.min(8, Math.max(3, x.end - x.start)));
    at = x.end;
  });
  return { text: out + src.slice(at), hits };
}

/**
 * Pseudo ou nom inapproprié ? (les pseudos sont souvent collés : grossesalope, jean.pute_92)
 * @param {string} name
 * @returns {boolean}
 */
function badName(name) {
  const n = norm(name);
  if (scan(n.replace(/[._\-]+/g, ' ')).hits) return true;
  // tout collé, sans les mots normaux qui contiennent une racine interdite
  let joined = n.replace(/[^a-z]/g, '');
  ALLOW_N.forEach((a) => (joined = joined.split(a).join('')));
  return forms(joined).some((f) => INSIDE_N.some((r) => f.includes(r)));
}

// Liens dans les commentaires d'un live : la porte d'entrée des arnaques. Le site de Zembo reste permis.
const LINK = /(?:https?:\/\/|www\.)\S+|\b(?:t|wa|fb)\.me\/\S+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|fr|xyz|shop|site|online|click|link|biz|ru|gg|ly)\b(?:\/\S*)?/gi;
const OURS = /^(?:https?:\/\/)?(?:www\.)?zembo-claude\.web\.app(?:[/?#]|$)/i;
/**
 * Retire les liens d'un commentaire.
 * @param {string} text
 * @returns {{ text: string, links: number }}
 */
function dropLinks(text) {
  let links = 0;
  const out = String(text ?? '').replace(LINK, (l) => {
    if (OURS.test(l)) return l;
    links += 1;
    return '[lien retiré]';
  });
  return { text: out, links };
}

/** Deux messages « pareils » : sans majuscules, accents, ponctuation ni lettres répétées ; « ~ » devant : seulement des émojis */
const sameKey = (text) => squeeze1(norm(text).replace(/[^\p{L}\p{N}]+/gu, '')) || `~${String(text ?? '').trim()}`;

/** Masque les mots interdits par un créateur dans ses lives (sans avertissement : ce ne sont pas forcément des insultes) */
function maskWords(text, list) {
  const bad = (Array.isArray(list) ? list : []).map((w) => norm(w).replace(/[^a-z0-9]+/g, ' ').trim().split(' ')).filter((p) => p[0]);
  const src = String(text ?? '');
  if (!bad.length) return src;
  const ws = words(src);
  const hit = new Set();
  for (const p of bad) for (let i = 0; i + p.length <= ws.length; i++) if (p.every((w, k) => sameWord(ws[i + k].w, w))) p.forEach((_, k) => hit.add(i + k));
  let out = '';
  let at = 0;
  ws.forEach((x, i) => {
    if (!hit.has(i)) return;
    out += src.slice(at, x.start) + '•'.repeat(Math.min(8, Math.max(3, x.end - x.start)));
    at = x.end;
  });
  return out + src.slice(at);
}

module.exports = { scan, badName, setExtraWords, maskWords, dropLinks, sameKey };
