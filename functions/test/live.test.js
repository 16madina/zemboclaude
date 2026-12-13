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
