// Tests des parties « pures » de Zembo Karaoke : paroles, catalogue, droits, états d'une performance,
// file d'attente, battle, synchronisation, état de la salle.
// Lancer : npx tsx --test src/karaoke/__tests__/karaoke.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LyricsSynchronizationEngine, frameAt, normalizeLyrics, parseTimestamp, spreadWords, type LyricsEvent } from '../lyrics/LyricsSynchronizationEngine';
import { MockKaraokeProvider, demoDurationMs, type DemoAssets } from '../catalog/MockKaraokeProvider';
import { KaraFunProvider } from '../catalog/KaraFunProvider';
import { StingrayProvider } from '../catalog/StingrayProvider';
import { ZemboOriginalsProvider, type OriginalSong } from '../catalog/ZemboOriginalsProvider';
import { MusicCatalogService, SECTIONS, mergeSongs, type KeyValueStore } from '../catalog/MusicCatalogService';
import { KaraokeCatalogError, songKey, type KaraokeProvider } from '../catalog/KaraokeProvider';
import { checkUse, checkUses, LIVE_USES, NO_RIGHTS, pickVersion } from '../catalog/rights';
import type { ProviderGateway } from '../catalog/RemoteKaraokeProvider';
import { COUNTDOWN_MS, canTransition, countdownDigit, isLive, isOver, newPerformance, preflight, transition } from '../session/performance';
import * as Q from '../session/queue';
import { VOTE_MS, activeIndex, afterTurn, battleReady, canVote, castVote, closeVote, newBattle, setBattleSong, startBattle, tallyOf, voteSecondsLeft, type Votes } from '../session/battle';
import { BEACON_LOST_MS, CORRECTION, DriftMonitor, FollowerClock, PlaybackClock, beacon, correctionFor, heardPosition } from '../session/sync';
import * as S from '../session/session';
import { KaraokePlayer, type AudioBackend, type AudioSourceRef, type BackendEvent } from '../player/KaraokePlayer';
import type { KaraokeSong, PerformanceStatus, PlaybackInfo, SongRef, SongRights } from '../types';
import demo from '../catalog/demoSongs.json';

const ASSETS: DemoAssets = Object.fromEntries(demo.songs.map((s, i) => [s.id, { instrumental: 100 + i, ...(s.guide ? { guide: 200 + i } : {}) }]));
const mock = () => new MockKaraokeProvider(ASSETS);
const memory = (): KeyValueStore & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: async (k) => data[k] ?? null, setItem: async (k, v) => void (data[k] = v) };
};
const NOW = Date.UTC(2026, 10, 13);
const catalog = (extra: Partial<ConstructorParameters<typeof MusicCatalogService>[0]> = {}) =>
  new MusicCatalogService({ providers: [mock(), new KaraFunProvider(), new StingrayProvider()], territory: 'FR', now: () => NOW, ...extra });

const RIGHTS: SongRights = { provider: 'mock', territories: ['FR', 'CI'], playback: true, publicBroadcast: true, lyricsDisplay: true, monetization: false, recording: false, replay: false, expiresAt: null };
const ref = (id: string, title = id): SongRef => ({ key: songKey(title, 'x'), provider: 'mock', providerSongId: id, title, artist: 'x', durationMs: 30000 });
const A = { uid: 'a', pseudo: 'Awa' };
const B = { uid: 'b', pseudo: 'Ben' };
const C = { uid: 'c', pseudo: 'Chloé' };

// ───────── paroles ─────────

test('paroles : la forme du cahier des charges est acceptée telle quelle', () => {
  const l = normalizeLyrics({
    format: 'zembo',
    lines: [
      {
        lineId: 1,
        text: 'Ce soir je chante pour toi',
        startTimeMs: 12000,
        endTimeMs: 15500,
        words: [
          { text: 'Ce', startTimeMs: 12000, endTimeMs: 12300 },
          { text: 'soir', startTimeMs: 12300, endTimeMs: 12900 },
        ],
      },
    ],
  });
  assert.equal(l.lines.length, 1);
  assert.deepEqual(l.lines[0].words[1], { text: 'soir', startTimeMs: 12300, endTimeMs: 12900 });
  assert.equal(l.durationMs, 15500);
});

test('paroles : une ligne sans mots datés est répartie sur sa durée, les mots longs durent plus longtemps', () => {
  const w = spreadWords('Je chanterai', 0, 1200);
  assert.equal(w.length, 2);
  assert.equal(w[0].startTimeMs, 0);
  assert.equal(w[1].endTimeMs, 1200);
  assert.ok(w[1].endTimeMs - w[1].startTimeMs > w[0].endTimeMs - w[0].startTimeMs);
  const l = normalizeLyrics({ format: 'zembo', lines: [{ text: 'Un deux trois', startTimeMs: 1000, endTimeMs: 4000 }] });
  assert.deepEqual(l.lines[0].words.map((x) => x.text), ['Un', 'deux', 'trois']);
  assert.equal(l.lines[0].words[0].startTimeMs, 1000);
  assert.equal(l.lines[0].words[2].endTimeMs, 4000);
});

test('paroles : repères LRC', () => {
  assert.equal(parseTimestamp('01:23.45'), 83450);
  assert.equal(parseTimestamp('1:05'), 65000);
  assert.equal(parseTimestamp('00:07.5'), 7500);
  assert.equal(parseTimestamp('ar:Awa'), null);
});

test('paroles : LRC simple, lignes triées, fin d’une ligne = début de la suivante', () => {
  const l = normalizeLyrics({ format: 'lrc', text: '[ar:Awa]\n[00:20.00]Deuxième ligne\n[00:10.00]Première ligne\n[00:30.00]\n', durationMs: 40000 });
  assert.deepEqual(l.lines.map((x) => x.text), ['Première ligne', 'Deuxième ligne']);
  assert.equal(l.lines[0].endTimeMs, 20000);
  // la ligne vide à 30 s marque la fin de la deuxième
  assert.equal(l.lines[1].endTimeMs, 30000);
  assert.equal(l.durationMs, 40000);
});

test('paroles : LRC mot à mot et décalage', () => {
  const l = normalizeLyrics({ format: 'lrc', text: '[offset:500]\n[00:12.00]<00:12.00>Ce <00:12.30>soir <00:12.90>je chante\n[00:15.50]Suite' });
  const w = l.lines[0].words;
  // offset +500 : les paroles avancent de 500 ms
  assert.deepEqual(w.map((x) => [x.text, x.startTimeMs]), [['Ce', 11500], ['soir', 11800], ['je chante', 12400]]);
  assert.equal(w[0].endTimeMs, 11800);
  assert.equal(w[2].endTimeMs, 15000);
});

test('paroles : une même ligne répétée à plusieurs repères (refrain)', () => {
  const l = normalizeLyrics({ format: 'lrc', text: '[00:05.00][00:25.00]Refrain\n[00:15.00]Couplet' });
  assert.deepEqual(l.lines.map((x) => [x.text, x.startTimeMs]), [['Refrain', 5000], ['Couplet', 15000], ['Refrain', 25000]]);
});

test('paroles : texte simple réparti sur la durée', () => {
  const l = normalizeLyrics({ format: 'plain', text: 'Une ligne\n\nUne autre ligne plus longue', durationMs: 30000, startMs: 6000 });
  assert.equal(l.lines.length, 2);
  assert.equal(l.lines[0].startTimeMs, 6000);
  assert.equal(l.lines[1].endTimeMs, 30000);
  assert.ok(l.lines[1].endTimeMs - l.lines[1].startTimeMs > l.lines[0].endTimeMs - l.lines[0].startTimeMs);
});

test('paroles : les lignes ne se chevauchent pas et les mots restent dans leur ligne', () => {
  const l = normalizeLyrics({
    format: 'zembo',
    lines: [
      { text: 'a b', startTimeMs: 1000, endTimeMs: 9000, words: [{ text: 'a', startTimeMs: 500, endTimeMs: 2000 }, { text: 'b', startTimeMs: 2000, endTimeMs: 9000 }] },
      { text: 'c', startTimeMs: 5000, endTimeMs: 6000 },
    ],
  });
  assert.equal(l.lines[0].endTimeMs, 5000);
  assert.equal(l.lines[0].words[0].startTimeMs, 1000);
  assert.equal(l.lines[0].words[1].endTimeMs, 5000);
});

const SONG = normalizeLyrics({
  format: 'zembo',
  lines: [
    { text: 'Ce soir je chante', startTimeMs: 10000, endTimeMs: 14000, words: [
      { text: 'Ce', startTimeMs: 10000, endTimeMs: 11000 },
      { text: 'soir', startTimeMs: 11000, endTimeMs: 12000 },
      { text: 'je', startTimeMs: 12000, endTimeMs: 13000 },
      { text: 'chante', startTimeMs: 13000, endTimeMs: 14000 },
    ] },
    { text: 'pour toi', startTimeMs: 20000, endTimeMs: 22000 },
    { text: 'encore', startTimeMs: 22000, endTimeMs: 24000 },
  ],
  durationMs: 30000,
});

test('synchronisation : avant, pendant, entre et après les lignes', () => {
  const intro = frameAt(SONG, 4000);
  assert.equal(intro.phase, 'intro');
  assert.equal(intro.current?.text, 'Ce soir je chante');
  assert.equal(intro.wordIndex, -1);
  assert.equal(intro.msToLine, 6000);

  const mid = frameAt(SONG, 11500);
  assert.equal(mid.phase, 'singing');
  assert.equal(mid.wordIndex, 1);
  assert.equal(mid.wordProgress, 0.5);
  assert.equal(mid.lineProgress, 0.375);
  assert.equal(mid.next?.text, 'pour toi');
  assert.equal(mid.previous, null);

  const gap = frameAt(SONG, 16000);
  assert.equal(gap.phase, 'between');
  assert.equal(gap.current?.text, 'pour toi');
  assert.equal(gap.previous?.text, 'Ce soir je chante');
  assert.equal(gap.wordIndex, -1);
  assert.equal(gap.msToLine, 4000);

  const end = frameAt(SONG, 29000);
  assert.equal(end.phase, 'outro');
  assert.equal(end.current?.text, 'encore');
  assert.equal(end.wordIndex, 1);
  assert.equal(frameAt(null, 100).phase, 'empty');
});

test('synchronisation mot par mot : chaque mot s’allume exactement à son début', () => {
  const line = SONG.lines[0];
  line.words.forEach((w, i) => {
    assert.equal(frameAt(SONG, w.startTimeMs).wordIndex, i, `début de « ${w.text} »`);
    assert.equal(frameAt(SONG, w.startTimeMs - 1).wordIndex, i - 1, `juste avant « ${w.text} »`);
    assert.equal(frameAt(SONG, w.startTimeMs).wordProgress, 0);
  });
  // la position ne dépend que de la position de la musique : mêmes réponses dans n'importe quel ordre
  assert.deepEqual(frameAt(SONG, 12500), frameAt(SONG, 12500));
});

test('moteur : défilement, pause, reprise, saut et changement de chanson', () => {
  const e = new LyricsSynchronizationEngine();
  const events: LyricsEvent[] = [];
  e.on((ev) => events.push(ev));
  e.load(SONG);
  assert.ok(e.loaded);
  e.update(9000);
  e.update(10200);
  // pause : la même position redonnée plusieurs fois ne change rien
  const paused = e.update(10200);
  assert.equal(paused.wordIndex, 0);
  e.update(10400);
  // saut en avant (reprise après coupure) : recalage, et on est directement sur la bonne ligne
  const after = e.update(22500);
  assert.equal(after.current?.text, 'encore');
  // retour en arrière
  const back = e.update(11000);
  assert.equal(back.wordIndex, 1);
  assert.deepEqual(events.filter((x) => x.type === 'recalibrated').length, 2);
  assert.deepEqual(events.filter((x) => x.type === 'line').map((x) => (x as { lineIndex: number }).lineIndex), [0, 2, 0]);
  // nouvelle chanson : tout repart de zéro
  e.load(null);
  assert.equal(e.update(5000).phase, 'empty');
  assert.equal(events.filter((x) => x.type === 'song').length, 2);
});

// ───────── pistes de démonstration ─────────

test('démonstration : les paroles tombent sur les temps de la musique', async () => {
  const p = mock();
  for (const s of demo.songs) {
    const lyrics = await p.getSyncedLyrics(s.id);
    assert.ok(lyrics, s.id);
    const beat = 60000 / s.bpm;
    lyrics.lines.forEach((line, i) => {
      assert.equal(line.startTimeMs, Math.round(s.lines[i].beat * beat), `${s.id} ligne ${i + 1}`);
      assert.equal(line.words.length, s.lines[i].text.split(' ').length);
      assert.ok(line.endTimeMs <= demoDurationMs(s));
    });
    assert.equal(lyrics.durationMs, demoDurationMs(s));
    assert.ok(demoDurationMs(s) > 25000 && demoDurationMs(s) < 60000);
  }
});

// ───────── catalogue ─────────

test('catalogue : recherche par titre, artiste, genre et langue', async () => {
  const c = catalog();
  assert.deepEqual((await c.search({ text: 'abidjan' })).map((s) => s.title), ['Lumière d\'Abidjan']);
  assert.deepEqual((await c.search({ text: 'LUMIERE abidjan' })).length, 1);
  assert.deepEqual((await c.search({ artist: 'maya' })).map((s) => s.title), ['Reste encore']);
  assert.ok((await c.search({ genre: 'gospel' })).every((s) => s.genres.includes('gospel')));
  assert.deepEqual((await c.search({ language: 'en' })).map((s) => s.title), ['Golden Night']);
  // un artiste absent du catalogue de démonstration : aucun résultat (l'app propose alors « Demander une chanson »)
  assert.deepEqual(await c.search({ text: 'Dadju' }), []);
  assert.deepEqual((await c.searchArtists('k-zed')).map((a) => a.name), ['K-Zed']);
});

test('catalogue : les fournisseurs sans accès sont éteints et ne renvoient rien', async () => {
  const c = catalog();
  const st = await c.providerStatuses();
  assert.deepEqual(st.map((s) => [s.id, s.enabled, s.status.ready]), [['mock', true, true], ['karafun', false, false], ['stingray', false, false]]);
  // même allumé par erreur, un fournisseur sans passerelle serveur ne joue rien
  const k = new KaraFunProvider();
  assert.deepEqual(await k.searchSongs({ text: 'x' }), []);
  assert.equal((await k.status()).ready, false);
  assert.equal((await k.getAvailability('1', 'FR')).available, false);
  await assert.rejects(() => k.getPlaybackInfo('1', { territory: 'FR', uses: LIVE_USES }), KaraokeCatalogError);
  await assert.rejects(() => new StingrayProvider().getPlaybackInfo('1', { territory: 'FR', uses: LIVE_USES }), /pas encore ouvert/);
});

test('catalogue : un fournisseur sous contrat passe par le serveur Zembo (passerelle), jamais en direct', async () => {
  const calls: string[] = [];
  const song: KaraokeSong = { key: songKey('Titre', 'Artiste'), title: 'Titre', artist: 'Artiste', genres: ['pop'], language: 'fr', coverUrl: null, versions: [{ provider: 'karafun', providerSongId: 'k1', durationMs: 1000, tracks: ['instrumental'], hasSyncedLyrics: true, rights: { ...RIGHTS, provider: 'karafun' } }] };
  const gateway: ProviderGateway = {
    call: async <T,>(provider: string, op: string) => {
      calls.push(`${provider}:${op}`);
      if (op === 'searchSongs') return [song] as T;
      if (op === 'status') return { ready: true } as T;
      throw new Error('panne');
    },
  };
  const k = new KaraFunProvider(gateway);
  assert.deepEqual(await k.searchSongs({ text: 'titre' }), [song]);
  assert.equal((await k.status()).ready, true);
  await assert.rejects(() => k.getRights('k1'), /ne répond pas/);
  assert.deepEqual(calls, ['karafun:searchSongs', 'karafun:status', 'karafun:getRights']);
});

test('catalogue : les doublons sont fusionnés en gardant chaque version', () => {
  const v = (provider: 'karafun' | 'stingray', id: string) => ({ provider, providerSongId: id, durationMs: 200000, tracks: ['instrumental' as const], hasSyncedLyrics: true, rights: { ...RIGHTS, provider } });
  const a: KaraokeSong = { key: songKey('Ma Chanson (Karaoke Version)', 'Artiste feat. Autre'), title: 'Ma Chanson', artist: 'Artiste', genres: ['pop'], language: 'fr', coverUrl: null, popularity: 40, versions: [v('karafun', 'k1')] };
  const b: KaraokeSong = { key: songKey('Ma chanson', 'ARTISTE'), title: 'Ma chanson', artist: 'Artiste', genres: ['rnb'], language: 'fr', coverUrl: 'https://exemple/c.jpg', popularity: 70, versions: [v('stingray', 's9')] };
  assert.equal(a.key, b.key);
  const merged = mergeSongs([[a], [b, b]]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].versions.map((x) => x.provider), ['karafun', 'stingray']);
  assert.deepEqual(merged[0].genres, ['pop', 'rnb']);
  assert.equal(merged[0].coverUrl, 'https://exemple/c.jpg');
  assert.equal(merged[0].popularity, 70);
  // les fiches d'origine ne sont pas modifiées
  assert.equal(a.versions.length, 1);
});

test('catalogue : sections', async () => {
  const c = catalog();
  assert.equal(SECTIONS.length, 11);
  const titles = async (id: Parameters<typeof c.section>[0]) => (await c.section(id)).map((s) => s.title);
  assert.equal((await titles('trending'))[0], 'Lumière d\'Abidjan');
  assert.deepEqual(await titles('new'), ['Lumière d\'Abidjan', 'Dis-leur', 'Reste encore']);
  assert.deepEqual(await titles('afrobeats'), ['Lumière d\'Abidjan']);
  assert.deepEqual(await titles('rnb'), ['Reste encore']);
  assert.deepEqual(await titles('african'), ['Lumière d\'Abidjan']);
  assert.deepEqual(await titles('gospel'), ['Plus haut']);
  assert.deepEqual(await titles('rap'), ['Dis-leur']);
  assert.deepEqual(await titles('classics'), ['Le chemin du retour', 'Golden Night']);
  assert.ok((await titles('french')).includes('Le chemin du retour'));
  assert.ok(!(await titles('french')).includes('Golden Night'));
  assert.deepEqual(await titles('favorites'), []);
});

test('droits : tout ce qui n’est pas autorisé est bloqué', () => {
  assert.equal(checkUse(RIGHTS, 'publicBroadcast', 'FR', NOW).available, true);
  assert.equal(checkUse(RIGHTS, 'publicBroadcast', 'ci', NOW).available, true);
  const us = checkUse(RIGHTS, 'publicBroadcast', 'US', NOW);
  assert.deepEqual([us.available, !us.available && us.reason], [false, 'territory']);
  // pays inconnu : pas supposé autorisé, sauf droits mondiaux
  assert.equal(checkUse(RIGHTS, 'playback', '??', NOW).available, false);
  assert.equal(checkUse({ ...RIGHTS, territories: ['*'] }, 'playback', '??', NOW).available, true);
  const rec = checkUse(RIGHTS, 'recording', 'FR', NOW);
  assert.deepEqual([rec.available, !rec.available && rec.reason], [false, 'not-licensed']);
  assert.equal(checkUse(RIGHTS, 'replay', 'FR', NOW).available, false);
  const old = checkUse({ ...RIGHTS, expiresAt: NOW - 1 }, 'playback', 'FR', NOW);
  assert.deepEqual([old.available, !old.available && old.reason], [false, 'expired']);
  assert.equal(checkUse({ ...RIGHTS, expiresAt: NOW + 1 }, 'playback', 'FR', NOW).available, true);
  assert.equal(checkUse(null, 'playback', 'FR', NOW).available, false);
  assert.equal(checkUses(NO_RIGHTS('karafun'), LIVE_USES, 'FR', NOW).available, false);
  assert.equal(checkUses(RIGHTS, [...LIVE_USES, 'monetization'], 'FR', NOW).available, false);
});

test('droits : la première version autorisée est choisie, sinon la raison du blocage', () => {
  const v = (provider: 'karafun' | 'stingray', territories: string[]) => ({ provider, providerSongId: provider, durationMs: 1, tracks: ['instrumental' as const], hasSyncedLyrics: true, rights: { ...RIGHTS, provider, territories } });
  const versions = [v('karafun', ['US']), v('stingray', ['FR'])];
  assert.equal(pickVersion(versions, LIVE_USES, 'FR', NOW).version?.provider, 'stingray');
  assert.equal(pickVersion(versions, LIVE_USES, 'US', NOW).version?.provider, 'karafun');
  const none = pickVersion(versions, LIVE_USES, 'SN', NOW);
  assert.equal(none.version, null);
  assert.equal(!none.availability.available && none.availability.reason, 'territory');
  // fournisseur éteint : sa version ne compte pas
  const off = pickVersion(versions, LIVE_USES, 'US', NOW, (x) => x.provider !== 'karafun');
  assert.equal(off.version, null);
});

test('catalogue : préparer une chanson vérifie les droits avant la lecture', async () => {
  const c = catalog();
  const [song] = await c.search({ text: 'abidjan' });
  assert.equal(c.availability(song).available, true);
  const r = c.select(song);
  assert.equal(r.provider, 'mock');
  const ready = await c.prepare(r, { room: 'karaoke-h', performanceId: 'p1' });
  assert.equal(ready.playback.instrumental, ASSETS['lumiere-abidjan'].instrumental);
  assert.equal(ready.playback.guideVocal, ASSETS['lumiere-abidjan'].guide);
  assert.equal(ready.playback.cacheAllowed, false);
  assert.equal(ready.lyrics?.lines.length, 7);
  // l'enregistrement n'est pas autorisé : la préparation est refusée
  await assert.rejects(() => c.prepare(r, { uses: [...LIVE_USES, 'recording'] }), (e: unknown) => e instanceof KaraokeCatalogError && e.code === 'not-licensed');
  // fournisseur éteint : refusé aussi
  await assert.rejects(() => c.prepare({ ...r, provider: 'karafun' }), (e: unknown) => e instanceof KaraokeCatalogError && e.code === 'provider-off');
  await assert.rejects(() => c.prepare({ ...r, providerSongId: 'inconnue' }), KaraokeCatalogError);
});

test('catalogue : Zembo Originals passe par le même moteur (droits par pays, paroles LRC, chanson désactivée)', async () => {
  const base: OriginalSong = {
    id: 'o1', title: 'Terre rouge', artist: 'Sita', genres: ['musique-africaine'], language: 'fr', coverUrl: null, durationMs: 60000,
    instrumentalUrl: 'https://stockage/o1.m4a', guideVocalUrl: null, lyricsLrc: '[00:05.00]Terre rouge\n[00:09.00]sous mes pas',
    rights: { territories: ['CI', 'SN'], playback: true, publicBroadcast: true, lyricsDisplay: false, monetization: true, recording: false, replay: false, expiresAt: null },
    active: true,
  };
  const provider = new ZemboOriginalsProvider({ list: async () => [base, { ...base, id: 'o2', title: 'Cachée', active: false }] });
  const ci = new MusicCatalogService({ providers: [mock(), provider], territory: 'CI', now: () => NOW });
  const fr = new MusicCatalogService({ providers: [mock(), provider], territory: 'FR', now: () => NOW });
  const [song] = await ci.search({ text: 'terre rouge' });
  assert.equal(song.versions[0].provider, 'zembo-originals');
  assert.deepEqual(await ci.search({ text: 'cachée' }), []);
  // les paroles ne sont pas autorisées à l'affichage : la chanson n'est pas proposée en live avec paroles…
  assert.equal(ci.availability(song).available, false);
  // … mais elle peut être jouée sans paroles
  assert.equal(ci.availability(song, ['playback', 'publicBroadcast']).available, true);
  const ready = await ci.prepare(ci.select(song, ['playback', 'publicBroadcast']), { uses: ['playback', 'publicBroadcast'] });
  assert.deepEqual(ready.playback.instrumental, { uri: 'https://stockage/o1.m4a' });
  assert.equal(ready.lyrics, null);
  // hors des pays autorisés : bloquée
  const blocked = fr.availability(song, ['playback', 'publicBroadcast']);
  assert.equal(!blocked.available && blocked.reason, 'territory');
  assert.equal((await provider.getSyncedLyrics('o1'))?.lines.length, 2);
});

test('catalogue : favoris, dernières chansons, demande de chanson', async () => {
  const store = memory();
  const asked: { title: string; artist: string }[] = [];
  const c = catalog({ store, userKey: 'u1', onSongRequest: async (r) => void asked.push(r) });
  const all = await c.browse();
  assert.equal(await c.toggleFavorite(all[0]), true);
  assert.equal(await c.isFavorite(all[0].key), true);
  assert.deepEqual((await c.section('favorites')).map((s) => s.key), [all[0].key]);
  assert.equal(await c.toggleFavorite(all[0]), false);
  assert.deepEqual(await c.favorites(), []);
  await c.addRecent(all[1]);
  await c.addRecent(all[2]);
  await c.addRecent(all[1]);
  assert.deepEqual((await c.recents()).map((s) => s.key), [all[1].key, all[2].key]);
  // un autre membre sur le même téléphone a ses propres listes
  assert.deepEqual(await catalog({ store, userKey: 'u2' }).recents(), []);
  await c.requestSong({ title: '  Une chanson absente ', artist: 'Quelqu’un' });
  assert.deepEqual(asked, [{ title: 'Une chanson absente', artist: 'Quelqu’un' }]);
  await assert.rejects(() => c.requestSong({ title: ' ', artist: '' }), KaraokeCatalogError);
  await assert.rejects(() => catalog().requestSong({ title: 'x', artist: '' }), /pas encore ouvertes/);
});

test('catalogue : un fournisseur en panne n’empêche pas les autres de répondre', async () => {
  const broken = { ...mock(), id: 'zembo-originals', label: 'x', searchSongs: async () => { throw new Error('panne'); }, searchArtists: async () => { throw new Error('panne'); } } as unknown as KaraokeProvider;
  const c = new MusicCatalogService({ providers: [broken, mock()], territory: 'FR', now: () => NOW });
  assert.equal((await c.search({})).length, demo.songs.length);
});

// ───────── états d'une performance ─────────

test('performance : enchaînement normal et passages interdits', () => {
  let p = newPerformance('p1', A, ref('s1'));
  assert.equal(p.status, 'WAITING');
  for (const to of ['LOADING', 'READY', 'COUNTDOWN', 'PLAYING', 'PAUSED', 'PLAYING', 'COMPLETED'] as PerformanceStatus[]) {
    const n = transition(p, to);
    assert.equal(n.status, to);
    p = n;
  }
  assert.ok(isOver(p.status));
  // une performance terminée ne revient pas en arrière
  assert.equal(transition(p, 'PLAYING'), p);
  assert.equal(canTransition('WAITING', 'PLAYING'), false);
  assert.equal(canTransition('LOADING', 'COUNTDOWN'), false);
  assert.equal(canTransition('PAUSED', 'COMPLETED'), true);
  assert.ok(isLive('COUNTDOWN') && isLive('PAUSED') && !isLive('READY'));
  const all: PerformanceStatus[] = ['WAITING', 'LOADING', 'READY', 'COUNTDOWN', 'PLAYING', 'PAUSED'];
  all.forEach((s) => assert.ok(canTransition(s, 'CANCELLED'), s));
});

test('performance : erreur puis nouvel essai', () => {
  let p = transition(newPerformance('p1', A, ref('s1')), 'LOADING');
  p = transition(p, 'ERROR', { error: 'Réseau coupé' });
  assert.deepEqual([p.status, p.error], ['ERROR', 'Réseau coupé']);
  p = transition(p, 'LOADING');
  assert.deepEqual([p.status, p.error], ['LOADING', null]);
  assert.equal(transition(transition(p, 'READY'), 'ERROR').error, 'Un problème est survenu.');
});

test('performance : vérifications avant le décompte, et décompte de trois secondes', () => {
  const ok = { availability: { available: true as const }, micGranted: true, audioLoaded: true, lyricsLoaded: true, streamReady: true };
  assert.deepEqual(preflight(ok), { ok: true });
  assert.deepEqual(preflight({ ...ok, availability: { available: false, reason: 'territory', message: 'Pas ici.' } }), { ok: false, message: 'Pas ici.' });
  assert.equal(preflight({ ...ok, micGranted: false }).ok, false);
  assert.equal(preflight({ ...ok, audioLoaded: false }).ok, false);
  assert.equal(preflight({ ...ok, streamReady: false }).ok, false);
  assert.equal(COUNTDOWN_MS, 3000);
  assert.deepEqual([-3000, -2001, -2000, -1, 0, 500, -9000].map(countdownDigit), [3, 3, 2, 1, null, null, null]);
});

// ───────── file d'attente ─────────

test('file : demander, accepter, refuser, se retirer', () => {
  let q = Q.ask([], A, ref('s1'), 1);
  q = Q.ask(q, B, ref('s2'), 2);
  q = Q.ask(q, A, ref('s3'), 3); // A change de chanson : pas de doublon
  assert.deepEqual(q.map((e) => [e.uid, e.status, e.song?.providerSongId]), [['a', 'requested', 's3'], ['b', 'requested', 's2']]);
  assert.equal(Q.pending(q).length, 2);
  q = Q.accept(q, 'b');
  assert.deepEqual(q.map((e) => [e.uid, e.status]), [['b', 'accepted'], ['a', 'requested']]);
  assert.equal(Q.positionOf(q, 'b'), 1);
  assert.equal(Q.positionOf(q, 'a'), 0);
  q = Q.remove(q, 'a'); // refus de l'hôte
  assert.deepEqual(q.map((e) => e.uid), ['b']);
  assert.equal(Q.accept(q, 'zzz'), q);
});

test('file : réorganiser, inviter directement, appeler le prochain, confirmer, monter', () => {
  let q = Q.ask(Q.ask(Q.ask([], A, ref('s1'), 1), B, ref('s2'), 2), C, ref('s3'), 3);
  q = Q.accept(Q.accept(q, 'a'), 'b');
  q = Q.move(q, 'b', -1);
  assert.deepEqual(q.map((e) => e.uid), ['b', 'a', 'c']);
  // on ne fait pas passer une demande non acceptée devant la file
  assert.equal(Q.move(q, 'c', -1), q);
  assert.equal(Q.move(q, 'b', -1), q);
  // invitation directe : la personne entre dans la file et doit choisir sa chanson
  q = Q.invite(q, { uid: 'd', pseudo: 'Dia' }, 4);
  assert.deepEqual(q.map((e) => [e.uid, e.status]), [['b', 'accepted'], ['a', 'accepted'], ['d', 'invited'], ['c', 'requested']]);
  assert.equal(Q.toStage(q, 'd').entry, null);
  q = Q.chooseSong(q, 'd', ref('s4'));
  assert.equal(q.find((e) => e.uid === 'd')?.status, 'accepted');
  // inviter quelqu'un qui avait demandé = accepter sa demande
  assert.equal(Q.invite(q, C, 5).find((e) => e.uid === 'c')?.status, 'accepted');
  const called = Q.callNext(q);
  assert.equal(called.called?.uid, 'b');
  q = called.queue;
  assert.equal(q[0].status, 'next');
  q = Q.confirmReady(q, 'b');
  assert.equal(q[0].status, 'ready');
  assert.equal(Q.confirmReady(q, 'a'), q); // pas appelé : rien ne change
  // l'hôte appelle quelqu'un d'autre : une seule personne appelée à la fois
  q = Q.callNext(q, 'a').queue;
  assert.deepEqual(q.map((e) => [e.uid, e.status]).slice(0, 2), [['b', 'accepted'], ['a', 'next']]);
  const up = Q.toStage(q, 'a');
  assert.equal(up.entry?.song?.providerSongId, 's1');
  assert.deepEqual(up.queue.map((e) => e.uid), ['b', 'd', 'c']);
  assert.equal(Q.toStage(up.queue, 'c').entry, null); // demande pas encore acceptée
  assert.equal(Q.callNext([]).called, null);
});

test('file : qui peut demander à chanter', () => {
  assert.equal(Q.canAsk('all', { isFollower: false, invited: false }), true);
  assert.equal(Q.canAsk('followers', { isFollower: false, invited: false }), false);
  assert.equal(Q.canAsk('followers', { isFollower: true, invited: false }), true);
  assert.equal(Q.canAsk('invite', { isFollower: true, invited: false }), false);
  assert.equal(Q.canAsk('invite', { isFollower: false, invited: true }), true);
  let q: ReturnType<typeof Q.ask> = [];
  for (let i = 0; i < 40; i++) q = Q.ask(q, { uid: `u${i}`, pseudo: 'x' }, ref('s'), i);
  assert.equal(q.length, Q.QUEUE_MAX);
});

// ───────── battle ─────────

test('battle : deux passages, vote du public, gagnant', () => {
  let b = newBattle('b1', A, B);
  assert.equal(battleReady(b), false);
  assert.equal(startBattle(b), b);
  b = setBattleSong(b, 'a', ref('s1'));
  b = setBattleSong(b, 'zzz', ref('s9'));
  b = setBattleSong(b, 'b', ref('s2'));
  assert.equal(battleReady(b), true);
  b = startBattle(b);
  assert.deepEqual([b.phase, activeIndex(b)], ['first', 0]);
  assert.equal(setBattleSong(b, 'a', ref('s7')), b); // plus de changement une fois lancée
  b = afterTurn(b, 1000);
  assert.deepEqual([b.phase, activeIndex(b)], ['second', 1]);
  b = afterTurn(b, 2000);
  assert.deepEqual([b.phase, activeIndex(b), b.voteEndsAtMs], ['voting', null, 2000 + VOTE_MS]);
  assert.equal(voteSecondsLeft(b, 2000), 30);

  let votes: Votes = {};
  votes = castVote(votes, b, 'v1', 0, 3000);
  votes = castVote(votes, b, 'v2', 1, 3000);
  votes = castVote(votes, b, 'v3', 1, 3000);
  votes = castVote(votes, b, 'v1', 1, 4000); // v1 change d'avis : toujours une seule voix
  votes = castVote(votes, b, 'a', 0, 4000); // un chanteur ne vote pas
  votes = castVote(votes, b, 'v4', 0, 2000 + VOTE_MS + 1); // trop tard
  votes = castVote(votes, b, '', 0, 3000);
  assert.deepEqual(tallyOf(votes), [0, 3]);
  assert.equal(canVote(b, 'b', 3000), false);
  const done = closeVote(b, votes);
  assert.deepEqual([done.phase, done.winner, done.tally], ['result', 1, [0, 3]]);
  assert.equal(castVote(votes, done, 'v9', 0, 3000), votes); // vote fermé
  assert.equal(closeVote(b, { x: 0, y: 1 }).winner, 'tie');
  assert.equal(closeVote(b, {}).winner, 'tie');
});

// ───────── synchronisation chanteur / spectateurs ─────────

test('synchro : la position entendue tient compte du réseau et des écouteurs du chanteur', () => {
  const lag = { voiceLagMs: 180, singerOutputLatencyMs: 120 };
  const p = beacon(10000, true, 1, 5, 999_999);
  // 400 ms après réception : 10000 + 400 − 180 − 120
  assert.equal(heardPosition(p, 5000, 5400, lag), 10100);
  // l'horloge du chanteur (atMs) n'entre jamais dans le calcul
  assert.equal(heardPosition({ ...p, atMs: 1 }, 5000, 5400, lag), 10100);
  // en pause : la position ne bouge plus
  assert.equal(heardPosition(beacon(10000, false, 1, 6, 0), 5000, 9000, lag), 9700);
  // pendant le décompte la position est négative
  assert.equal(heardPosition(beacon(-3000, true, 1, 1, 0), 0, 1000, { voiceLagMs: 0, singerOutputLatencyMs: 0 }), -2000);
  assert.equal(heardPosition(p, 5000, 500_000, lag, 30000), 30000);
});

test('synchro : arrivée en cours de chanson, repères dans le désordre, coupure et reprise', () => {
  const lag = { voiceLagMs: 200, singerOutputLatencyMs: 0 };
  const f = new FollowerClock();
  f.reset('p1');
  assert.equal(f.position(1000, lag), null);
  // le spectateur arrive alors que la chanson est à 47 s : le premier repère suffit, pas de retour au début
  assert.equal(f.accept(beacon(47000, true, 1, 40, 0), 1000), true);
  assert.equal(f.position(1500, lag), 47300);
  // un repère plus ancien arrivé en retard est ignoré
  assert.equal(f.accept(beacon(46000, true, 1, 39, 0), 1600), false);
  assert.equal(f.position(1600, lag), 47400);
  // coupure : la position s'arrête au lieu d'inventer la suite
  assert.equal(f.lost(1000 + BEACON_LOST_MS + 1), true);
  assert.equal(f.position(60_000, lag), 47000 + BEACON_LOST_MS - 200);
  // reprise : le repère suivant recale tout
  f.accept(beacon(70000, true, 1, 60, 0), 61_000);
  assert.equal(f.lost(61_100), false);
  assert.equal(f.position(61_100, lag), 69900);
  // pause du chanteur
  f.accept(beacon(71000, false, 1, 61, 0), 62_000);
  assert.equal(f.playing, false);
  assert.equal(f.position(70_000, lag), 70800);
  // nouvelle performance : les anciens repères ne comptent plus
  f.reset('p2');
  assert.equal(f.hasPoint, false);
  assert.equal(f.accept(beacon(0, true, 1, 1, 0), 80_000), true);
});

test('synchro : petite dérive rattrapée par la vitesse, gros écart par un saut', () => {
  assert.deepEqual(correctionFor(10, 5000, false), { kind: 'hold' });
  assert.deepEqual(correctionFor(-30, 5000, false), { kind: 'hold' });
  assert.deepEqual(correctionFor(120, 5000, false), { kind: 'rate', rate: 1 - CORRECTION.nudge });
  assert.deepEqual(correctionFor(-120, 5000, false), { kind: 'rate', rate: 1 + CORRECTION.nudge });
  // le rattrapage continue jusqu'à un écart vraiment petit, puis la vitesse revient à la normale
  assert.deepEqual(correctionFor(30, 5000, true), { kind: 'rate', rate: 1 - CORRECTION.nudge });
  assert.deepEqual(correctionFor(8, 5000, true), { kind: 'rate', rate: 1 });
  assert.deepEqual(correctionFor(900, 5000, false), { kind: 'seek', toMs: 5000 });
  assert.deepEqual(correctionFor(-47000, -200, false), { kind: 'seek', toMs: 0 });

  // simulation : un lecteur en retard de 200 ms rattrape en quelques secondes sans saut
  let local = 9800;
  let target = 10000;
  let nudging = false;
  const m = new DriftMonitor();
  for (let i = 0; i < 100; i++) {
    const c = correctionFor(local - target, target, nudging);
    m.push(local - target);
    m.count(c);
    const rate = c.kind === 'rate' ? c.rate : 1;
    nudging = c.kind === 'rate' && c.rate !== 1;
    local += 100 * rate;
    target += 100;
  }
  assert.ok(Math.abs(local - target) <= CORRECTION.okMs, `écart final ${local - target} ms`);
  assert.equal(m.seeks, 0);
  assert.ok(m.nudges > 0 && m.maxMs === 200 && m.averageMs < 120);
});

test('synchro : l’horloge du lecteur avance entre deux mesures et se recale à chaque mesure', () => {
  const c = new PlaybackClock();
  c.sample(5000, 1000, true);
  assert.equal(c.positionAt(1250), 5250);
  // mesure suivante un peu en retard : l'affichage ne recule pas (pas de tremblement)
  c.sample(5230, 1260, true);
  assert.equal(c.positionAt(1260), 5250);
  assert.equal(c.positionAt(1400), 5370);
  // pause : la position est figée
  c.sample(5400, 1500, false);
  assert.equal(c.positionAt(9000), 5400);
  // saut en arrière (changement de position) : suivi tout de suite
  c.sample(1000, 9100, true);
  assert.equal(c.positionAt(9100), 1000);
  c.sample(29900, 10_000, true, 1);
  assert.equal(c.positionAt(11_000, 30000), 30000);
});

// ───────── état de la salle ─────────

test('salle : Karaoké Party, deux chanteurs à tour de rôle', () => {
  let s = S.newSession('karaoke-h', 'h', { mode: 'party', join: 'all' });
  s = S.askToSing(s, A, ref('s1'), 1);
  s = S.askToSing(s, B, ref('s2'), 2);
  s = S.acceptRequest(S.acceptRequest(s, 'a'), 'b');
  s = S.callNext(s);
  s = S.confirmReady(s, 'a');
  assert.equal(s.queue[0].status, 'ready');
  s = S.startNextFromQueue(s, 'p1');
  assert.deepEqual([s.performance?.singer.uid, s.performance?.status, s.queue.map((e) => e.uid)], ['a', 'LOADING', ['b']]);
  assert.equal(S.activeSingerUid(s), 'a');
  assert.deepEqual(S.onStageUids(s), ['a']);
  // la scène est prise : personne d'autre ne peut monter
  assert.equal(S.startNextFromQueue(s, 'p2'), s);
  s = S.setPerformanceStatus(s, 'p1', 'READY');
  s = S.setPerformanceStatus(s, 'p1', 'COUNTDOWN', { startAtMs: 5000 });
  s = S.setPerformanceStatus(s, 'p1', 'PLAYING');
  // un message en retard d'une autre performance est ignoré
  assert.equal(S.setPerformanceStatus(s, 'vieux', 'PAUSED'), s);
  s = S.withSyncPoint(s, beacon(12000, true, 1, 12, 0));
  assert.equal(S.withSyncPoint(s, beacon(9000, true, 1, 3, 0)), s);
  s = S.addApplause(S.addApplause(s, 3), 1, 1);
  // changer de chanson pendant la musique : refusé
  assert.equal(S.changeSong(s, 'p1', ref('s9')), s);
  s = S.finishPerformance(s, 'p1', 'COMPLETED', 31000, 9000);
  assert.equal(s.performance, null);
  assert.deepEqual([s.last?.status, s.last?.applause, s.last?.gifts, s.last?.playedMs], ['COMPLETED', 4, 1, 31000]);
  assert.deepEqual(s.history.map((h) => h.providerSongId), ['s1']);
  assert.equal(s.sync.last, null);
  assert.equal(S.activeSingerUid(s), null);
  // changement de chanteur : le suivant monte
  s = S.startNextFromQueue(S.clearLast(s), 'p2');
  assert.deepEqual([s.performance?.singer.uid, s.queue.length], ['b', 0]);
  // arrêté pendant le chargement : annulé, rien dans l'historique, pas de ligne au journal
  s = S.finishPerformance(s, 'p2', 'COMPLETED', 0, 9500);
  assert.deepEqual([s.last?.status, s.history.length], ['CANCELLED', 1]);
  assert.equal(S.usageEntry(s, s.last!, { startedAtMs: 1, territory: 'FR', peakViewers: 2 }), null);
});

test('salle : changement de chanson avant le départ, journal d’utilisation', () => {
  let s = S.newSession('karaoke-h', 'h', { mode: 'solo', join: 'invite' });
  // en solo, les spectateurs ne rejoignent pas la file
  assert.equal(S.askToSing(s, A, ref('s1'), 1), s);
  s = S.startPerformance(s, 'p1', { uid: 'h', pseudo: 'Hôte' }, ref('s1'));
  s = S.setPerformanceStatus(s, 'p1', 'READY');
  s = S.changeSong(s, 'p1', ref('s2'));
  assert.deepEqual([s.performance?.song.providerSongId, s.performance?.status], ['s2', 'LOADING']);
  s = S.setPerformanceStatus(S.setPerformanceStatus(S.setPerformanceStatus(s, 'p1', 'READY'), 'p1', 'COUNTDOWN'), 'p1', 'PLAYING');
  s = S.setPerformanceStatus(s, 'p1', 'PAUSED');
  s = S.finishPerformance(s, 'p1', 'CANCELLED', 12000, 1);
  const log = S.usageEntry(s, s.last!, { startedAtMs: 1234, territory: 'CI', peakViewers: 18 });
  assert.deepEqual(log, { song: ref('s2'), provider: 'mock', room: 'karaoke-h', performanceId: 'p1', singerUid: 'h', startedAtMs: 1234, playedMs: 12000, territory: 'CI', peakViewers: 18, mode: 'solo', completed: false });
  assert.equal(S.MODE_ENABLED.duo, false);
});

test('salle : Battle complète, seul le chanteur actif a le micro, les deux restent sur scène', () => {
  let s = S.newSession('karaoke-h', 'h', { mode: 'battle', join: 'all' });
  assert.equal(S.openBattle(S.newSession('r', 'h', { mode: 'party', join: 'all' }), 'b1', A, B).battle, null);
  s = S.openBattle(s, 'b1', A, B);
  assert.equal(S.startBattleTurn(s, 'p1'), s); // chansons pas encore choisies
  s = S.pickBattleSong(S.pickBattleSong(s, 'a', ref('s1')), 'b', ref('s2'));
  s = S.startBattleTurn(s, 'p1');
  assert.deepEqual([s.battle?.phase, s.performance?.singer.uid, S.activeSingerUid(s)], ['first', 'a', 'a']);
  assert.deepEqual(S.onStageUids(s), ['a', 'b']);
  s = S.setPerformanceStatus(S.setPerformanceStatus(S.setPerformanceStatus(s, 'p1', 'READY'), 'p1', 'COUNTDOWN'), 'p1', 'PLAYING');
  s = S.finishPerformance(s, 'p1', 'COMPLETED', 30000, 1000);
  assert.deepEqual([s.battle?.phase, S.activeSingerUid(s), S.onStageUids(s)], ['second', null, ['a', 'b']]);
  s = S.startBattleTurn(s, 'p2');
  assert.equal(s.performance?.singer.uid, 'b');
  s = S.setPerformanceStatus(S.setPerformanceStatus(S.setPerformanceStatus(s, 'p2', 'READY'), 'p2', 'COUNTDOWN'), 'p2', 'PLAYING');
  s = S.finishPerformance(s, 'p2', 'COMPLETED', 30000, 50_000);
  assert.deepEqual([s.battle?.phase, s.battle?.voteEndsAtMs], ['voting', 50_000 + VOTE_MS]);
  let votes: Votes = {};
  votes = castVote(votes, s.battle, 'v1', 0, 51_000);
  votes = castVote(votes, s.battle, 'v2', 0, 52_000);
  votes = castVote(votes, s.battle, 'v3', 1, 53_000);
  s = S.updateTally(s, votes);
  assert.deepEqual(s.battle?.tally, [2, 1]);
  assert.equal(S.updateTally(s, votes), s);
  s = S.endVote(s, votes);
  assert.deepEqual([s.battle?.phase, s.battle?.winner], ['result', 0]);
  assert.deepEqual(S.onStageUids(s), []);
  assert.equal(S.closeBattle(s).battle, null);
});

// ───────── lecteur ─────────

/** Faux lecteur audio : le temps avance quand on le lui dit */
class FakeBackend implements AudioBackend {
  static all: FakeBackend[] = [];
  static fail: string | null = null;
  static hold: (() => void)[] = [];
  static manual = false;
  pos = 0;
  playing = false;
  volume = 1;
  rate = 1;
  released = false;
  source: AudioSourceRef | null = null;
  private cbs = new Set<(e: BackendEvent) => void>();
  constructor() {
    FakeBackend.all.push(this);
  }
  load(source: AudioSourceRef) {
    this.source = source;
    if (FakeBackend.fail) return Promise.reject(new Error(FakeBackend.fail));
    if (FakeBackend.manual) return new Promise<{ durationMs: number }>((r) => FakeBackend.hold.push(() => r({ durationMs: 30000 })));
    return Promise.resolve({ durationMs: 30000 });
  }
  play() { this.playing = true; }
  pause() { this.playing = false; }
  seek(ms: number) { this.pos = ms; return Promise.resolve(); }
  setVolume(v: number) { this.volume = v; }
  setRate(r: number) { this.rate = r; }
  position() { return this.pos; }
  onEvent(cb: (e: BackendEvent) => void) { this.cbs.add(cb); return () => void this.cbs.delete(cb); }
  release() { this.released = true; this.playing = false; }
  emit(e: BackendEvent) { this.cbs.forEach((cb) => cb(e)); }
}
const info = (id: string, guide = false): PlaybackInfo => ({ ref: ref(id), instrumental: 1, guideVocal: guide ? 2 : undefined, expiresAt: null, preloadAllowed: true, cacheAllowed: false });
const fresh = () => {
  FakeBackend.all = [];
  FakeBackend.fail = null;
  FakeBackend.manual = false;
  FakeBackend.hold = [];
  let now = 1000;
  const player = new KaraokePlayer(() => new FakeBackend(), () => now);
  return { player, tick: (ms: number) => (now += ms) };
};

test('lecteur : chargement, lecture, pause, reprise, déplacement, arrêt, fin de chanson', async () => {
  const { player, tick } = fresh();
  const states: string[] = [];
  player.subscribe((s) => states[states.length - 1] !== s.state && states.push(s.state));
  let ended = 0;
  player.onEnded(() => (ended += 1));
  assert.equal(await player.load(info('s1')), true);
  const b = FakeBackend.all[0];
  assert.deepEqual([player.snapshot.state, player.snapshot.durationMs, player.snapshot.songKey], ['ready', 30000, ref('s1').key]);
  player.play();
  assert.equal(b.playing, true);
  // entre deux mesures du lecteur, la position avance avec le temps ; chaque mesure la recale
  tick(250);
  assert.equal(player.positionMs(), 250);
  b.pos = 400;
  tick(100);
  assert.equal(player.positionMs(), 400);
  player.pause();
  tick(5000);
  assert.equal(player.positionMs(), 400);
  player.resume();
  assert.equal(player.snapshot.state, 'playing');
  await player.seek(20000);
  assert.equal(b.pos, 20000);
  assert.equal(player.positionMs(), 20000);
  await player.seek(99999);
  assert.equal(b.pos, 30000);
  b.emit({ type: 'ended' });
  assert.deepEqual([player.snapshot.state, ended, player.positionMs()], ['ended', 1, 30000]);
  await player.stop();
  assert.deepEqual([player.snapshot.state, b.pos, b.playing], ['ready', 0, false]);
  player.unload();
  assert.deepEqual([player.snapshot.state, b.released], ['idle', true]);
  assert.deepEqual(states, ['loading', 'ready', 'playing', 'paused', 'playing', 'ended', 'ready', 'idle']);
});

test('lecteur : erreur réseau puis nouvel essai, coupure pendant la lecture, attente de données', async () => {
  const { player } = fresh();
  FakeBackend.fail = 'Pas de connexion';
  assert.equal(await player.load(info('s1')), false);
  assert.deepEqual([player.snapshot.state, player.snapshot.error], ['error', 'Pas de connexion']);
  player.play(); // sans effet tant que rien n'est chargé
  assert.equal(player.snapshot.state, 'error');
  FakeBackend.fail = null;
  assert.equal(await player.retry(), true);
  assert.equal(player.snapshot.state, 'ready');
  player.play();
  const b = FakeBackend.all[FakeBackend.all.length - 1];
  b.emit({ type: 'buffering', on: true });
  assert.equal(player.snapshot.buffering, true);
  b.emit({ type: 'buffering', on: false });
  b.emit({ type: 'error', message: 'La lecture s’est interrompue.' });
  assert.deepEqual([player.snapshot.state, player.snapshot.error], ['error', 'La lecture s’est interrompue.']);
});

test('lecteur : changer de chanson pendant un chargement abandonne l’ancien', async () => {
  const { player } = fresh();
  FakeBackend.manual = true;
  const first = player.load(info('s1'));
  const second = player.load(info('s2'));
  // la deuxième chanson finit de charger avant la première
  FakeBackend.hold[1]();
  assert.equal(await second, true);
  FakeBackend.hold[0]();
  assert.equal(await first, false);
  assert.deepEqual([player.snapshot.state, player.snapshot.songKey], ['ready', ref('s2').key]);
  assert.equal(FakeBackend.all[0].released, true);
  assert.equal(FakeBackend.all[1].released, false);
});

test('lecteur : voix guide calée sur l’instrumental, volume et vitesse', async () => {
  const { player } = fresh();
  await player.load(info('s1', true));
  const [main, guide] = FakeBackend.all;
  assert.equal(player.hasGuide, true);
  assert.equal(guide.volume, 0); // voix guide coupée tant qu'elle n'est pas demandée
  player.setGuide(true, 0.4);
  player.setVolume(0.7);
  assert.deepEqual([main.volume, guide.volume], [0.7, 0.4]);
  player.play();
  assert.deepEqual([main.playing, guide.playing], [true, true]);
  await player.seek(12000);
  assert.deepEqual([main.pos, guide.pos], [12000, 12000]);
  player.setRate(1.04);
  assert.deepEqual([main.rate, guide.rate, player.snapshot.rate], [1.04, 1.04, 1.04]);
  player.pause();
  assert.deepEqual([main.playing, guide.playing], [false, false]);
  player.unload();
  // une chanson sans voix guide
  await player.load(info('s2'));
  assert.equal(player.hasGuide, false);
  player.unload();
});
