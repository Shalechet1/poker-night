// Two phones and one shared database, against a stand-in for Firebase that enforces firebase-rules.json's intent.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), A = require('assert'), dir = path.join(__dirname, '..');
let tree = { nights: {}, people: {} }, code = 'secret-code', gen = 1, down = false, subs = [];
const at = (o, p) => p.reduce((x, k) => x?.[k], o), setAt = (o, p, v) => { const last = p.pop(), t = p.reduce((x, k) => x[k] ||= {}, o); if (v === null) delete t[last]; else t[last] = v; };
const srv = http.createServer((q, s) => { let body = ''; q.on('data', d => body += d).on('end', () => {
  const u = new URL(q.url, 'http://x'), send = (c, j) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(j)); };
  if (u.pathname === '/login') return JSON.parse(body).password === code ? send(200, { idToken: 't' + gen, refreshToken: 'r-' + code, expiresIn: '3600' }) : send(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
  if (u.pathname === '/token') return down ? undefined /* never answers */ : body.endsWith('r-' + code) ? send(200, { id_token: 't' + gen, refresh_token: 'r-' + code, expires_in: '3600' }) : send(400, { error: { message: 'TOKEN_EXPIRED' } });
  if (u.pathname.startsWith('/db/')) {
    if (down) return q.socket.destroy(); if (u.searchParams.get('auth') !== 't' + gen) return send(401, { error: 'Auth token is expired' });
    const p = u.pathname.slice(4, -5).split('/');
    if (q.method === 'GET') { s.writeHead(200, { 'content-type': 'text/event-stream' }); const x = { s, c: p[0] }; subs.push(x); s.on('close', () => subs = subs.filter(y => y !== x)); return s.write(`event: put\ndata: ${JSON.stringify({ path: '/', data: Object.keys(tree[p[0]]).length ? tree[p[0]] : null })}\n\n`); }
    const next = structuredClone(tree), v = body && JSON.parse(body);
    if (q.method === 'PATCH') for (const k in v) setAt(next, [...p, ...k.split('/')], v[k]); else setAt(next, [...p], q.method === 'PUT' ? JSON.parse(body, (k, x) => x && typeof x === 'object' && !Object.keys(x).length ? undefined : x) : null);
    const d = at(next, p); if (d && (!d.name || (p[0] === 'nights' && !(d.seats && d.createdAt)))) return send(401, { error: 'Permission denied' });
    tree = next; subs.filter(x => x.c === p[0]).forEach(x => x.s.write(q.method === 'PATCH' ? `event: patch\ndata: ${JSON.stringify({ path: '/' + p[1], data: v })}\n\n` : `event: put\ndata: ${JSON.stringify({ path: '/' + p[1], data: d ?? null })}\n\n`));
    s.writeHead(204); return s.end();
  }
  const f = path.join(dir, u.pathname === '/' ? 'index.html' : path.basename(u.pathname)); if (!fs.existsSync(f)) return send(404, {});
  s.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/json' });
  s.end(f.endsWith('cloud-config.js') ? `const CLOUD_CONFIG = { apiKey: 'k', databaseURL: location.origin + '/db/', authURL: '/login', tokenURL: '/token', timeout: 1500 };` : fs.readFileSync(f)); }); });
const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('timed out: ' + what); };
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch(), errs = [];
  const phone = async () => { const p = await (await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(6000); await p.goto(url); return p; };
  const join = async (p, c) => { await p.getByRole('button', { name: 'התחבר לקבוצה' }).click(); await p.fill('#code', c); await p.getByRole('button', { name: 'התחבר', exact: true }).click(); };
  const mk = (p, id, name, x = 1) => p.evaluate(([id, name, x]) => Store.create(id, { name, date: '2026-01-0' + x, seats: 8, buyin: 10000, status: 'live', createdAt: x, updatedAt: x, players: { a: { name: 'אלף', seat: 1, at: 1 } }, tx: {}, events: {}, cash: {} }), [id, name, x]);
  const a = await phone(), c = await phone();
  await mk(a, 'n1', 'של הראשון'); await a.evaluate(() => { savePerson('אלף'); savePerson('בית'); }); await mk(c, 'n2', 'של השני', 2); await c.evaluate(() => { savePerson('אלף'); savePerson('גימל'); });
  await join(a, 'nope'); await a.waitForSelector('text=הקוד לא נכון'); A.deepEqual(tree.nights, {}); await a.fill('#code', code); await a.getByRole('button', { name: 'התחבר', exact: true }).click();
  await until(() => tree.nights.n1 && Object.keys(tree.people).length === 2, 'first upload'); await join(c, code);
  await until(() => tree.nights.n2, 'second upload'); await until(() => a.evaluate(() => nights().length === 2 && people().length === 3), 'merge on first phone'); await until(() => c.evaluate(() => nights().length === 2 && people().length === 3), 'merge on second phone');
  // both edit one night at the same moment: nothing is lost
  await Promise.all([a.evaluate(() => Store.patch('n1', { tx: { x1: { p: 'a', type: 'initial', amount: 100, at: 1 } } })), c.evaluate(() => Store.patch('n1', { tx: { x2: { p: 'a', type: 'rebuy', amount: 200, at: 2 } } }))]);
  for (const p of [a, c]) await until(() => p.evaluate(() => summarize(Store.all().n1).buyIn === 300), 'concurrent edits');
  // offline: work goes on, survives a reload, and is sent later; expired tokens are renewed
  down = true; subs.forEach(x => x.s.destroy()); await a.evaluate(() => Store.patch('n1', { tx: { x3: { p: 'a', type: 'rebuy', amount: 400, at: 3 } } })); await a.waitForTimeout(700); await a.reload(); A.equal(await a.evaluate(() => summarize(Store.all().n1).buyIn), 700);
  gen++; down = false; await until(() => tree.nights.n1.tx.x3, 'offline change sent'); await until(() => c.evaluate(() => summarize(Store.all().n1).buyIn === 700), 'seen by other phone');
  // deletion reaches the other phone, and a late edit cannot bring half a night back
  await c.evaluate(() => Store.remove('n2')); await until(() => a.evaluate(() => nights().length === 1), 'deletion'); await a.evaluate(() => { Store.patch('n2', { name: 'חצי' }); }); await until(() => a.evaluate(() => !Store.pending), 'late edit dropped'); A.ok(!tree.nights.n2);
  // the code is changed: nothing is lost, the new code resumes
  code = 'new-code'; gen++; subs.forEach(x => x.s.destroy()); await a.evaluate(() => Store.patch('n1', { name: 'שם חדש' })); await until(() => a.evaluate(() => Store.status === 'signin'), 'asks for the new code'); A.notEqual(tree.nights.n1.name, 'שם חדש');
  await a.evaluate(() => { location.hash = 'home'; }); await join(a, code); await until(() => tree.nights.n1.name === 'שם חדש', 'queued change after new code');
  // leaving keeps a copy and stops sharing
  await a.waitForFunction(() => !Store.pending && Store.status === 'cloud'); await a.getByRole('button', { name: 'קבוצה משותפת' }).click(); await a.getByRole('button', { name: 'נתק את הטלפון הזה' }).click(); await a.evaluate(() => Store.patch('n1', { name: 'פרטי' })); await a.waitForTimeout(900);
  A.equal(tree.nights.n1.name, 'שם חדש'); A.equal(await a.evaluate(() => nights()[0].name), 'פרטי');
  A.deepEqual(errs, []); console.log('OK'); await b.close(); srv.close(); srv.closeAllConnections();
})().catch(e => { console.error(e); process.exit(1); });
