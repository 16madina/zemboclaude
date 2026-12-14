import * as fs from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { crowd } from './essai/crowd';
import { Mark, MemCol, MemDb, MemRef, type Data } from './essai/mem';
import { essaiOn } from './essai/mode';
import { fakeRoom } from './essai/people';

// La base de données des lives. Tout ce qui touche un live (src/live, src/games, src/champions, src/table, src/talk)
// l'importe d'ici, et pas de « firebase/firestore » : pendant une répétition, MES lives sont tenus dans la mémoire du
// téléphone et rien ne part sur le serveur. Le reste du temps, ce sont exactement les fonctions de Firestore.

export { Timestamp, where } from 'firebase/firestore';
export type { Unsubscribe } from 'firebase/firestore';

const mem = new MemDb(() => fs.Timestamp.now());
/** le public fictif et sa modération */
export const essai = crowd(mem, () => auth.currentUser?.uid ?? '', (ms) => fs.Timestamp.fromMillis(ms));

/** mon live, ou celui d'un animateur fictif quand je répète en spectateur */
const myLive = (room: string | undefined, me: string) => !!room && (room.slice(room.indexOf('-') + 1) === me || fakeRoom(room));
/** Ce chemin appartient-il à la répétition en cours ? */
const local = (path: string[]) => {
  const me = auth.currentUser?.uid;
  if (!essaiOn() || !me) return false;
  if (path[0] === 'lives' || path[0] === 'onAir') return myLive(path[1], me);
  // mes modérateurs : seulement pendant que la répétition tourne (dans les Paramètres, ce sont les vrais)
  return path[0] === 'invites' || (path[0] === 'liveMods' && path[1] === me && !!essai.room());
};
const isMem = (x: unknown): x is MemRef | MemCol => x instanceof MemRef || x instanceof MemCol;
/** une valeur spéciale de la répétition écrite par erreur dans la vraie base : on la traduit */
const real = (v: unknown): unknown => {
  if (v instanceof Mark) return v.kind === 'time' ? fs.serverTimestamp() : v.kind === 'inc' ? fs.increment(Number(v.v[0])) : v.kind === 'union' ? fs.arrayUnion(...v.v) : fs.arrayRemove(...v.v);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, real(x)]));
  return v;
};
const wrap = async (f: () => void) => f();

/* eslint-disable @typescript-eslint/no-explicit-any -- mêmes signatures que Firestore, reprises telles quelles juste après */
export const doc = ((first: any, ...path: string[]) => {
  if (first instanceof MemCol) return new MemRef([first.path, ...(path.length ? path : [mem.newId()])].join('/'));
  if (first instanceof MemRef) return new MemRef([first.path, ...path].join('/'));
  return local(path) ? new MemRef(path.join('/')) : (fs.doc as any)(first, ...path);
}) as typeof fs.doc;
export const collection = ((first: any, ...path: string[]) => {
  if (isMem(first)) return new MemCol([first.path, ...path].join('/'));
  return local(path) ? new MemCol(path.join('/')) : (fs.collection as any)(first, ...path);
}) as typeof fs.collection;

type Rule = { order?: { field: string; desc: boolean }; max?: number; real: unknown };
export const orderBy = ((field: string, way?: 'asc' | 'desc') => ({ order: { field, desc: way === 'desc' }, real: fs.orderBy(field, way) })) as unknown as typeof fs.orderBy;
export const limit = ((max: number) => ({ max, real: fs.limit(max) })) as unknown as typeof fs.limit;
export const query = ((q: any, ...rules: any[]) => {
  if (q instanceof MemCol) return (rules as Rule[]).reduce((c, r) => new MemCol(c.path, r.order ?? c.order, r.max ?? c.max), q);
  return (fs.query as any)(q, ...rules.map((r) => r.real ?? r));
}) as typeof fs.query;

export const onSnapshot = ((ref: any, cb: any, ...more: any[]) => (isMem(ref) ? mem.listen(ref, cb) : (fs.onSnapshot as any)(ref, cb, ...more))) as typeof fs.onSnapshot;
export const getDoc = (async (ref: any) => (ref instanceof MemRef ? mem.snap(ref.path) : fs.getDoc(ref))) as typeof fs.getDoc;
export const getDocs = (async (q: any) => (q instanceof MemCol ? mem.query(q) : fs.getDocs(q))) as unknown as typeof fs.getDocs;
export const setDoc = ((ref: any, data: Data, o?: any) => (ref instanceof MemRef ? wrap(() => mem.set(ref.path, data, !!o?.merge)) : o ? fs.setDoc(ref, real(data) as fs.DocumentData, o) : fs.setDoc(ref, real(data) as fs.DocumentData))) as typeof fs.setDoc;
export const updateDoc = ((ref: any, data: Data) => (ref instanceof MemRef ? wrap(() => mem.update(ref.path, data)) : fs.updateDoc(ref, real(data) as fs.DocumentData))) as typeof fs.updateDoc;
export const deleteDoc = ((ref: any) => (ref instanceof MemRef ? wrap(() => mem.remove(ref.path)) : fs.deleteDoc(ref))) as typeof fs.deleteDoc;
export const addDoc = (async (col: any, data: Data) => {
  if (!(col instanceof MemCol)) return fs.addDoc(col, real(data) as fs.DocumentData);
  // inviter quelqu'un dans le live d'un autre membre reste une vraie invitation
  if (col.path === 'invites' && !myLive(data.room as string, auth.currentUser?.uid ?? '')) return fs.addDoc(fs.collection(db, 'invites'), real(data) as fs.DocumentData);
  const ref = new MemRef(`${col.path}/${mem.newId()}`);
  mem.set(ref.path, data);
  return ref;
}) as unknown as typeof fs.addDoc;

const mark = (kind: Mark['kind'], f: (...v: any[]) => unknown) => (...v: any[]) => (essaiOn() ? new Mark(kind, v) : f(...v));
export const serverTimestamp = mark('time', fs.serverTimestamp) as typeof fs.serverTimestamp;
export const increment = mark('inc', fs.increment) as typeof fs.increment;
export const arrayUnion = mark('union', fs.arrayUnion) as typeof fs.arrayUnion;
export const arrayRemove = mark('remove', fs.arrayRemove) as typeof fs.arrayRemove;

/** Lire puis écrire d'un bloc : si quelqu'un a changé ces documents entre-temps, tout est relu et recommencé */
export const runTransaction = (async (base: any, work: (tx: any) => Promise<unknown>) => {
  if (!essaiOn() || !essai.room()) return fs.runTransaction(base, work as any);
  const writes: (() => void)[] = [];
  const tx = {
    get: async (r: MemRef) => mem.snap(r.path),
    update: (r: MemRef, d: Data) => void writes.push(() => mem.update(r.path, d)),
    set: (r: MemRef, d: Data) => void writes.push(() => mem.set(r.path, d)),
    delete: (r: MemRef) => void writes.push(() => mem.remove(r.path)),
  };
  const out = await work(tx);
  writes.forEach((f) => f());
  return out;
}) as typeof fs.runTransaction;
