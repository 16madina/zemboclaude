// Zembo Meet : types, listes et petits outils partagés par les écrans.
// Les profils sont de vrais membres (worldProfiles/{uid}) : il n'y a plus de profils d'exemple.

import type { DocumentData, Timestamp } from 'firebase/firestore';
import { badName } from '../lib/moderation';

export const DECOR = require('../../assets/world/hello-decor.jpg');
export const GLOBE = require('../../assets/world/globe.png');

/** Profil de découverte Zembo Meet (séparé du compte Zembo). */
export type WorldProfile = {
  username: string;
  completed: boolean;
  /** en pause : le profil n'apparaît plus dans Découvrir (les connexions restent) */
  paused: boolean;
  photos: string[];
  age: string;
  bio: string;
  answerSunday: string;
  answerRedFlag: string;
  answerEscape: string;
  gender: 'femme' | 'homme' | 'autre' | '';
  orientation: string;
  showAge: boolean;
  country: string;
  city: string;
  languages: string[];
  intentions: string[];
};

export const EMPTY_PROFILE: WorldProfile = {
  username: '',
  completed: false,
  paused: false,
  photos: [],
  age: '',
  bio: '',
  answerSunday: '',
  answerRedFlag: '',
  answerEscape: '',
  gender: '',
  orientation: '',
  showAge: true,
  country: '',
  city: '',
  languages: [],
  intentions: [],
};

/** Une personne telle qu'on l'affiche dans Zembo Meet */
export type WorldPerson = {
  id: string; // identifiant du compte
  name: string; // pseudo Zembo Meet
  age: number | null; // null si la personne cache son âge
  flag: string;
  city: string;
  country: string;
  region: Region | '';
  gender: WorldProfile['gender'];
  intent: string; // première intention, avec son icône
  intentions: string[];
  quote: string; // bio
  interests: string[]; // langues parlées
  languages: string[];
  sunday: string;
  redFlag: string;
  travel: string;
  photo: string;
  moments: string[]; // autres photos
  online: boolean;
  activeAt: number;
};

/** Photo envoyée dans le stockage de Zembo (les anciennes photos restées sur le téléphone ne comptent pas) */
export const isOnlinePhoto = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://firebasestorage.googleapis.com/');

const ms = (t: unknown) => (t as Timestamp | undefined)?.toMillis?.() ?? 0;

export function personOf(id: string, d: DocumentData): WorldPerson {
  const photos = (Array.isArray(d.photos) ? d.photos : []).filter(isOnlinePhoto);
  const intentions: string[] = Array.isArray(d.intentions) ? d.intentions : [];
  const first = INTENTIONS.find((i) => i.key === intentions[0]);
  const c = countryOf(String(d.country ?? ''));
  const activeAt = ms(d.activeAt);
  const languages: string[] = Array.isArray(d.languages) ? d.languages : [];
  return {
    id,
    name: String(d.username ?? ''),
    age: d.showAge === false ? null : ageNumber(String(d.age ?? '')),
    flag: c?.flag ?? '🌍',
    city: String(d.city ?? ''),
    country: String(d.country ?? ''),
    region: c?.region ?? '',
    gender: (d.gender ?? '') as WorldProfile['gender'],
    intent: first ? `${first.icon} ${first.label}` : '',
    intentions,
    quote: String(d.bio ?? ''),
    interests: languages.map((l) => `🗣 ${l}`),
    languages,
    sunday: String(d.answerSunday ?? ''),
    redFlag: String(d.answerRedFlag ?? ''),
    travel: String(d.answerEscape ?? ''),
    photo: photos[0] ?? '',
    moments: photos.slice(1),
    online: Date.now() - activeAt < 5 * 60_000,
    activeAt,
  };
}

/** « En ligne », « Vu·e il y a 2 h »… */
export function presence(p: WorldPerson) {
  if (p.online) return 'En ligne';
  if (!p.activeAt) return '';
  return `Actif·ve ${timeAgo(p.activeAt)}`;
}

export function timeAgo(t: number) {
  if (!t) return "à l'instant";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 30) return `il y a ${Math.floor(s / 86400)} j`;
  return 'il y a longtemps';
}

/** Heure courte pour la liste des conversations */
export function shortTime(t: number) {
  if (!t) return '';
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const days = Math.floor((now.getTime() - t) / 86400000);
  if (days < 1) return 'Hier';
  if (days < 7) return ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'][d.getDay()];
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

// pseudos réservés (la disponibilité réelle est vérifiée dans la base)
const RESERVED = /(zembo|admin|modera|support|officiel|official|staff|worldroom)/;

export function normalizeUsername(v: string) {
  return v
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 20);
}

export type UsernameState = 'empty' | 'short' | 'taken' | 'bad' | 'ok';
export function checkUsername(v: string): UsernameState {
  const u = normalizeUsername(v);
  if (!u) return 'empty';
  if (u.length < 3) return 'short';
  if (RESERVED.test(u)) return 'taken';
  if (badName(u)) return 'bad';
  return 'ok';
}

export function ageNumber(age: string): number | null {
  const n = Number.parseInt(age, 10);
  return Number.isFinite(n) && n >= 18 && n <= 99 ? n : null;
}

export const ORIENTATIONS = ['Hétérosexuel·le', 'Homosexuel·le', 'Bisexuel·le', 'Pansexuel·le', 'Autre', 'Préfère ne pas dire'];

export type Region = 'Afrique' | 'Europe' | 'Amériques' | 'Asie' | 'Moyen-Orient' | 'Océanie';
export const REGIONS: Region[] = ['Afrique', 'Europe', 'Amériques', 'Asie', 'Moyen-Orient', 'Océanie'];

export const COUNTRY_LIST: { name: string; flag: string; region: Region }[] = [
  { name: 'Sénégal', flag: '🇸🇳', region: 'Afrique' },
  { name: "Côte d'Ivoire", flag: '🇨🇮', region: 'Afrique' },
  { name: 'Guinée', flag: '🇬🇳', region: 'Afrique' },
  { name: 'Mali', flag: '🇲🇱', region: 'Afrique' },
  { name: 'Cameroun', flag: '🇨🇲', region: 'Afrique' },
  { name: 'Burkina Faso', flag: '🇧🇫', region: 'Afrique' },
  { name: 'Bénin', flag: '🇧🇯', region: 'Afrique' },
  { name: 'Togo', flag: '🇹🇬', region: 'Afrique' },
  { name: 'Niger', flag: '🇳🇪', region: 'Afrique' },
  { name: 'Gabon', flag: '🇬🇦', region: 'Afrique' },
  { name: 'Congo', flag: '🇨🇬', region: 'Afrique' },
  { name: 'RD Congo', flag: '🇨🇩', region: 'Afrique' },
  { name: 'Mauritanie', flag: '🇲🇷', region: 'Afrique' },
  { name: 'Madagascar', flag: '🇲🇬', region: 'Afrique' },
  { name: 'Maroc', flag: '🇲🇦', region: 'Afrique' },
  { name: 'Algérie', flag: '🇩🇿', region: 'Afrique' },
  { name: 'Tunisie', flag: '🇹🇳', region: 'Afrique' },
  { name: 'Nigeria', flag: '🇳🇬', region: 'Afrique' },
  { name: 'Ghana', flag: '🇬🇭', region: 'Afrique' },
  { name: 'Afrique du Sud', flag: '🇿🇦', region: 'Afrique' },
  { name: 'France', flag: '🇫🇷', region: 'Europe' },
  { name: 'Belgique', flag: '🇧🇪', region: 'Europe' },
  { name: 'Suisse', flag: '🇨🇭', region: 'Europe' },
  { name: 'Luxembourg', flag: '🇱🇺', region: 'Europe' },
  { name: 'Royaume-Uni', flag: '🇬🇧', region: 'Europe' },
  { name: 'Allemagne', flag: '🇩🇪', region: 'Europe' },
  { name: 'Espagne', flag: '🇪🇸', region: 'Europe' },
  { name: 'Italie', flag: '🇮🇹', region: 'Europe' },
  { name: 'Portugal', flag: '🇵🇹', region: 'Europe' },
  { name: 'Grèce', flag: '🇬🇷', region: 'Europe' },
  { name: 'Canada', flag: '🇨🇦', region: 'Amériques' },
  { name: 'États-Unis', flag: '🇺🇸', region: 'Amériques' },
  { name: 'Haïti', flag: '🇭🇹', region: 'Amériques' },
  { name: 'Brésil', flag: '🇧🇷', region: 'Amériques' },
  { name: 'Mexique', flag: '🇲🇽', region: 'Amériques' },
  { name: 'Guadeloupe', flag: '🇬🇵', region: 'Amériques' },
  { name: 'Martinique', flag: '🇲🇶', region: 'Amériques' },
  { name: 'Liban', flag: '🇱🇧', region: 'Moyen-Orient' },
  { name: 'Émirats arabes unis', flag: '🇦🇪', region: 'Moyen-Orient' },
  { name: 'Japon', flag: '🇯🇵', region: 'Asie' },
  { name: 'Chine', flag: '🇨🇳', region: 'Asie' },
  { name: 'Inde', flag: '🇮🇳', region: 'Asie' },
  { name: 'Australie', flag: '🇦🇺', region: 'Océanie' },
];
export const COUNTRIES = COUNTRY_LIST.map((c) => c.name);
export const countryOf = (name: string) => COUNTRY_LIST.find((c) => c.name === name);

export const LANGUAGES = ['Français', 'English', 'Español', 'Português', 'Wolof', 'Arabe', 'Deutsch', 'Lingala', 'Bambara', 'Peul'];
export const INTENTIONS = [
  { key: 'amitie', icon: '👥', label: 'Amitié' },
  { key: 'discussion', icon: '💬', label: 'Discussion' },
  { key: 'serieuse', icon: '❤️', label: 'Rencontre sérieuse' },
  { key: 'legere', icon: '⚡', label: 'Rencontre sans prise de tête' },
  { key: 'peu-importe', icon: '♾', label: 'Peu importe' },
];
export const intentionLabels = (keys: string[]) => keys.map((k) => INTENTIONS.find((i) => i.key === k)?.label).filter(Boolean) as string[];

export const ICEBREAKERS = [
  '💬 Quel endroit dans le monde rêves-tu de visiter ?',
  "💬 C'est quoi ton plus beau souvenir de voyage ?",
  '💬 Une passion que peu de gens connaissent chez toi ?',
  '💬 Si tu partais demain, tu emmènerais quoi ?',
  '💬 Ton rêve le plus fou, tu le dirais tout haut ?',
  '💬 Le plat de chez toi que tout le monde devrait goûter ?',
  '💬 La chanson que tu écoutes en boucle en ce moment ?',
];
export const randomIcebreaker = (not?: string) => {
  const pool = ICEBREAKERS.filter((q) => q !== not);
  return pool[Math.floor(Math.random() * pool.length)];
};

// ── Filtres de Découvrir ──
export type Filters = {
  gender: 'tous' | 'femme' | 'homme' | 'autre';
  age: 'tous' | '18-24' | '25-35' | '36-45' | '46+';
  zone: 'monde' | 'pays' | Region;
  language: 'toutes' | string;
  intention: 'peu-importe' | string;
};
export const DEFAULT_FILTERS: Filters = { gender: 'tous', age: 'tous', zone: 'monde', language: 'toutes', intention: 'peu-importe' };

export function matchesFilters(p: WorldPerson, f: Filters, myCountry: string) {
  if (f.gender !== 'tous' && p.gender !== f.gender) return false;
  if (f.age !== 'tous') {
    if (p.age === null) return false;
    const [lo, hi] = f.age === '46+' ? [46, 99] : f.age.split('-').map(Number);
    if (p.age < lo || p.age > hi) return false;
  }
  if (f.zone === 'pays' && p.country !== myCountry) return false;
  if (f.zone !== 'monde' && f.zone !== 'pays' && p.region !== f.zone) return false;
  if (f.language !== 'toutes' && !p.languages.includes(f.language)) return false;
  if (f.intention !== 'peu-importe' && !p.intentions.includes(f.intention) && !p.intentions.includes('peu-importe')) return false;
  return true;
}

/** Identifiant d'une paire (le même des deux côtés) */
export const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export type MatchState = 'mutual' | 'connected' | 'over' | 'blocked';
/** Hello mutuel entre deux personnes (worldMatches/{paire}), tenu par le serveur */
export type WorldMatch = {
  id: string;
  other: string;
  state: MatchState;
  createdAt: number;
  /** quand chacun a appuyé sur « Lancer la rencontre » (pour se retrouver en même temps) */
  readyMe: number;
  readyOther: number;
  decisionMe: 'connect' | 'pass' | null;
  decisionOther: boolean;
  last: { from: string; text: string; at: number } | null;
  seenMe: number;
};

/** Les deux personnes sont prêtes en même temps depuis moins de ce délai */
export const READY_MS = 90_000;
export const isFresh = (t: number) => t > 0 && Date.now() - t < READY_MS;

export function matchOf(id: string, d: DocumentData, me: string): WorldMatch {
  const users: string[] = Array.isArray(d.users) ? d.users : [];
  const other = users.find((u) => u !== me) ?? '';
  const ready = (d.ready ?? {}) as Record<string, unknown>;
  const decisions = (d.decisions ?? {}) as Record<string, string>;
  const seen = (d.seen ?? {}) as Record<string, unknown>;
  const last = d.last ? { from: String(d.last.from ?? ''), text: String(d.last.text ?? ''), at: ms(d.last.at) } : null;
  const dm = decisions[me];
  return {
    id,
    other,
    state: (d.state ?? 'mutual') as MatchState,
    createdAt: ms(d.createdAt),
    readyMe: ms(ready[me]),
    readyOther: ms(ready[other]),
    decisionMe: dm === 'connect' || dm === 'pass' ? dm : null,
    decisionOther: !!decisions[other],
    last,
    seenMe: ms(seen[me]),
  };
}

export const unreadOf = (m: WorldMatch, me: string) => !!m.last && m.last.from !== me && m.last.at > m.seenMe;
