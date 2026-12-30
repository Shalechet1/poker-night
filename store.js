// Storage. Every change is a small patch applied at once on screen, kept in this
// browser, and sent to the artifact's database: one document per night in `nights`,
// one per regular player in `people` (kept here under ids that start with '_').
// Unsent changes wait in `queue` and survive a reload.
const Store = (() => {
  const OWN = 'poker-night.v1', GROUP = 'poker-night.group'; // two separate spaces: this device's nights, and the group's
  let KEY = OWN, base = {}, queue = {}, sending = null, db = null, timer = 0, retry = 0, shelf = null, session = 0;
  const S = { ready: false, readOnly: false, status: '', onchange() {}, onerror() {} };
  const hosted = !!(window.claude && window.claude.use), cloud = typeof Cloud === 'object' && Cloud.available ? Cloud : null;
  const read = key => { try { const s = JSON.parse(localStorage.getItem(key)); return s ? { base: s.base || {}, queue: s.queue || {} } : null; } catch { return null; } };
  const load = key => { KEY = key; ({ base, queue } = read(key) || (key === OWN && shelf) || { base: {}, queue: {} }); sending = null; retry = 0; clearTimeout(timer); };
  if (cloud?.linked()) load(GROUP); else load(OWN);
  S.inGroup = () => KEY === GROUP;
  const synced = () => hosted || S.inGroup();

  const isPerson = id => id[0] === '_';
  const fold = (a, b) => !a ? b : b.del || b.set ? b : a.del ? a : a.set ? { set: merge(a.set, b.patch) } : { patch: merge(a.patch, b.patch) };
  const apply = (map, id, op) => {
    if (op.del) delete map[id];
    else if (op.set) map[id] = op.set;
    else if (map[id]) map[id] = merge(map[id], op.patch);
  };
  const persist = () => {
    const q = { ...queue };
    if (sending) q[sending.id] = q[sending.id] ? fold(sending.op, q[sending.id]) : sending.op;
    try { localStorage.setItem(KEY, JSON.stringify({ base, queue: q })); S.localOk = true; } catch { S.localOk = false; }
  };
  S.all = () => {
    const m = { ...base };
    if (sending) apply(m, sending.id, sending.op);
    for (const id in queue) apply(m, id, queue[id]);
    return m;
  };
  const changed = () => {
    S.pending = !!sending || Object.keys(queue).length > 0;
    persist(); S.onchange();
  };
  const push = (id, op) => {
    if (synced()) queue[id] = fold(queue[id], op); else apply(base, id, op);
    changed(); plan(500);
  };
  S.create = (id, doc) => push(id, { set: doc });
  S.patch = (id, patch) => push(id, { patch: { ...patch, updatedAt: Date.now() } });
  S.remove = id => push(id, { del: true });

  // Backup file for the standalone app. Restoring adds what is missing and keeps the newer copy of a night.
  S.hosted = hosted;
  S.export = () => ({ app: 'poker-night', version: 1, savedAt: Date.now(), data: S.all() });
  S.import = file => {
    if (!file || file.app !== 'poker-night' || !file.data || typeof file.data !== 'object') throw new Error('not a backup');
    const now = S.all(), names = new Set(Object.keys(now).filter(isPerson).map(id => now[id].name)); let nights = 0, people = 0;
    for (const [id, d] of Object.entries(file.data)) {
      if (!/^_?[\w-]+$/.test(id) || !d || typeof d !== 'object') continue;
      if (isPerson(id)) { if (d.name && !names.has(d.name)) { push(id, { set: { name: String(d.name), at: Number(d.at) || 0, ...(d.hidden && { hidden: true }) } }); names.add(d.name); people++; } }
      else if (Number.isInteger(d.seats) && d.players && (!now[id] || (d.updatedAt || 0) > (now[id].updatedAt || 0))) { push(id, { set: d }); nights++; }
    }
    return { nights, people };
  };

  const plan = ms => { if (db) { clearTimeout(timer); timer = setTimeout(send, ms); } };
  async function send() {
    if (sending || !db) return;
    const mine = session;
    const id = Object.keys(queue)[0];
    if (!id) return;
    sending = { id, op: queue[id] }; delete queue[id];
    const { op } = sending, ref = db.doc(isPerson(id) ? 'people/' + id.slice(1) : 'nights/' + id);
    try {
      await (op.del ? ref.delete() : op.set ? ref.set(op.set) : ref.update(op.patch));
      if (mine !== session) return; // the space was switched meanwhile
      base = { ...base }; apply(base, id, op); sending = null; retry = 0;
    } catch (e) {
      if (mine !== session) return;
      sending = null;
      if (e && (e.code === 'invalid_argument' || e.code === 'transform_error')) {
        delete queue[id];
        S.onerror('השינוי לא נשמר: אין הרשאת עריכה, או שהערב נמחק במכשיר אחר');
      } else {
        queue[id] = queue[id] ? fold(op, queue[id]) : op;
        if (!retry) S.onerror(e && e.code === 'quota_exceeded' ? 'האחסון מלא. מחק ערבים ישנים כדי להמשיך לשמור' : 'אין חיבור כרגע. השינויים שמורים במכשיר ויישלחו שוב');
        retry++; changed(); plan(Math.min(60000, 2000 * 2 ** retry)); return;
      }
    }
    changed(); plan(0);
  }

  S.start = async () => {
    if (!hosted && cloud) {
      cloud.onstate = st => { if (S.status !== st) { S.status = st; changed(); if (st === 'signin') S.onerror('קוד הקבוצה השתנה. הזן את הקוד החדש כדי להמשיך לסנכרן'); } };
      if (cloud.linked()) return follow(cloud.db);
    }
    if (!hosted) { S.ready = true; S.status = 'local'; return changed(); }
    S.status = 'connecting'; S.ready = Object.keys(S.all()).some(id => !isPerson(id)); changed();
    const slow = setTimeout(() => { S.ready = true; S.status = 'offline'; changed(); }, 10000);
    const [d, user] = await Promise.all([window.claude.use('db').catch(() => null), window.claude.use('user').catch(() => null)]);
    if (!d) { clearTimeout(slow); S.ready = true; S.status = 'local'; return changed(); }
    if (user && await user.can('data.write') === false) S.readOnly = true;
    follow(d, slow);
  };

  // Joining opens the group's space and leaves this device's own nights where they are.
  // Nothing crosses over unless the person asks for it with copyToGroup.
  S.cloud = cloud;
  S.join = async code => {
    const again = S.inGroup(); await cloud.login(code);
    if (!again) { shelf = { base, queue }; session++; load(GROUP); }
    follow(cloud.db);
  };
  S.leave = () => { session++; cloud.logout(); db = null; try { localStorage.removeItem(GROUP); } catch {} load(OWN); S.status = 'local'; S.ready = true; changed(); };
  const own = () => { const m = (read(OWN) || shelf || { base: {} }).base; return Object.fromEntries(Object.entries(m).filter(([, d]) => !d.demo)); };
  S.ownNights = () => { const now = S.all(); return Object.keys(own()).filter(id => !isPerson(id) && !now[id]).length; };
  S.copyToGroup = () => S.import({ app: 'poker-night', data: own() });

  function follow(d, slow) {
    db = d; if (!hosted) { S.status = 'connecting'; S.ready = Object.keys(S.all()).some(id => !isPerson(id)); changed(); }
    slow ||= setTimeout(() => { S.ready = true; if (S.status === 'connecting') S.status = 'offline'; changed(); }, 10000);
    const mine = ++session; sending = null;
    const take = (person, snap) => {
      if (mine !== session || (snap.metadata.fromCache && snap.empty)) return;
      replace(person, snap);
      if (!person) { if (!snap.metadata.fromCache) { clearTimeout(slow); S.status = 'cloud'; } S.ready = true; }
      changed(); if (!sending) plan(0);
    };
    const replace = (person, snap) => {
      base = Object.fromEntries(Object.entries(base).filter(([id]) => isPerson(id) !== person));
      snap.docs.forEach(x => base[(person ? '_' : '') + x.id] = x.data());
    };
    db.collection('people').onSnapshot(s => take(true, s), () => {});
    db.collection('nights').onSnapshot(s => take(false, s), () => { clearTimeout(slow); S.ready = true; S.status = 'offline'; changed(); });
    plan(0);
  }
  return S;
})();
