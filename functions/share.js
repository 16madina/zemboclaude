// Partage : outils simples (sans Firestore) pour les fonctions postShared, postViewed et sharePage.
// - vérification des identifiants reçus (publication, salle de live, façon de partager)
// - le jour UTC « AAAA-MM-JJ » (une vue comptée par personne, par publication et par jour)
// - la page web d'un lien partagé (https://zembo-claude.web.app/v/{id} et /live/{salle}), avec les aperçus
//   WhatsApp / Facebook / X (Open Graph). Tout texte écrit par un membre est échappé avant d'entrer dans la page.

const { parseRoom } = require('./live');

const SITE = 'https://zembo-claude.web.app';
const APP_STORE = 'https://apps.apple.com/app/id6757723435';
const PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.zembo.app';
// image montrée quand la publication ou le live n'en a pas (fichier à mettre dans web/)
const SITE_IMAGE = `${SITE}/logo.png`;

/** Les façons de partager qu'on compte */
const SHARE_HOWS = ['dm', 'repost', 'whatsapp', 'facebook', 'messenger', 'telegram', 'sms', 'native', 'copy'];

/** Identifiant de publication : lettres, chiffres, _ et - seulement (jamais de « / ») */
function validPostId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id);
}

/** Salle d'un live de Zembo (« format-identifiant de l'hôte ») */
function validRoom(room) {
  return typeof room === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(room) && !!parseRoom(room);
}

/** Le jour UTC « AAAA-MM-JJ » d'un moment (en millisecondes) */
function dayKey(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Échappe un texte pour le mettre dans une page HTML (contenu ou attribut) */
function esc(s) {
  return String(s ?? '').replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);
}

/** Une adresse d'image : seulement https, sinon rien */
function httpsUrl(u) {
  return typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 1000 ? u : '';
}

/** Texte court sur une ligne (pour les aperçus) */
function oneLine(s, n) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Pseudo affichable (sans @ devant, sans caractères bizarres) */
function cleanPseudo(p) {
  return oneLine(String(p ?? '').replace(/^@+/, ''), 40);
}

const CSS = `
:root{--bg:#0A0806;--card:#15110b;--text:#f4ecd8;--dim:#b9ad92;--gold:#d4af37;--gold2:#F3D27A;--line:rgba(212,175,55,.22)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;min-height:100vh}
.wrap{max-width:480px;margin:0 auto;padding:20px 18px 40px}
.logo{display:block;font-weight:900;letter-spacing:3px;color:var(--gold);text-decoration:none;font-size:22px;text-align:center;margin:4px 0 18px}
.media{position:relative;border-radius:18px;overflow:hidden;background:var(--card);border:1px solid var(--line);width:min(100%,calc(62vh * 9 / 16));aspect-ratio:9/16;margin:0 auto}
.media img{width:100%;height:100%;object-fit:cover;display:block}
.play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:68px;height:68px;border-radius:50%;background:rgba(10,8,6,.55);border:2px solid var(--gold2);display:flex;align-items:center;justify-content:center;color:var(--gold2);font-size:28px}
.live{position:absolute;left:12px;top:12px;background:#e5383b;color:#fff;font-weight:900;font-size:12px;letter-spacing:1px;padding:4px 10px;border-radius:999px}
.empty{display:flex;align-items:center;justify-content:center;font-size:44px;color:var(--gold2)}
h1{font-size:22px;line-height:1.25;margin:18px 0 6px;text-align:center}
.by{color:var(--gold2);font-weight:800;text-align:center;margin:0 0 8px}
.cap{color:var(--text);white-space:pre-wrap;word-wrap:break-word;text-align:center;margin:0 0 18px}
.dim{color:var(--dim);text-align:center;margin:0 0 18px}
.btn{display:block;text-align:center;text-decoration:none;padding:14px 20px;border-radius:999px;font-weight:900;font-size:15px;margin:10px 0}
.gold{background:linear-gradient(135deg,var(--gold2),var(--gold));color:#1d1405}
.out{border:1px solid var(--line);color:var(--gold2);background:var(--card)}
footer{color:var(--dim);font-size:13px;text-align:center;margin-top:26px}
footer a{color:var(--dim)}
`;

/**
 * Page complète. Tous les champs sont du texte brut : ils sont échappés ici.
 * { title, description, image, url, heading, by, caption, note, media: aperçu affiché, badge: 'video'|'live'|'', open }
 */
function renderPage(p) {
  const title = oneLine(p.title, 120) || 'Zembo';
  const description = oneLine(p.description, 200) || 'Vidéos, lives et jeux en direct sur Zembo.';
  const image = httpsUrl(p.image) || SITE_IMAGE;
  const url = httpsUrl(p.url) || SITE;
  const shown = httpsUrl(p.image);
  const media = shown
    ? `<div class="media"><img src="${esc(shown)}" alt="" />${p.badge === 'video' ? '<div class="play">▶</div>' : ''}${p.badge === 'live' ? '<div class="live">EN DIRECT</div>' : ''}</div>`
    : `<div class="media empty">${p.badge === 'live' ? '●' : '▶'}</div>`;
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#0A0806" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta property="og:site_name" content="Zembo" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="fr_FR" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:image" content="${esc(image)}" />
<meta property="og:url" content="${esc(url)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(image)}" />
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<a class="logo" href="${SITE}/">ZEMBO</a>
${p.media ? media : ''}
<h1>${esc(oneLine(p.heading, 160))}</h1>
${p.by ? `<p class="by">@${esc(cleanPseudo(p.by))}</p>` : ''}
${p.caption ? `<p class="cap">${esc(String(p.caption).slice(0, 300))}</p>` : ''}
${p.note ? `<p class="dim">${esc(p.note)}</p>` : ''}
${p.open ? `<a class="btn gold" href="${esc(url)}">Ouvrir dans Zembo</a>` : ''}
<a class="btn ${p.open ? 'out' : 'gold'}" href="${APP_STORE}">Télécharger sur l’App Store</a>
<a class="btn out" href="${PLAY_STORE}">Disponible sur Google Play</a>
<footer>Zembo · pour les 18 ans et plus<br /><a href="${SITE}/privacy">Confidentialité</a> · <a href="${SITE}/terms">Conditions</a></footer>
</div>
</body>
</html>
`;
}

/** Page d'une publication. `post` absent : « Cette vidéo n'existe plus » (404) */
function postPage(id, post) {
  const url = `${SITE}/v/${id}`;
  if (!post) {
    return {
      status: 404,
      html: renderPage({ title: 'Zembo', description: 'Cette vidéo n’existe plus.', url, heading: 'Cette vidéo n’existe plus', note: 'Retrouve d’autres vidéos et des lives sur Zembo.' }),
    };
  }
  const pseudo = cleanPseudo(post.pseudo);
  const caption = String(post.caption ?? '').trim();
  const photo = post.kind === 'photo';
  const image = httpsUrl(post.thumb) || (photo ? httpsUrl(post.url) : '');
  const what = photo ? 'Une photo' : 'Une vidéo';
  return {
    status: 200,
    html: renderPage({
      title: pseudo ? `${what} de @${pseudo} sur Zembo` : `${what} sur Zembo`,
      description: caption || 'Regarde-la sur Zembo : vidéos, lives et jeux en direct.',
      image,
      url,
      heading: pseudo ? `${what} de @${pseudo}` : what,
      caption,
      media: true,
      badge: photo ? '' : 'video',
    }),
  };
}

/** Page d'un live. `air` absent : « Ce live est terminé » (200) */
function livePage(room, air) {
  const url = `${SITE}/live/${room}`;
  if (!air) {
    return {
      status: 200,
      html: renderPage({ title: 'Zembo', description: 'Ce live est terminé.', url, heading: 'Ce live est terminé', note: 'Télécharge Zembo pour ne pas rater le prochain.' }),
    };
  }
  const pseudo = cleanPseudo(air.pseudo);
  // live réservé aux abonnés : on n'affiche pas son titre ni sa couverture
  const open = air.audience !== 'followers';
  const title = open ? oneLine(air.title, 80) : '';
  const who = pseudo ? `@${pseudo}` : 'Un membre';
  return {
    status: 200,
    html: renderPage({
      title: title ? `${who} est en direct : ${title}` : `${who} est en direct sur Zembo`,
      description: open ? oneLine(air.description, 200) || 'Rejoins le live sur Zembo.' : 'Live réservé à ses abonnés sur Zembo.',
      image: open ? httpsUrl(air.cover) : '',
      url,
      heading: title ? `${who} est en direct : ${title}` : `${who} est en direct`,
      note: open ? '' : 'Ce live est réservé à ses abonnés.',
      media: true,
      badge: 'live',
    }),
  };
}

/** Lien inconnu */
function unknownPage() {
  return { status: 404, html: renderPage({ title: 'Zembo', description: 'Ce lien n’existe pas.', url: SITE, heading: 'Ce lien n’existe pas' }) };
}

module.exports = { SITE, APP_STORE, PLAY_STORE, SHARE_HOWS, validPostId, validRoom, dayKey, esc, httpsUrl, renderPage, postPage, livePage, unknownPage };
