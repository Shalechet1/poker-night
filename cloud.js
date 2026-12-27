// The group's shared database: Firebase Realtime Database over plain HTTP, no library.
// One account serves the whole group; its password is the group code. It offers the
// same small interface as the artifact database, so store.js treats both alike.
const Cloud = (() => {
  const KEY = 'poker-night.cloud', EMAIL = 'group@example.com', conf = typeof CLOUD_CONFIG === 'object' ? CLOUD_CONFIG : {};
  const AUTH = conf.authURL || 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword';
  const TOKEN = conf.tokenURL || 'https://securetoken.googleapis.com/v1/token';
  const root = String(conf.databaseURL || '').replace(/\/+$/, '');
  const C = { available: !window.claude && !!conf.apiKey && !!root, onstate() {} };
  let refresh = '', id = '', expires = 0, asking = null, streams = [];
  try { refresh = localStorage.getItem(KEY) || ''; } catch {}
  const limit = () => AbortSignal.timeout(conf.timeout || 15000); // weak networks may never answer
  C.linked = () => C.available && !!refresh;
  const keep = (r, t, secs) => { refresh = r; id = t; expires = Date.now() + (Number(secs) - 120) * 1000; try { localStorage.setItem(KEY, r); } catch {} };
  const forget = () => { refresh = id = ''; try { localStorage.removeItem(KEY); } catch {} };
  const post = async (url, body, type) => {
    let r; try { r = await fetch(url + '?key=' + encodeURIComponent(conf.apiKey), { method: 'POST', headers: { 'content-type': type }, body, signal: limit() }); } catch { throw { code: 'unavailable' }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: r.status >= 500 ? 'unavailable' : 'auth', reason: String(j.error?.message || '') };
    return j;
  };
  const quiet = () => { streams.forEach(s => s.stop()); streams = []; };
  C.login = async code => { const j = await post(AUTH, JSON.stringify({ email: EMAIL, password: code, returnSecureToken: true }), 'application/json'); quiet(); keep(j.refreshToken, j.idToken, j.expiresIn); };
  C.logout = () => { quiet(); forget(); };

  function token(force) {
    if (!force && id && Date.now() < expires) return Promise.resolve(id);
    return asking ||= (async () => {
      if (!refresh) throw { code: 'unavailable' };
      try { const j = await post(TOKEN, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(refresh), 'application/x-www-form-urlencoded'); keep(j.refresh_token, j.id_token, j.expires_in); return id; }
      catch (e) { // the code was changed: unsent changes stay queued until someone types the new one
        if (e.code === 'auth' && /TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_DISABLED|USER_NOT_FOUND/.test(e.reason)) { C.onstate('signin'); }
        throw { code: 'unavailable' };
      }
    })().finally(() => { asking = null; });
  }
  async function call(method, path, body, again) {
    const t = await token(again); let r;
    try { r = await fetch(`${root}/${path}.json?auth=${encodeURIComponent(t)}&print=silent`, { method, body: body && JSON.stringify(body), signal: limit() }); } catch { throw { code: 'unavailable' }; }
    if (r.ok) return;
    if (r.status === 401 && !again) return call(method, path, body, true);
    throw { code: r.status === 401 || r.status === 400 ? 'invalid_argument' : 'unavailable' };
  }
  // {tx: {a: {void: true}}} becomes {'tx/a/void': true}: only those fields change, so two phones can edit one night
  const leaves = (o, at = '', out = {}) => { for (const k in o) { const v = o[k]; v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, at + k + '/', out) : out[at + k] = v; } return out; };
  const put = (tree, path, v) => { if (!path.length) return v; const o = { ...(tree && typeof tree === 'object' ? tree : {}) }, [k, ...rest] = path, x = put(o[k], rest, v); if (x === null || x === undefined) delete o[k]; else o[k] = x; return o; };

  function listen(name, next) {
    let es, tree = null, wait = 1000, timer, seen = 0, dead = false;
    const parts = p => p.split('/').filter(Boolean);
    const emit = () => { const docs = Object.entries(tree || {}).map(([i, d]) => ({ id: i, data: () => d })); next({ docs, empty: !docs.length, metadata: { fromCache: false } }); };
    const later = () => { es?.close(); es = null; if (dead) return; C.onstate('offline'); clearTimeout(timer); timer = setTimeout(open, wait); wait = Math.min(wait * 2, 30000); };
    async function open(force) {
      clearTimeout(timer); es?.close(); es = null; seen = Date.now(); let t;
      try { t = await token(force === true); } catch { return later(); }
      if (dead) return;
      const mine = es = new EventSource(`${root}/${name}.json?auth=${encodeURIComponent(t)}`);
      const on = (type, f) => mine.addEventListener(type, e => { if (mine === es) { seen = Date.now(); f(e); } });
      on('put', e => { const m = JSON.parse(e.data); tree = put(tree, parts(m.path), m.data); wait = 1000; emit(); });
      on('patch', e => { const m = JSON.parse(e.data); for (const k in m.data) tree = put(tree, [...parts(m.path), ...parts(k)], m.data[k]); emit(); });
      on('keep-alive', () => {});
      on('auth_revoked', () => open(true)); on('cancel', later);
      mine.onerror = () => { if (mine === es) { id = ''; later(); } };
    }
    const wake = () => { if (document.visibilityState === 'visible' && (!es || Date.now() - seen > 45000)) { wait = 1000; open(); } }; // phones drop connections in the background
    document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
    const watch = setInterval(() => { if (document.visibilityState === 'visible' && es && Date.now() - seen > 75000) later(); }, 15000); // the server speaks every 30 s
    const s = { stop() { dead = true; clearInterval(watch); clearTimeout(timer); es?.close(); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); } };
    streams.push(s); open();
  }
  C.db = {
    doc: path => ({ set: d => call('PUT', path, d), update: d => call('PATCH', path, leaves(d)), delete: () => call('DELETE', path) }),
    collection: name => ({ onSnapshot: next => listen(name, next) }),
  };
  return C;
})();
