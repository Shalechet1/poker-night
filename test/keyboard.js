// A phone keyboard, imitated by shrinking the visual viewport: the dialog must sit above it with the field and its button in view.
const { chromium } = require('playwright'), path = require('path'), A = require('assert'), out = process.argv[2];
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 390, height: 760 } })).newPage(); p.setDefaultTimeout(5000);
  await p.addInitScript(() => { const v = new EventTarget(); Object.assign(v, { height: 760, width: 390, offsetTop: 0, scale: 1 }); Object.defineProperty(window, 'visualViewport', { value: v }); window.kb = (h, top = 0) => { v.height = 760 - h; v.offsetTop = top; v.dispatchEvent(new Event('resize')); }; });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html')); await p.evaluate(() => { savePerson('אלף'); savePerson('בית'); demo(); }); await p.waitForSelector('.card');
  const check = async (name, field, button, top = 0) => {
    await p.locator(field).focus(); await p.evaluate(t => kb(336, t), top); await p.waitForTimeout(300); if (out) await p.screenshot({ path: `${out}/kb-${name}.png` });
    const r = await p.evaluate(([f, b]) => { const q = x => { const r = x.getBoundingClientRect(); return [r.top, r.bottom]; }; return { d: q($('#sheet')), f: q($(f)), b: q([...document.querySelectorAll('#sheet button')].find(x => x.textContent.trim() === b)) }; }, [field, button]);
    const low = 760 - 336 + top + 1; for (const k of ['d', 'f', 'b']) A.ok(r[k][0] >= top && r[k][1] <= low, `${name} ${k} ${r[k]}`);
    A.ok(r.d[1] - r.d[0] <= 424 * 0.75 + 1, `${name} too tall`); await p.evaluate(() => kb(0)); };
  await p.locator('.card').first().click(); await check('rebuy', '#amt', 'הוסף טעינה'); await check('scrolled', '#amt', 'הוסף טעינה', 60);
  await p.locator('#sheet').getByRole('button', { name: 'Cash-out' }).click(); await check('cash', '#amt', 'סיים לשחק'); await p.evaluate(() => { stack = []; drawSheet(); });
  await p.getByRole('button', { name: 'הוסף שחקן', exact: true }).click(); await check('name', '#pname', 'הוסף לשולחן');
  await p.locator('#pbuy').focus(); await p.evaluate(() => kb(336)); await p.waitForTimeout(300); A.ok(await p.evaluate(() => $('#pbuy').getBoundingClientRect().bottom < 424));
  console.log('OK'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
