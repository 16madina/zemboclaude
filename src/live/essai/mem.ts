// La petite base de données de la répétition : elle remplace le serveur, dans la mémoire du téléphone.
// Même fonctionnement que Firestore (documents, collections, écoutes), mais rien ne sort de l'app.
// Aucune dépendance : ce fichier se teste tout seul.

export type Data = Record<string, unknown>;

/** Les valeurs spéciales de Firestore (heure du serveur, ajouter à une liste…) */
export class Mark {
  constructor(
    readonly kind: 'time' | 'union' | 'remove' | 'inc',
    readonly v: unknown[] = [],
  ) {}
}

export class MemRef {
  readonly id: string;
  constructor(readonly path: string) {
    this.id = path.slice(path.lastIndexOf('/') + 1);
  }
}
export class MemCol {
  constructor(
    readonly path: string,
    readonly order: { field: string; desc: boolean } | null = null,
    readonly max = Infinity,
  ) {}
}

export type MemSnap = { id: string; ref: MemRef; exists: () => boolean; data: () => Data | undefined; metadata: { hasPendingWrites: boolean; fromCache: boolean } };
type Change = { type: 'added' | 'modified' | 'removed'; doc: MemSnap };
export type MemQuerySnap = { docs: MemSnap[]; size: number; empty: boolean; docChanges: () => Change[] };

const meta = { hasPendingWrites: false, fromCache: false };
const plain = (v: unknown): v is Data => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
const order = (v: unknown) => (v && typeof (v as { toMillis?: unknown }).toMillis === 'function' ? (v as { toMillis: () => number }).toMillis() : (v as number | string));

type Sub = { of: MemRef | MemCol; cb: (s: never) => void; last: Map<string, Data>; due: boolean; on: boolean };

export class MemDb {
  private docs = new Map<string, Data>();
  private subs = new Set<Sub>();
  private n = 0;
  /** chaque écriture est signalée (le public fictif s'en sert pour réagir) ; null : effacé */
  onWrite: ((path: string, data: Data | null) => void) | null = null;
  /** `now` : l'heure « du serveur » */
  constructor(private now: () => unknown) {}

  newId = () => `m${String(++this.n).padStart(6, '0')}`;
  read = (path: string) => this.docs.get(path);
  list = (path: string) => [...this.docs.keys()].filter((p) => parentOf(p) === path).map((p) => ({ id: p.slice(path.length + 1), data: this.docs.get(p)! }));

  private value(v: unknown, old: unknown): unknown {
    if (v instanceof Mark) {
      if (v.kind === 'time') return this.now();
      if (v.kind === 'inc') return (typeof old === 'number' ? old : 0) + Number(v.v[0]);
      const list = Array.isArray(old) ? old : [];
      return v.kind === 'union' ? [...list, ...v.v.filter((x) => !list.includes(x))] : list.filter((x) => !v.v.includes(x));
    }
    if (Array.isArray(v)) return v.map((x) => this.value(x, undefined));
    if (plain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.value(x, plain(old) ? old[k] : undefined)]));
    return v;
  }
  private merge(old: Data, more: Data): Data {
    const out = { ...old };
    for (const [k, v] of Object.entries(more)) out[k] = plain(v) && plain(old[k]) ? this.merge(old[k], v) : this.value(v, old[k]);
    return out;
  }
  private put(path: string, data: Data | null) {
    if (data) this.docs.set(path, data);
    else if (!this.docs.delete(path)) return;
    for (const s of this.subs) if (s.of instanceof MemRef ? s.of.path === path : s.of.path === parentOf(path)) this.tell(s);
    this.onWrite?.(path, data);
  }

  set(path: string, data: Data, merge = false) {
    const old = this.docs.get(path);
    this.put(path, merge && old ? this.merge(old, data) : (this.value(data, undefined) as Data));
  }
  /** Comme Firestore : `names.abc` change une seule case, et un document absent est une erreur */
  update(path: string, data: Data) {
    const old = this.docs.get(path);
    if (!old) throw Object.assign(new Error('introuvable'), { code: 'not-found' });
    const next = { ...old };
    for (const [key, v] of Object.entries(data)) {
      const keys = key.split('.');
      let at: Data = next;
      for (const k of keys.slice(0, -1)) at = at[k] = plain(at[k]) ? { ...at[k] } : {};
      const k = keys[keys.length - 1];
      at[k] = this.value(v, at[k]);
    }
    this.put(path, next);
  }
  remove(path: string) {
    this.put(path, null);
  }
  /** Efface tout (début et fin d'une répétition) */
  clear() {
    for (const p of [...this.docs.keys()]) this.put(p, null);
  }

  snap(path: string, data = this.docs.get(path)): MemSnap {
    return { id: path.slice(path.lastIndexOf('/') + 1), ref: new MemRef(path), exists: () => !!data, data: () => data, metadata: meta };
  }
  query(c: MemCol, before = new Map<string, Data>()): MemQuerySnap & { now: Map<string, Data> } {
    let rows = this.list(c.path);
    if (c.order) {
      const { field, desc } = c.order;
      rows = rows.filter((r) => r.data[field] !== undefined);
      rows.sort((a, b) => {
        const [x, y] = [order(a.data[field]), order(b.data[field])];
        return (x === y ? (a.id < b.id ? -1 : 1) : x < y ? -1 : 1) * (desc ? -1 : 1);
      });
    }
    rows = rows.slice(0, c.max);
    const now = new Map(rows.map((r) => [r.id, r.data]));
    const docs = rows.map((r) => this.snap(`${c.path}/${r.id}`, r.data));
    const changes: Change[] = [
      ...[...before].filter(([id]) => !now.has(id)).map(([id, d]) => ({ type: 'removed' as const, doc: this.snap(`${c.path}/${id}`, d) })),
      ...docs.filter((d) => before.get(d.id) !== now.get(d.id)).map((d) => ({ type: before.has(d.id) ? ('modified' as const) : ('added' as const), doc: d })),
    ];
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => changes, now };
  }

  /** L'écoute répond juste après (jamais pendant l'écriture), comme la vraie base */
  private tell(s: Sub) {
    if (s.due) return;
    s.due = true;
    void Promise.resolve().then(() => {
      s.due = false;
      if (!s.on) return;
      if (s.of instanceof MemRef) return s.cb(this.snap(s.of.path) as never);
      const q = this.query(s.of, s.last);
      s.last = q.now;
      s.cb(q as never);
    });
  }
  listen(of: MemRef | MemCol, cb: (s: never) => void) {
    const s: Sub = { of, cb, last: new Map(), due: false, on: true };
    this.subs.add(s);
    this.tell(s);
    return () => {
      s.on = false;
      this.subs.delete(s);
    };
  }
}
