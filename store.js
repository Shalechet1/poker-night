// Storage. Every change is a small patch applied at once on screen, kept in this
// browser, and sent to the artifact's database: one document per night in `nights`,
// one per regular player in `people` (kept here under ids that start with '_').
// Unsent changes wait in `queue` and survive a reload.
const Store = (() => {
  const KEY = 'poker-night.v1';
  let base = {}, queue = {}, sending = null, db = null, timer = 0, retry = 0, joining = false;
  const S = { ready: false, readOnly: false, status: '', onchange() {}, onerror() {} };
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { base = s.base || {}; queue = s.queue || {}; joining = !!s.joining; } } catch {}
  const hosted = !!(window.claude && window.claude.use), cloud = typeof Cloud === 'object' && Cloud.available ? Cloud : null;
  const synced = () => hosted || !!cloud?.linked();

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
    try { localStorage.setItem(KEY, JSON.stringify({ base, queue: q, joining })); S.localOk = true; } catch { S.localOk = false; }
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
      if (isPerson(id)) { if (d.name && !names.has(d.name)) { push(id, { set: { name: String(d.name), at: Number(d.at) || 0 } }); names.add(d.name); people++; } }
      else if (Number.isInteger(d.seats) && d.players && (!now[id] || (d.updatedAt || 0) > (now[id].updatedAt || 0))) { push(id, { set: d }); nights++; }
    }
    return { nights, people };
  };

  const plan = ms => { if (db && !joining) { clearTimeout(timer); timer = setTimeout(send, ms); } };
  async function send() {
    if (sending || !db) return;
    const id = Object.keys(queue)[0];
    if (!id) return;
    sending = { id, op: queue[id] }; delete queue[id];
    const { op } = sending, ref = db.doc(isPerson(id) ? 'people/' + id.slice(1) : 'nights/' + id);
    try {
      await (op.del ? ref.delete() : op.set ? ref.set(op.set) : ref.update(op.patch));
      base = { ...base }; apply(base, id, op); sending = null; retry = 0;
    } catch (e) {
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

  // Joining the group: what is on this phone is added to what the group already has.
  S.cloud = cloud;
  S.join = async code => { await cloud.login(code); if (S.status !== 'signin') joining = true; follow(cloud.db); };
  S.leave = () => { base = S.all(); queue = {}; joining = false; cloud.logout(); db = null; S.status = 'local'; changed(); };

  function follow(d, slow) {
    db = d; if (!hosted) { S.status = 'connecting'; S.ready = Object.keys(S.all()).some(id => !isPerson(id)); changed(); }
    slow ||= setTimeout(() => { S.ready = true; if (S.status === 'connecting') S.status = 'offline'; changed(); }, 10000);
    const first = {};
    const take = (person, snap) => {
      if (snap.metadata.fromCache && snap.empty) return;
      if (joining) {
        first[person] = snap; if (!first[true] || !first[false]) return;
        const mine = S.all(); base = {}; queue = {}; replace(true, first[true]); replace(false, first[false]); joining = false;
        S.import({ app: 'poker-night', data: mine });
      } else replace(person, snap);
      if (!person || !hosted) { if (!snap.metadata.fromCache) { clearTimeout(slow); S.status = 'cloud'; } }
      if (!person) S.ready = true;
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
