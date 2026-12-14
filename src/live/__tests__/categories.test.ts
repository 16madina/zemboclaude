import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALL, aboutGame, inCategory, isGame, isTable, liveCategories } from '../categories';

test('Découvrir : seulement les catégories qui ont un live, les jeux ensemble', () => {
  const lives = [{ format: 'live', category: 'Business' }, { format: 'motdor', category: '' }, { format: 'lettres', category: '' }, { format: 'live', category: '' }];
  assert.deepEqual(liveCategories(lives), [ALL, 'Jeux', 'Business', 'Discussion']);
  assert.deepEqual(liveCategories([]), [ALL]);
  assert.equal(inCategory(lives, 'Jeux').length, 2);
  assert.equal(inCategory(lives, ALL).length, 4);
});

test('Z Game : seulement les lives de jeux', () => {
  const formats = ['live', 'lettres', 'table', 'motdor', 'slam', 'champions', 'openmic', 'karaoke'];
  assert.deepEqual(formats.filter((format) => isGame({ format })), ['lettres', 'motdor', 'champions']);
});

test('Table : seulement les Zembo Tables', () => {
  assert.deepEqual(['live', 'table', 'motdor', 'openmic'].filter((format) => isTable({ format })), ['table']);
});

test('Z Game : les vidéos qui parlent des jeux, pas les autres', () => {
  const about = (caption: string, ...hashtags: string[]) => aboutGame({ caption, hashtags });
  assert.ok(about('', 'MotDor') && about('', 'lettresd’or') && about('', 'défideschampions'));
  assert.ok(about('Ma partie de Mot d’Or hier soir') && about("J'ai gagné aux Lettres d'Or !") && about('Le Défi des Champions ce soir'));
  assert.ok(!about('Un mot d’ordre pour ce matin') && !about('Mes lettres à ma mère', 'amour') && !about('Le bijou en or'));
});

test('accueil : Pour toi à droite, puis vers la gauche Suivis, Z Game et Table', () => {
  const src = readFileSync(new URL('../../components/TopTabs.tsx', `file://${__filename}`), 'utf8');
  assert.deepEqual([...src.matchAll(/\{ key: '(\w+)', label/g)].map((m) => m[1]), ['table', 'games', 'following', 'foryou']);
});
