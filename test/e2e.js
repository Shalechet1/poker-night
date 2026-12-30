// Drives the real app in Chromium. Usage: node test/e2e.js [screenshot dir]
const { chromium } = require('playwright'), path = require('path'), A = require('assert');
const out = process.argv[2], url = 'file://' + path.join(__dirname, '..', 'index.html');
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(5000);
  const shot = async (n, full) => { if (out) await p.waitForTimeout(250), await p.screenshot({ path: `${out}/${n}.png`, fullPage: !!full });
    const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); A.ok(w <= 0, `${n} overflows by ${w}`); };
  const btn = (t, root = p) => root.getByRole('button', { name: t, exact: true });
  const card = n => p.locator('.card').filter({ hasText: n });
  const S = () => p.evaluate(() => summarize(night()));
  const sheet = p.locator('#sheet'), ok = async t => { await btn(t, sheet).click(); };
  const cash = (n, v) => p.locator('.cash > div').filter({ hasText: n }).locator('input').fill(v);

  await p.goto(url); await shot('1-empty');
  await btn('ערב חדש').click(); await shot('2-new'); await p.click('summary'); await p.fill('#nname', 'ערב חמישי'); await p.selectOption('#seats', '6'); await ok('פתח ערב');
  for (const [i, n] of [[1, 'נועה'], [3, 'יוסי'], [4, 'דנה'], [5, 'אורי']]) { await p.getByLabel(`מקום ${i} פנוי, הוסף שחקן`).click(); A.notEqual(await p.evaluate(() => document.activeElement.nodeName), 'INPUT'); await p.fill('#pname', n); await ok('הוסף לשולחן'); await ok('סיום'); }
  // the list: manual names were saved and are offered again, one tap seats them
  A.deepEqual(await p.evaluate(() => people().map(x => x.name)), ['נועה', 'יוסי', 'דנה', 'אורי']);
  // validation
  await btn('הוסף שחקן').click(); await p.fill('#pname', 'נועה'); await ok('הוסף לשולחן'); A.match(await p.textContent('#err'), /כבר יש/); await ok('סיום');
  const tap = n => card(n).click();
  await tap('אורי'); await shot('3a-act'); await p.fill('#amt', '-50'); await ok('הוסף טעינה'); A.match(await p.textContent('#err'), /שלילי/);
  await p.fill('#amt', '50.50'); await ok('הוסף טעינה'); await tap('אורי'); await p.locator('.quick button').nth(2).click(); // one tap adds 200
  A.equal((await S()).buyIn, 65050); await btn('ביטול הפעולה').click(); A.equal((await S()).buyIn, 45050);
  await tap('אורי'); await p.locator('.quick button').nth(2).click();
  await tap('אורי'); await ok('היסטוריה ותיקונים'); await sheet.locator('.log button').nth(1).click(); await p.fill('#amt', '50'); await ok('שמור'); await ok('סגור'); await ok('סגור');
  A.equal((await S()).buyIn, 65000);
  // cash-out makes the player inactive; undo brings them back; return and rebuy still possible
  await tap('יוסי'); await ok('Cash-out'); await ok('סיים לשחק'); A.match(await p.textContent('#err'), /צריך סכום/); await p.fill('#amt', '40'); await shot('3b-cash'); await ok('סיים לשחק');
  A.equal(await p.locator('.seat.out').count(), 1); await btn('ביטול הפעולה').click(); A.equal(await p.locator('.seat.out').count(), 0); A.equal((await S()).missing.length, 4);
  for (const [n, v] of [['יוסי', '40'], ['דנה', '120']]) { await tap(n); await ok('Cash-out'); await p.fill('#amt', v); await ok('סיים לשחק'); }
  A.equal(await p.locator('.seat.out').count(), 2); A.equal(await p.locator('.card.out').count(), 2);
  await tap('דנה'); await ok('חזר למשחק'); A.equal((await S()).rows.find(r => r.name === 'דנה').cash, 12000);
  await tap('דנה'); A.deepEqual(await p.locator('.quick button').allTextContents(), ['+100', '+150', '+200', '+250', '+300']); await p.locator('.quick button').first().click();
  // move: swap, then to a free seat
  await btn('שנה סדר ישיבה').click(); await p.locator('.seat', { hasText: 'נועה' }).click(); await p.locator('.seat', { hasText: 'יוסי' }).click();
  await p.locator('.seat', { hasText: 'נועה' }).click(); await p.getByLabel('מקום 6 פנוי').click(); await btn('סיום שינוי הסדר').click();
  A.deepEqual(Object.fromEntries((await S()).rows.map(r => [r.name, r.seat])), { יוסי: 1, דנה: 4, אורי: 5, נועה: 6 });
  await shot('3-table', 1); await p.reload(); await p.waitForSelector('.card'); A.equal((await S()).buyIn, 75000);
  await tap('דנה'); await ok('היסטוריה ותיקונים'); await shot('4-player'); await ok('סגור'); await ok('סגור');
  // close: blocked, stale, gap, approve
  await p.click('#tabs a:last-child'); await btn('סגור את הערב').click(); await p.waitForSelector('text=אי אפשר לסגור עדיין'); await ok('חזור להזנה');
  await cash('נועה', 'abc'); await p.waitForSelector('.cash em'); await cash('נועה', '400'); await cash('אורי', '100');
  await btn('סגור את הערב').click(); A.match(await p.textContent('#toast'), /דנה/); A.equal(await p.locator('.moves').count(), 0);
  await cash('דנה', '260'); A.ok((await S()).rows.every(r => r.finished)); await shot('5-gap', 1); A.equal((await S()).gap, 5000);
  await btn('סגור את הערב').click(); await ok('אשר וסגור את הערב'); A.match(await p.textContent('#err'), /לסמן/); await p.check('#gapok'); await ok('אשר וסגור את הערב');
  A.equal(await p.evaluate(() => night().status), 'closed'); await p.waitForSelector('text=הפער לא חולק');
  // edit after closing: approval no longer applies until balanced
  await cash('דנה', '215'); await p.waitForSelector('text=פער של'); A.equal(await p.locator('.moves').count(), 0);
  await cash('דנה', '210'); await p.waitForSelector('text=הקופה מאוזנת'); await p.evaluate(() => document.activeElement.blur());
  const s = await S(); A.ok(s.settled); A.deepEqual(Object.fromEntries(s.rows.map(r => [r.name, r.net / 100])), { יוסי: -60, דנה: 10, אורי: -250, נועה: 300 }); A.equal(await p.locator('.moves li').count(), 3);
  await shot('6-settled', 1); await btn('העתק סיכום לוואטסאפ').click(); console.log(await p.inputValue('#out')); await shot('7-text'); await ok('סגור');
  // the closed night is in the lifetime stats; tapping a player lists the nights
  await p.click('#brand'); await p.click('#tabs a:last-child'); await p.waitForSelector('.rank'); A.equal(await p.locator('.rank li').count(), 4); A.match(await p.locator('.rank li').first().textContent(), /נועה.*\+300/); await shot('8d-stats');
  await p.locator('.rank button').first().click(); await shot('8e-career'); await ok('סגור'); await btn('העתק דירוג לוואטסאפ').click(); A.match(await p.inputValue('#out'), /1\. נועה/); await ok('סגור');
  // history stays separate
  await p.click('#brand'); await btn('רשימת השחקנים').click(); await p.fill('#other', "ז'וז'ו"); await ok('הוסף לרשימה'); await p.fill('#other', "ז'וז'ו"); await ok('הוסף לרשימה'); A.match(await p.textContent('#err'), /כבר/); await p.fill('#other', 'זמני, נועה,\n אחר '); await ok('הוסף לרשימה'); A.equal(await p.locator('#sheet .log li').count(), 7); await p.getByLabel('הסר את אחר').click(); await p.getByLabel('הסר את זמני').click(); await shot('8a-people'); await ok('סגור');
  await btn('ערב חדש').click(); A.equal(await p.locator('.who :checked').count(), 4); await p.locator('.who label', { hasText: 'יוסי' }).click(); await p.fill('#other', 'לוי'); await ok('הוסף לרשימה'); await shot('8b-new'); A.equal(await p.locator('.who :checked').count(), 4);
  await ok('פתח ערב'); await p.waitForSelector('.card'); A.deepEqual((await S()).rows.map(r => r.name + r.seat), ['לוי1', 'דנה4', 'אורי5', 'נועה6']); A.equal((await S()).buyIn, 40000);
  await p.getByLabel('מקום 2 פנוי, הוסף שחקן').click(); await shot('8c-add'); await p.fill('#pbuy', '150'); await btn("ז'וז'ו", sheet).click(); A.equal((await S()).buyIn, 55000); A.equal((await S()).rows[1].name, "ז'וז'ו");
  // the dialog stays open on the next free seat with the same amount
  await p.waitForSelector('text=מי יושב במקום 3?'); A.equal(await p.inputValue('#pbuy'), '150'); await btn('יוסי', sheet).click(); A.equal((await S()).buyIn, 70000); A.equal(await p.locator('.names button').count(), 0); await ok('סיום'); A.equal((await S()).rows.length, 6);
  await p.click('#brand'); await p.waitForSelector('.nights'); A.equal(await p.locator('.nights li').count(), 2); await shot('8-home');
  await p.getByLabel('מחק את ערב פוקר').click(); await ok('ביטול'); A.equal(await p.locator('.nights li').count(), 2);
  await p.getByLabel('מחק את ערב פוקר').click(); await ok('מחק לתמיד'); A.equal(await p.locator('.nights li').count(), 1);
  // backup and restore into an empty browser; the installed app opens offline
  { const c3 = await b.newContext({ viewport: { width: 390, height: 844 } }), r = await c3.newPage(), http = require('http'), fs = require('fs');
    const srv = http.createServer((q, s) => { const f = path.join(__dirname, '..', q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/json'); s.end(fs.readFileSync(f)); });
    await new Promise(d => srv.listen(0, d)); const site = `http://localhost:${srv.address().port}/`, backup = await p.evaluate(() => JSON.stringify(Store.export()));
    await r.goto(site); await r.getByRole('button', { name: 'שחזור מגיבוי' }).click(); await r.setInputFiles('#bfile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await r.waitForSelector('text=זה לא קובץ');
    await r.setInputFiles('#bfile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) }); await r.waitForSelector('.nights'); A.equal(await r.evaluate(() => people().length), 6); A.equal(await r.locator('.nights li').count(), 1);
    await r.evaluate(() => navigator.serviceWorker.ready); await r.waitForFunction(async () => !!(await caches.match('app.js'))); await r.reload(); await new Promise(d => { srv.close(d); srv.closeAllConnections(); });
    await r.reload(); await r.waitForSelector('.nights li'); await c3.close(); }
  // finish without chips: two taps, undoable
  await p.locator('.nights a').click(); await p.waitForSelector('.cash'); 
  await p.evaluate(() => demo()); await p.waitForSelector('.card'); await tap('אורי'); await ok('סיים בלי צ׳יפים'); await ok('סיים לשחק'); { const r = (await S()).rows.find(x => x.name === 'אורי'); A.ok(r.finished); A.equal(r.cash, 0); A.equal(r.net, -35000); }
  await btn('ביטול הפעולה').click(); { const r = (await S()).rows.find(x => x.name === 'אורי'); A.ok(!r.finished); A.equal(r.cash, null); }
  // a loser leaves part of the debt in cash: refused beyond the debt, kept through undo, and the summary says who gets it
  await p.evaluate(() => { const c = Store.all()[route.id]; patch({ players: { d2: { removed: true }, d3: { removed: true } } }); });
  await tap('אורי'); await ok('סיים בלי צ׳יפים'); await p.fill('#left', '400'); await ok('סיים לשחק'); A.match(await p.textContent('#err'), /אי אפשר להשאיר/); await p.fill('#left', '200'); await shot('11-bust'); await ok('סיים לשחק');
  await btn('ביטול הפעולה').click(); A.equal((await S()).rows.find(x => x.name === 'אורי').left, 0); await tap('אורי'); await ok('סיים בלי צ׳יפים'); await p.fill('#left', '200'); await ok('סיים לשחק'); await tap('אורי'); await p.waitForSelector('text=במזומן'); await ok('סגור');
  await tap('מיכל'); await ok('Cash-out'); await p.fill('#amt', '150'); await p.fill('#left', '10'); await ok('סיים לשחק'); A.match(await p.textContent('#err'), /לא בהפסד/); await p.fill('#left', ''); await ok('סיים לשחק'); await tap('נועה'); await ok('Cash-out'); await p.fill('#amt', '400'); await ok('סיים לשחק');
  await p.click('#tabs a:last-child'); await p.waitForSelector('.notes'); A.match(await p.textContent('.notes'), /המזומן של אורי הולך ל־נועה.*200/); A.equal(await p.locator('.moves:not(.notes) li').count(), 2); await shot('12-left', 1);
  { const x = (await p.evaluate(() => summaryText(night()))).replace(/[\u2066-\u2069]/g, ""); A.match(x, /200 ₪ של אורי הולכים ל־נועה/); A.match(x, /אורי מעביר 100 ₪ ל־נועה/); A.match(x, /סך כל ההעברות: 150 ₪ \(2\)/); }
  // mid-game, whoever played in a past night is offered even if the saved list is empty; a removed name stays away
  { const x = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await x.goto(p.url().split('#')[0]);
    await x.evaluate(() => { const mk = (id, names, status) => Store.create(id, { name: id, date: '2026-01-01', seats: 9, buyin: 10000, status, createdAt: 1, updatedAt: 1, players: Object.fromEntries(names.map((name, i) => ['p' + i, { name, seat: i + 1, at: i }])), tx: {}, events: {}, cash: {} });
      mk('old', ['וו', 'שביט', 'עדי', 'כספית', 'שרון', "צ'יפי", 'פיין', "ליצ'ו", 'פז', 'אלון', 'חן', 'אביבה', 'רנה'], 'closed'); mk('now', ['עדי'], 'live'); location.hash = 'table-now'; });
    await x.waitForSelector('.card'); await x.getByRole('button', { name: 'הוסף שחקן', exact: true }).click(); A.equal(await x.locator('.names button').count(), 12); if (process.argv[2]) await x.screenshot({ path: process.argv[2] + '/13-add.png' });
    await x.locator('.names button', { hasText: 'פז' }).click(); await x.waitForFunction(() => document.querySelectorAll('.names button').length === 11); await x.fill('#pname', 'חדש'); await x.getByRole('button', { name: 'הוסף לשולחן' }).click();
    A.deepEqual(await x.evaluate(() => summarize(night()).rows.map(r => r.name).sort()), ['חדש', 'עדי', 'פז']); await x.evaluate(() => { stack = []; open({ s: 'people' }); });
    await x.getByLabel('הסר את אלון').click(); A.ok(!(await x.evaluate(() => people().map(p => p.name))).includes('אלון')); await x.evaluate(() => savePerson('אלון')); A.ok((await x.evaluate(() => people().map(p => p.name))).includes('אלון')); await x.context().close(); }
  // demo data and wide screens
  await p.evaluate(() => demo()); await p.waitForSelector('.card'); { const d = await S(); A.equal(d.buyIn, 90000); A.deepEqual(d.rows.map(r => r.finished), [false, true, false, false, false]); A.equal(d.stale.length, 1); }
  await p.setViewportSize({ width: 1280, height: 860 }); await shot('9-desktop'); await p.setViewportSize({ width: 720, height: 860 }); await shot('10-pane');
  await p.evaluate(() => patch({ seats: 14, players: Object.fromEntries([2, 5, 8, 9, 10, 11, 12, 13, 14].map(i => ['x' + i, { name: 'שחקן ארוך ' + i, seat: i, at: i }])) }));
  await p.setViewportSize({ width: 360, height: 780 }); await shot('11-full');
  A.equal((await p.evaluate(() => people())).length, 6); A.deepEqual(errs, []); console.log('E2E OK'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
