// Storage against a stand-in database: offline queue, live updates, read-only viewers.
const { chromium } = require('playwright'), path = require('path'), A = require('assert');
const url = 'file://' + path.join(__dirname, '..', 'index.html');
(async () => {
  const b = await chromium.launch(), errs = [];
  // hosted database: offline writes queue up, survive a reload, then sync; other devices show up live
  const c2 = await b.newContext({ viewport: { width: 390, height: 844 } }), q = await c2.newPage(); q.on('pageerror', e => errs.push(e.message));
  await q.addInitScript(() => {
    const key = c => c === 'nights' ? 'fakedb' : 'fakedb-' + c, load = c => JSON.parse(localStorage.getItem(key(c)) || '{}'), subs = [];
    const mrg = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' ? mrg(o[k] || {}, b[k]) : b[k]; return o; };
    const fire = c => { const docs = Object.entries(load(c)).map(([id, d]) => ({ id, data: () => d })); subs.forEach(([x, f]) => x === c && f({ docs, empty: !docs.length, metadata: { fromCache: false } })); };
    window.edit = (f, c = 'nights') => { const m = load(c); f(m); localStorage.setItem(key(c), JSON.stringify(m)); fire(c); };
    const op = (c, f) => async () => { if (localStorage.down) throw { code: 'unavailable' }; window.edit(f, c); };
    const db = { doc: p => { const [c, id] = p.split('/'); return { set: d => op(c, m => m[id] = d)(), delete: op(c, m => delete m[id]), update: d => load(c)[id] ? op(c, m => m[id] = mrg(m[id], d))() : Promise.reject({ code: 'invalid_argument' }) }; }, collection: c => ({ onSnapshot: f => { subs.push([c, f]); setTimeout(() => fire(c), 50); } }) };
    window.claude = { use: async n => n === 'db' ? db : { can: async () => localStorage.ro ? false : true } };
  });
  const srv = () => q.evaluate(() => Object.values(JSON.parse(localStorage.fakedb || '{}'))[0]);
  await q.goto(url); await q.evaluate(() => demo()); await q.waitForSelector('text=נשמר'); await q.waitForFunction(() => /נועה/.test(localStorage.fakedb));
  await q.evaluate(() => { localStorage.down = 1; addTx('d1', 7700); }); await q.waitForTimeout(800); await q.reload(); await q.waitForSelector('.card');
  A.equal(await q.evaluate(() => summarize(night()).buyIn), 97700); A.equal(Object.keys((await srv()).tx).length, 10);
  await q.evaluate(() => localStorage.removeItem('down')); await q.waitForFunction(() => Object.keys(Object.values(JSON.parse(localStorage.fakedb))[0].tx).length === 11, null, { timeout: 9000 });
  await q.evaluate(() => edit(m => Object.values(m)[0].players.d1.name = 'שם<img src=x>')); await q.waitForSelector('text=שם<img src=x>');
  await q.evaluate(() => { edit(m => m.p1 = { name: 'אלף', at: 1 }, 'people'); savePerson('בית'); }); await q.waitForFunction(() => /בית/.test(localStorage['fakedb-people'])); // people have their own collection
  A.deepEqual(await q.evaluate(() => [people().map(p => p.name), nights().length]), [['אלף', 'בית'], 1]);
  await q.evaluate(() => { localStorage.ro = 1; }); await q.reload(); await q.waitForSelector('text=צפייה בלבד'); A.equal(await q.getByRole('button', { name: 'הוסף שחקן', exact: true }).count(), 0);
  A.deepEqual(errs, []); console.log('E2E OK'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
