const test = require('node:test');
const assert = require('node:assert/strict');
const { validPostId, validRoom, dayKey, esc, httpsUrl, postPage, livePage, unknownPage, SHARE_HOWS, APP_STORE, PLAY_STORE } = require('../share');

test('identifiant de publication : lettres, chiffres, _ et - seulement', () => {
  for (const ok of ['AbCdEf1234567890xyZ1', 'abc_def-12']) assert.equal(validPostId(ok), true, ok);
  for (const bad of ['', 'abc', 'a/b/c/d/e/f', '../../users', 'abc def 1234', 'x'.repeat(65), null, undefined, 12345678, 'abcdefgh<script>']) {
    assert.equal(validPostId(bad), false, String(bad));
  }
});

test('salle de live : seulement « format-identifiant »', () => {
  assert.equal(validRoom('live-abcDEF123456'), true);
  assert.equal(validRoom('table-abcDEF123456'), true);
  for (const bad of ['', 'live-', 'foo-abcdef123', 'meet-abcdef123', 'live-abc/def123', '<b>', null]) assert.equal(validRoom(bad), false, String(bad));
});

test('jour UTC « AAAA-MM-JJ »', () => {
  assert.equal(dayKey(Date.UTC(2026, 11, 14, 23, 59, 59)), '2026-12-14');
  assert.equal(dayKey(Date.UTC(2026, 11, 15, 0, 0, 0)), '2026-12-15');
  assert.match(dayKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test('échappement : rien d’un membre ne devient du HTML', () => {
  assert.equal(esc(`<script>alert("x")</script>&'`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;');
  assert.equal(esc(null), '');
  assert.equal(httpsUrl('https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg'), 'https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg');
  for (const bad of ['http://x.fr/a.jpg', 'javascript:alert(1)', 'https://x.fr/a".jpg', 'https://x.fr/<b>', '', null, 5]) assert.equal(httpsUrl(bad), '', String(bad));
});

test('façons de partager', () => {
  assert.deepEqual(SHARE_HOWS, ['dm', 'repost', 'whatsapp', 'facebook', 'messenger', 'telegram', 'sms', 'native', 'copy']);
});

test('page d’une vidéo : aperçu, auteur, légende échappée, boutons des magasins', () => {
  const evil = '<img src=x onerror=alert(1)> "salut" & co';
  const { status, html } = postPage('AbCdEf1234567890xyZ1', {
    kind: 'video',
    pseudo: 'yves<b>',
    caption: evil,
    thumb: 'https://firebasestorage.googleapis.com/v0/b/z/o/posts%2Fu%2Fthumb.jpg?alt=media',
  });
  assert.equal(status, 200);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('yves<b>'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &quot;salut&quot; &amp; co'));
  assert.ok(html.includes('@yves&lt;b&gt;'));
  assert.ok(html.includes('<meta property="og:image" content="https://firebasestorage.googleapis.com/v0/b/z/o/posts%2Fu%2Fthumb.jpg?alt=media"'));
  assert.ok(html.includes('<meta property="og:url" content="https://zembo-claude.web.app/v/AbCdEf1234567890xyZ1"'));
  assert.ok(html.includes('og:title') && html.includes('twitter:card'));
  assert.ok(html.includes(APP_STORE) && html.includes(PLAY_STORE));
  assert.ok(html.includes('Télécharger sur l’App Store') && html.includes('Disponible sur Google Play'));
});

test('page d’une vidéo sans miniature : l’image du site ; une photo : sa propre image', () => {
  const v = postPage('AbCdEf1234567890xyZ1', { kind: 'video', pseudo: 'a', caption: '', thumb: null });
  assert.ok(v.html.includes('content="https://zembo-claude.web.app/logo.png"'));
  const p = postPage('AbCdEf1234567890xyZ1', { kind: 'photo', pseudo: 'a', caption: '', url: 'https://firebasestorage.googleapis.com/p.jpg' });
  assert.ok(p.html.includes('content="https://firebasestorage.googleapis.com/p.jpg"'));
  assert.ok(p.html.includes('Une photo de @a'));
});

test('vidéo supprimée : « Cette vidéo n’existe plus » en 404', () => {
  const { status, html } = postPage('AbCdEf1234567890xyZ1', null);
  assert.equal(status, 404);
  assert.ok(html.includes('Cette vidéo n’existe plus'));
  assert.ok(html.includes(APP_STORE));
});

test('live : en direct avec son titre (échappé), ou terminé', () => {
  const on = livePage('live-abcDEF123456', { pseudo: 'mada', title: 'Ce soir <script>', audience: 'all', cover: 'https://x.fr/c.jpg' });
  assert.equal(on.status, 200);
  assert.ok(on.html.includes('@mada est en direct : Ce soir &lt;script&gt;'));
  assert.ok(!on.html.includes('<script>'));
  assert.ok(on.html.includes('content="https://x.fr/c.jpg"'));
  const fans = livePage('live-abcDEF123456', { pseudo: 'mada', title: 'Secret', audience: 'followers', cover: 'https://x.fr/c.jpg' });
  assert.ok(!fans.html.includes('Secret'));
  assert.ok(!fans.html.includes('https://x.fr/c.jpg'));
  const off = livePage('live-abcDEF123456', null);
  assert.equal(off.status, 200);
  assert.ok(off.html.includes('Ce live est terminé'));
  assert.ok(off.html.includes(PLAY_STORE));
});

test('lien inconnu : 404', () => {
  assert.equal(unknownPage().status, 404);
});
