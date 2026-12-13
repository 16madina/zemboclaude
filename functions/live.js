// Règles communes des lives, sans accès à la base ni au réseau : faciles à vérifier par des tests (test/live.test.js).

const LIVE_FORMATS = ['table', 'slam', 'openmic', 'lettres', 'motdor', 'champions', 'karaoke', 'live'];
const MIN_AGE = 18;

/** « format-identifiant de l'hôte » → { format, owner } ; null si ce n'est pas une salle de Zembo */
function parseRoom(room) {
  const m = /^([a-z]{3,12})-([A-Za-z0-9]{6,50})$/.exec(String(room || ''));
  return m && LIVE_FORMATS.includes(m[1]) ? { format: m[1], owner: m[2] } : null;
}

/** 18 ans révolus aujourd'hui pour une date « AAAA-MM-JJ » (date absente ou fausse : non) */
function isAdult(iso, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m || Number(m[1]) < 1900) return false;
  const limit = `${now.getUTCFullYear() - MIN_AGE}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  return iso <= limit;
}

/** Une séance = un live précis. L'identifiant vient de la date de création posée par la base : le même à chaque appel */
const sessionId = (room, createdMs) => `${room}_${createdMs}`;

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);

/** La carte d'un live dans la liste de l'accueil (feeds/lives) : le strict nécessaire */
function liveCard(room, d) {
  return {
    room,
    uid: String(d.uid || ''),
    format: String(d.format || ''),
    title: String(d.title || ''),
    pseudo: String(d.pseudo || ''),
    name: String(d.name || ''),
    category: String(d.category || ''),
    mode: d.mode === 'audio' ? 'audio' : 'video',
    ...(d.cover ? { cover: String(d.cover) } : {}),
    // déjà en live à deux : on ne peut pas l'inviter
    busy: !!d.duo,
    audience: d.audience === 'followers' ? 'followers' : 'all',
    comments: ['followers', 'none'].includes(d.comments) ? d.comments : 'all',
    viewers: Math.max(0, Number(d.viewers) || 0),
    startedAt: ms(d.startedAt),
  };
}

/**
 * Ce qu'une personne sur scène peut envoyer, d'après ce que l'hôte a coupé (micro, caméra).
 * `uid` vide : l'hôte. Salon audio (`audioOnly`) : jamais de caméra.
 * Pour LiveKit, une liste vide veut dire « tout est permis » : si les deux sont coupés, c'est canPublish qui devient faux.
 */
function stageRights(uid, live, S, audioOnly = false) {
  const off = (l) => Array.isArray(l) && l.includes(uid);
  const sources = [...(audioOnly || off(live.camOff) ? [] : [S.CAMERA]), ...(off(live.muted) ? [] : [S.MICROPHONE])];
  // l'hôte seulement : partager son écran
  if (!uid && !audioOnly) sources.push(S.SCREEN_SHARE, S.SCREEN_SHARE_AUDIO);
  return { canPublish: sources.length > 0, canPublishSources: sources };
}

/** Une erreur venue d'un téléphone : on retire ce qui pourrait identifier quelqu'un ou ouvrir un accès */
function cleanError(text, max) {
  return String(text || '')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[jeton]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/([?&](?:token|access_token|key|auth)=)[^&\s)]+/gi, '$1[…]')
    .replace(/\b[A-Za-z0-9]{28}\b/g, '[compte]')
    .slice(0, max);
}

/**
 * Anti-spam du chat d'un live, en un seul passage. `d` : ce qu'on sait déjà de la personne ; `key` : son message simplifié
 * (« ~ » devant : des émojis) ; `free` : l'hôte et ses modérateurs, libres de se répéter ; `slow` : mode lent, en secondes.
 * - 12 messages en 20 secondes au plus ;
 * - le même message : 2 fois par minute (6 pour des émojis ou un mot très court) ;
 * - au 4e message refusé en 10 minutes : sourdine (`lock`).
 */
function chatGuard(d, key, now, free = false, slow = 0) {
  // mode lent : trop tôt depuis son dernier message. Refusé sans compter comme du spam (petite marge pour le réseau)
  if (slow && !free && d.okAt && now - d.okAt < slow * 1000 - 800) return { ok: false, lock: false, slow: true, next: d };
  const fresh = d.since && now - d.since < 20_000;
  const n = (fresh ? d.n || 0 : 0) + 1;
  const last = (Array.isArray(d.last) ? d.last : []).filter((x) => now - x.t < 60_000).slice(-11);
  const same = last.filter((x) => x.k === key).length;
  const ok = n <= 12 && (free || same < (key.length >= 4 && key[0] !== '~' ? 2 : 6));
  const badFresh = d.badSince && now - d.badSince < 600_000;
  const bad = (badFresh ? d.bad || 0 : 0) + (ok ? 0 : 1);
  const lock = !ok && !free && bad >= 4;
  return {
    ok,
    lock,
    next: { n, since: fresh ? d.since : now, last: [...last, { k: key.slice(0, 80), t: now }], bad: lock ? 0 : bad, badSince: bad && !lock ? (badFresh ? d.badSince : now) : 0, okAt: ok ? now : d.okAt || 0 },
  };
}

module.exports = { chatGuard, LIVE_FORMATS, parseRoom, isAdult, sessionId, liveCard, stageRights, cleanError };
