import type { Data, MemDb } from './mem';
import { CROWD, HOST, TROLL, fakeOf, fakeRoom, isFake } from './people';

// Le public fictif d'une répétition, et le « serveur » qui applique la modération à sa place.
// Il vit dans la petite base de la répétition (mem.ts) comme de vraies personnes : il arrive, commente, demande à monter,
// lève la main, accepte une invitation, se tait en sourdine et disparaît quand il est exclu.
// Il commence quand mon live apparaît (onAir/{salle}) et s'arrête quand il se termine.

/** Ce que l'app demande au serveur pour modérer (mod/api.ts) */
type Ask = { action: string; room?: string; uid?: string; id?: string; perms?: string[]; scope?: string; minutes?: number; reason?: string; secs?: number; word?: string; off?: boolean; on?: boolean; mode?: string };
type LiveDoc = { stage?: string[]; names?: Record<string, string>; muted?: string[]; queue?: { uid: string }[]; open?: boolean; seating?: { friends?: boolean } };

const LINES = ['Bonsoir tout le monde 👋', 'Trop bien d’être là 💛', 'On parle de quoi ce soir ?', 'Grave d’accord 👏🏾', 'Ça fait du bien de t’entendre', 'J’adore ce live 🔥', 'Quelle ambiance ✨', 'Je partage à mes amis', 'Bien dit !', 'Merci pour ce moment 🙏🏾'];
const GAME = ['Allez allez 🔥', 'Il est fort celui-là 😮', 'Moi aussi je veux jouer !', 'C’est quoi la réponse ?', 'Trop bien ce jeu', 'J’avais trouvé 😂', 'On veut une revanche !'];
const TROLLING = ['C’est nul ton live 😒', 'Abonnez-vous tous à mon compte !!', 'Pffff on s’ennuie ici', 'N’importe quoi…'];
const REPLIES = ['Oui, exactement 👏🏾', 'Merci de me répondre 💛', 'Ah d’accord, je comprends mieux', 'Haha 😂'];
const LYRICS = 'J’arrive ici sans faire de bruit\nAvec mes mots au fond du cœur\nCe soir je pose ce qui me suit\nEt je repars un peu meilleur';
const GAMES = ['lettres', 'motdor', 'champions', 'karaoke'];
const HANDS = ['table', 'openmic'];
/** Lives sans partie à faire tourner : leur animateur fictif est joué ici (dans les jeux, c'est le vrai jeu qui tourne) */
export const SCRIPTED: Record<string, { title: string; seats: number; seated: number }> = { table: { title: 'L’amour et l’argent : peut-on tout partager ?', seats: 5, seated: 3 }, live: { title: 'On papote entre nous', seats: 6, seated: 2 } };
const MOD_PERMS = ['delete', 'mute', 'ban', 'pin', 'guests', 'filter'];
const refuse = (message: string) => {
  throw Object.assign(new Error(message), { code: 'functions/failed-precondition' });
};

export function crowd(mem: MemDb, me: () => string, at: (ms: number) => unknown, rnd: () => number = Math.random, clock: () => number = Date.now) {
  let room = '';
  let timer: ReturnType<typeof setInterval> | undefined;
  let t = 0;
  let talkAt = 0;
  let askAt = 0;
  let said = 0;
  let talker = '';
  let lastWho = '';
  let answer: { at: number; uid: string; reply: Data } | null = null;

  const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)] as T | undefined;
  const now = () => at(clock());
  const time = (v: unknown) => (v && typeof (v as { toMillis?: () => number }).toMillis === 'function' ? (v as { toMillis: () => number }).toMillis() : 0);
  const format = () => room.slice(0, room.indexOf('-'));
  const live = () => (mem.read(`lives/${room}`) ?? {}) as LiveDoc;
  const here = () => mem.list(`onAir/${room}/viewers`).map((v) => v.id).filter(isFake);
  const onStage = () => (live().stage ?? []).filter(isFake);
  const quiet = (uid: string) => time(mem.read(`lives/${room}/silenced/${uid}`)?.until) > clock();
  const write = (uid: string, text: string, reply?: Data) => {
    lastWho = uid;
    // les mots interdits de l'hôte sont masqués, comme en vrai
    const words = ((mem.read(`liveMods/${me()}`)?.words as string[]) ?? []).filter(Boolean);
    const clean = words.reduce((s, w) => s.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '•••'), text);
    mem.set(`onAir/${room}/chat/${mem.newId()}`, { uid, pseudo: fakeOf(uid)?.pseudo ?? '', text: clean, createdAt: now(), ...(reply ? { reply } : {}) });
  };
  const count = () => mem.read(`onAir/${room}`) && mem.update(`onAir/${room}`, { viewers: mem.list(`onAir/${room}/viewers`).length });
  /** je répète en spectateur : l'hôte est fictif */
  const viewing = () => fakeRoom(room);
  /** Assoit quelqu'un à la première place libre */
  const seat = (uid: string, pseudo: string) => {
    const stage = [...(live().stage ?? [])];
    const i = stage.indexOf('');
    if (i < 0 || stage.includes(uid)) return false;
    stage[i] = uid;
    mem.update(`lives/${room}`, { stage, [`names.${uid}`]: pseudo });
    return true;
  };
  const ask = (uid: string) =>
    mem.set(`lives/${room}/requests/${uid}`, {
      pseudo: fakeOf(uid)?.pseudo ?? '',
      createdAt: now(),
      ...(format() === 'slam' ? { slot: { title: 'Un peu meilleur', mood: 'aucune', sound: null, duration: 1, lyrics: LYRICS, kind: 'slam' } } : {}),
    });

  /** Une seconde de la vie du public */
  function tick() {
    if (!room || !mem.read(`onAir/${room}`)) return;
    t += 1;
    const l = live();
    const inside = here();
    const game = GAMES.includes(format());
    // ils arrivent un par un
    if (t % 2 === 0) {
      const next = CROWD.find((p) => !inside.includes(p.uid) && !mem.read(`lives/${room}/bans/${p.uid}`));
      if (next) {
        mem.set(`onAir/${room}/viewers/${next.uid}`, { createdAt: now() });
        count();
      }
    }
    // ils commentent (sauf ceux en sourdine, et si l'hôte a fermé les commentaires)
    const open = mem.read(`onAir/${room}`)?.comments !== 'none';
    if (open && answer && t >= answer.at) {
      const who = !quiet(answer.uid) && inside.includes(answer.uid) ? answer.uid : inside.find((u) => !quiet(u) && u !== TROLL);
      if (who) write(who, pick(REPLIES)!, answer.reply);
      answer = null;
      talkAt = t + 4;
    } else if (open && t >= talkAt) {
      said += 1;
      const calm = inside.filter((u) => !quiet(u) && u !== TROLL && u !== lastWho);
      const who = said % 6 === 0 && inside.includes(TROLL) && !quiet(TROLL) ? TROLL : pick(calm);
      if (who) write(who, pick(who === TROLL ? TROLLING : game ? GAME : LINES)!);
      talkAt = t + 3 + Math.floor(rnd() * 3);
    }
    // ils demandent à monter (trois demandes en attente au plus) ; si l'hôte a ouvert les places, ils s'assoient eux-mêmes
    if (t >= askAt && t > 6 && l.stage && !l.seating?.friends) {
      const asks = mem.list(`lives/${room}/requests`);
      const busy = new Set([...(l.stage ?? []), ...(l.queue ?? []).map((q) => q.uid), ...asks.map((a) => a.id)]);
      const who = inside.find((u) => !busy.has(u) && u !== TROLL);
      const free = (l.stage ?? []).filter((x) => !x).length;
      // je regarde : le public me laisse une place libre un moment, et peu de monde attend avant moi
      const mine = viewing() && l.open && free === 1 && t < 60;
      if (who && !mine && asks.length < (viewing() ? 2 : 3)) {
        if (!(l.open && !mem.read(`lives/${room}/game/state`)?.m && seat(who, fakeOf(who)!.pseudo))) ask(who);
      }
      askAt = t + (asks.length ? 12 : 6);
    }
    // appelés par l'hôte : ils acceptent au bout de quelques secondes
    for (const c of mem.list(`lives/${room}/calls`)) {
      if (isFake(c.id) && clock() - time(c.data.createdAt) > 2500 && !mem.read(`lives/${room}/requests/${c.id}`)) ask(c.id);
    }
    if (viewing() && SCRIPTED[format()]) hosting();
    // micro coupé, ils lèvent la main pour parler
    if (t % 15 === 0 && HANDS.includes(format())) {
      const who = onStage().find((u) => (l.muted ?? []).includes(u) && !mem.read(`lives/${room}/hands/${u}`));
      if (who) mem.set(`lives/${room}/hands/${who}`, { createdAt: now() });
    }
    if (t % 3 === 0) talker = rnd() < 0.3 ? '' : (pick(onStage().filter((u) => !(l.muted ?? []).includes(u))) ?? '');
  }

  /** L'animateur fictif (Table, live normal) : il accepte les demandes, donne la parole, et m'invite si je ne demande rien */
  function hosting() {
    const age = (d: Data) => clock() - time(d.createdAt);
    const full = `lives/${room}`;
    if (t % 10 === 0) mem.update(`onAir/${room}`, { aliveAt: now() });
    for (const a of mem.list(`${full}/requests`)) {
      const stage = live().stage ?? [];
      const free = stage.filter((x) => !x).length;
      const mine = !isFake(a.id);
      if (age(a.data) < (mine ? 5000 : 8000)) continue;
      // complet : quelqu'un redescend pour me laisser sa place
      if (mine && !free) return mem.update(full, { stage: stage.map((x, i) => (i === stage.length - 1 ? '' : x)) });
      if (!(mine ? free : free > 2) || !seat(a.id, String(a.data.pseudo ?? ''))) continue;
      if (format() === 'table') mem.update(full, { muted: [...(live().muted ?? []), a.id] });
      mem.remove(`${full}/requests/${a.id}`);
      mem.remove(`${full}/calls/${a.id}`);
    }
    for (const h of mem.list(`${full}/hands`)) {
      if (age(h.data) < 4000) continue;
      mem.update(full, { muted: (live().muted ?? []).filter((u) => u !== h.id) });
      mem.remove(`${full}/hands/${h.id}`);
    }
    if (t === 50 && !(live().stage ?? []).includes(me()) && !mem.read(`${full}/requests/${me()}`)) mem.set(`${full}/calls/${me()}`, { createdAt: now() });
  }

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
    room = '';
    talker = '';
    answer = null;
    mem.clear();
  };
  mem.onWrite = (path, data) => {
    const p = path.split('/');
    if (p[0] === 'lives' && p[2] === 'requests' && p[1] === room) {
      const asks = mem.list(`lives/${room}/requests`).sort((a, b) => time(a.data.createdAt) - time(b.data.createdAt)).map((a) => a.id);
      return mem.set(`lives/${room}/control/state`, { asks }, true);
    }
    if (p[0] !== 'onAir') return;
    if (p.length === 2) {
      if (!data) return void (p[1] === room && stop());
      if (p[1] === room) return;
      clearInterval(timer);
      room = p[1];
      t = said = askAt = 0;
      talkAt = 3;
      timer = setInterval(tick, 1000);
      // les tests (Node) ne doivent pas attendre cette minuterie
      (timer as { unref?: () => void }).unref?.();
    } else if (p[2] === 'chat' && data && data.uid === me()) {
      const to = (data.reply as { uid?: string } | undefined)?.uid;
      answer = { at: t + 2, uid: to && isFake(to) ? to : (pick(here().filter((u) => u !== TROLL)) ?? ''), reply: { id: p[3], uid: me(), pseudo: String(data.pseudo ?? ''), text: String(data.text ?? '') } };
    }
  };

  /** La modération, appliquée ici comme le ferait le serveur (functions/livemod.js) */
  async function mod(q: Ask) {
    const host = me();
    const uid = q.uid ?? '';
    const pseudo = fakeOf(uid)?.pseudo ?? '';
    const control = `lives/${room}/control/state`;
    const modAt = (u: string) => `liveMods/${host}/mods/${u}`;
    const sync = () => mem.set(control, { mods: mem.list(`liveMods/${host}/mods`).map((m) => m.id) }, true);
    const note = (more: Data = {}) => mem.set(`liveMods/${host}/log/${mem.newId()}`, { action: q.action, by: host, byName: 'Toi', uid, pseudo, reason: q.reason ?? '', minutes: null, at: now(), ...more });
    const unpin = (test: (p: Data) => boolean) => {
      const pin = mem.read(control)?.pin as Data | null | undefined;
      if (pin && test(pin)) mem.set(control, { pin: null }, true);
    };
    if (!room) refuse('Ce live est terminé.');
    switch (q.action) {
      case 'name':
        if (!isFake(uid)) refuse('En répétition, nomme une personne du public fictif. Tes vrais amis ne sont pas dérangés.');
        mem.set(modAt(uid), { uid, pseudo, perms: q.perms ?? MOD_PERMS, scope: q.scope === 'all' ? 'all' : 'live', room, actions: 0, today: null });
        sync();
        return note();
      case 'perms':
        mem.update(modAt(uid), { perms: q.perms ?? MOD_PERMS });
        return note();
      case 'unname':
        mem.remove(modAt(uid));
        sync();
        return note();
      case 'delete': {
        const m = mem.read(`onAir/${room}/chat/${q.id}`);
        if (!m) return;
        mem.remove(`onAir/${room}/chat/${q.id}`);
        unpin((p) => p.id === q.id);
        return note({ uid: m.uid, pseudo: m.pseudo });
      }
      case 'pin': {
        const m = mem.read(`onAir/${room}/chat/${q.id}`);
        if (!m) return refuse('Ce commentaire n’existe plus.');
        mem.set(control, { pin: { id: q.id, uid: m.uid, pseudo: m.pseudo, text: m.text } }, true);
        return note({ uid: m.uid, pseudo: m.pseudo });
      }
      case 'unpin':
        mem.set(control, { pin: null }, true);
        return note();
      case 'mute':
        mem.set(`lives/${room}/silenced/${uid}`, { pseudo, reason: q.reason ?? '', until: at(clock() + (q.minutes || 1440) * 60_000), whole: !q.minutes, by: host, byName: 'toi', createdAt: now() });
        return note({ minutes: q.minutes ?? 0 });
      case 'unmute':
        mem.remove(`lives/${room}/silenced/${uid}`);
        return note();
      case 'ban': {
        mem.set(`lives/${room}/bans/${uid}`, { pseudo, reason: q.reason ?? '', by: host, byName: 'toi', createdAt: now() });
        const l = live();
        mem.update(`lives/${room}`, { stage: (l.stage ?? []).map((u) => (u === uid ? '' : u)), queue: (l.queue ?? []).filter((x) => x.uid !== uid) });
        for (const p of [modAt(uid), `lives/${room}/requests/${uid}`, `lives/${room}/hands/${uid}`, `onAir/${room}/viewers/${uid}`]) mem.remove(p);
        sync();
        unpin((p) => p.uid === uid);
        count();
        return note();
      }
      case 'unban':
        mem.remove(`lives/${room}/bans/${uid}`);
        return note();
      case 'slow':
        mem.set(control, { slow: q.secs ?? 0 }, true);
        return note({ reason: q.secs ? `${q.secs} secondes` : 'arrêté' });
      case 'words': {
        const list = (mem.read(`liveMods/${host}`)?.words as string[]) ?? [];
        const word = String(q.word ?? '').trim().toLowerCase();
        mem.set(`liveMods/${host}`, { words: q.off ? list.filter((w) => w !== word) : [...new Set([...list, word])] }, true);
        return note({ reason: q.off ? 'mot retiré' : 'mot ajouté' });
      }
      case 'spam':
        mem.set(`liveMods/${host}`, { spam: !!q.on }, true);
        return note({ reason: q.on ? 'activé' : 'arrêté' });
      case 'comments':
        mem.update(`onAir/${room}`, { comments: q.mode });
        return note({ reason: ({ all: 'tout le monde', followers: 'abonnés', none: 'fermés' } as Record<string, string>)[q.mode ?? 'all'] });
      case 'accept':
        if (!seat(uid, pseudo)) refuse('Toutes les places sont prises.');
        mem.remove(`lives/${room}/requests/${uid}`);
        return note();
      case 'decline':
        mem.remove(`lives/${room}/requests/${uid}`);
        return note();
      default:
        return refuse('Action inconnue.');
    }
  }
  /** Ouvre le live d'un animateur fictif (Table, live normal), déjà commencé */
  function open(fmt: string) {
    const s = SCRIPTED[fmt];
    if (!s) return;
    const on = CROWD.slice(0, s.seated);
    const r = `${fmt}-${HOST.uid}`;
    mem.set(`lives/${r}`, {
      host: HOST.uid,
      stage: Array.from({ length: s.seats }, (_, i) => on[i]?.uid ?? ''),
      names: Object.fromEntries([HOST, ...on].map((p) => [p.uid, p.pseudo])),
      muted: fmt === 'table' ? on.slice(1).map((p) => p.uid) : [],
      camOff: [],
      queue: [],
      perf: null,
      capacity: s.seats + 1,
      seating: { friends: false, invited: [] },
      since: now(),
    });
    mem.set(`onAir/${r}`, { uid: HOST.uid, format: fmt, title: s.title, pseudo: HOST.pseudo, name: HOST.pseudo, comments: 'all', viewers: 0, startedAt: now(), aliveAt: now() });
  }
  return {
    mod,
    open,
    /** la partie de l'animateur fictif a-t-elle commencé ? (son état est publié) */
    ready: (r: string) => !!mem.read(`onAir/${r}`) && (!!SCRIPTED[r.slice(0, r.indexOf('-'))] || r.startsWith('champions-') || !!mem.read(`lives/${r}/game/state`)),
    close: () => room && mem.remove(`onAir/${room}`),
    tick,
    /** la salle de la répétition en cours ('' : aucune) */
    room: () => room,
    /** qui parle en ce moment sur scène ('' : personne) */
    talker: () => talker,
  };
}
