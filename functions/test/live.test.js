const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRoom, isAdult, sessionId, liveCard, stageRights, cleanError, LIVE_FORMATS } = require('../live');

test('salle : tous les formats de Zembo sont acceptés, rien d’autre', () => {
  for (const f of LIVE_FORMATS) assert.deepEqual(parseRoom(`${f}-abcDEF123456`), { format: f, owner: 'abcDEF123456' });
  for (const bad of ['', 'abc', 'foo-abcdef123', 'live-', 'live-ab', 'live-abc-def123', 'meet-abcdef123', 'live-abcdef/123', null, undefined]) {
    assert.equal(parseRoom(bad), null, String(bad));
  }
});

test('âge : 18 ans révolus, au jour près', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  assert.equal(isAdult('2008-12-11', now), true); // 18 ans aujourd'hui
  assert.equal(isAdult('2008-12-12', now), false); // 18 ans demain
  assert.equal(isAdult('1990-01-31', now), true);
  for (const bad of ['', null, undefined, '2014-05-01', '1890-01-01', '11/12/1990', '2090-01-01']) assert.equal(isAdult(bad, now), false, String(bad));
});

test('séance : même live, même identifiant ; live relancé, identifiant différent', () => {
  assert.equal(sessionId('live-abc123', 1000), sessionId('live-abc123', 1000));
  assert.notEqual(sessionId('live-abc123', 1000), sessionId('live-abc123', 2000));
});

test('carte de la liste : le nécessaire, jamais un nombre négatif', () => {
  const c = liveCard('live-abc123', { uid: 'abc123', format: 'live', viewers: -3, description: 'secret', startedAt: { toMillis: () => 5 } });
  assert.equal(c.viewers, 0);
  assert.equal(c.startedAt, 5);
  assert.equal(c.audience, 'all');
  assert.ok(!('description' in c));
});

test('droits sur scène : micro coupé, caméra coupée, les deux', () => {
  const S = { CAMERA: 1, MICROPHONE: 2, SCREEN_SHARE: 3, SCREEN_SHARE_AUDIO: 4 };
  const r = (live) => stageRights('u', live, S);
  assert.deepEqual(r({}), { canPublish: true, canPublishSources: [1, 2] });
  assert.deepEqual(r({ muted: ['u'] }), { canPublish: true, canPublishSources: [1] });
  assert.deepEqual(r({ camOff: ['u'] }), { canPublish: true, canPublishSources: [2] });
  // liste vide = « tout » pour LiveKit : il faut retirer le droit entier
  assert.equal(r({ muted: ['u'], camOff: ['u'] }).canPublish, false);
  // salon audio : le micro seulement, même si rien n'est coupé
  assert.deepEqual(stageRights('u', {}, S, true).canPublishSources, [2]);
  // partage d'écran : l'hôte seulement, jamais dans un salon audio
  assert.deepEqual(stageRights('', {}, S).canPublishSources, [1, 2, 3, 4]);
  assert.deepEqual(stageRights('', {}, S, true).canPublishSources, [2]);
  assert.equal(stageRights('u', { muted: ['u'] }, S, true).canPublish, false);
  assert.deepEqual(r({ muted: ['autre'], camOff: ['autre'] }).canPublishSources, [1, 2]);
});

test('erreur remontée : ni jeton, ni email, ni identifiant de compte', () => {
  const t = cleanError('Echec wss://x?access_token=abcd1234&x=1 eyJhbGciOi.eyJzdWIiOi.sig_na pour awa@exemple.com wQAxVGEPo7XK02UETtqneUG2AKY2', 500);
  assert.ok(!/abcd1234|eyJ|awa@|wQAx/.test(t), t);
  assert.equal(cleanError('x'.repeat(900), 300).length, 300);
});

// ── anti-spam et liens ──
const { chatGuard } = require('../live');
const { dropLinks, maskWords, sameKey } = require('../moderation');

test('anti-spam : le même message refusé à la 3e fois, sourdine au 4e refus', () => {
  let d = {};
  let now = 1_000_000;
  const say = (text, free) => {
    now += 2500;
    const r = chatGuard(d, sameKey(text), now, free);
    d = r.next;
    return r;
  };
  assert.deepEqual(['Suivez-moi !', 'suivez moi', 'SUIVEZ MOIII'].map((t) => say(t).ok), [true, true, false]);
  assert.equal(say('Bonsoir à tous').ok, true);
  assert.deepEqual([say('suivez moi').lock, say('suivez moi').lock, say('suivez moi').lock], [false, false, true]);
  // une minute plus tard, on peut le redire
  now += 61_000;
  assert.equal(say('suivez moi').ok, true);
});

test('anti-spam : émojis plus libres, hôte libre de se répéter, 12 messages en 20 secondes', () => {
  const many = (texts, free, step = 1000) => {
    let d = {};
    return texts.map((t, i) => {
      const r = chatGuard(d, sameKey(t), 5_000_000 + i * step, free);
      d = r.next;
      return r;
    });
  };
  assert.deepEqual(many(Array(7).fill('❤️❤️')).map((r) => r.ok), [true, true, true, true, true, true, false]);
  assert.ok(many(Array(10).fill('Merci !'), true, 3000).every((r) => r.ok && !r.lock));
  const flood = many(Array.from({ length: 14 }, (_, i) => `message numéro ${'abcdefghijklmn'[i]}`));
  assert.deepEqual([flood[11].ok, flood[12].ok], [true, false]);
});

test('liens : retirés, sauf ceux de Zembo ; les phrases normales passent', () => {
  for (const t of ['va sur https://gagne-vite.xyz/abc', 'écris-moi t.me/arnaque', 'www.promo.net maintenant', 'regarde bonplan.com']) assert.equal(dropLinks(t).links, 1, t);
  assert.equal(dropLinks('clique bonplan.com/x vite').text, 'clique [lien retiré] vite');
  for (const t of ['Bonsoir.Je suis là', 'J’ai 3.5 sur 5', 'Oui...non', 'https://zembo-claude.web.app/support', 'fini.me voilà']) assert.equal(dropLinks(t).links, 0, t);
  assert.equal(dropLinks('https://zembo-claude.web.app.arnaque.com').links, 1);
});

test('mode lent : un message toutes les 10 secondes, sans compter comme du spam ; mots du créateur masqués', () => {
  let d = {};
  const at = (s, text, free) => {
    const r = chatGuard(d, sameKey(text), 9_000_000 + s * 1000, free, 10);
    d = r.next;
    return r;
  };
  assert.deepEqual([at(0, 'bonjour').ok, at(3, 'salut toi').slow, at(5, 'et alors').slow, at(10, 'me revoilà').ok], [true, true, true, true]);
  assert.equal(d.bad, 0);
  assert.equal(at(11, 'modérateur', true).ok, true);
  assert.equal(maskWords('On parle de Football ou de mon ex mari', ['football', 'ex mari']), 'On parle de •••••••• ou de mon ••• ••••');
  assert.equal(maskWords('rien à cacher', ['football']), 'rien à cacher');
});
