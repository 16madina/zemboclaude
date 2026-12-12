import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASK_EVERY_MS, guestActions, makeAskLimit, mayPublish, readAsk, readReply, secondsLeft } from '../guestAsk';

test('menu d’un invité : couper ce qui est ouvert, demander ce qui est fermé, rendre ce qui est bloqué', () => {
  const g = { muted: false, micOn: true, camBlocked: false, camOn: true };
  assert.deepEqual(guestActions(g), ['mute', 'camOff']);
  assert.deepEqual(guestActions({ ...g, micOn: false, camOn: false }), ['askMic', 'askCam']);
  assert.deepEqual(guestActions({ muted: true, micOn: false, camBlocked: true, camOn: false }), ['unmute', 'camBack']);
});

test('demandes : seulement micro ou caméra, une réponse sans accord est un refus', () => {
  assert.equal(readAsk({ what: 'cam' }), 'cam');
  for (const bad of [null, undefined, 'cam', {}, { what: 'argent' }]) assert.equal(readAsk(bad), null);
  assert.deepEqual(readReply({ what: 'mic', ok: true }), { what: 'mic', ok: true });
  assert.deepEqual(readReply({ what: 'mic', ok: 'oui' }), { what: 'mic', ok: false });
  assert.equal(readReply({ ok: true }), null);
});

test('pas plus d’une demande toutes les 10 secondes par personne', () => {
  let t = 0;
  const may = makeAskLimit(() => t);
  assert.equal(may('a', 'cam'), true);
  assert.equal(may('a', 'cam'), false);
  assert.equal(may('a', 'mic'), true);
  assert.equal(may('b', 'cam'), true);
  t = ASK_EVERY_MS;
  assert.equal(may('a', 'cam'), true);
});

test('rien n’est envoyé avant l’accord de l’invité', () => {
  assert.equal(mayPublish('host', false), true);
  assert.equal(mayPublish('guest', false), false);
  assert.equal(mayPublish('guest', true), true);
  assert.equal(mayPublish('viewer', true), false);
});

test('place gardée une minute, même si l’app était en arrière-plan', () => {
  assert.equal(secondsLeft(0, 0), 60);
  assert.equal(secondsLeft(0, 59_001), 1);
  assert.equal(secondsLeft(0, 500_000), 0);
});
