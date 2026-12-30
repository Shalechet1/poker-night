const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join('') + Date.now().toString(36);
const money = (a, sign) => `<bdi dir="ltr" class="m">${fmt(a, sign)}</bdi>`;
const plain = (a, sign) => '\u2066' + fmt(a, sign) + '\u2069';
const two = n => String(n).padStart(2, '0');
const clock = t => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const dateText = s => { const [y, m, d] = String(s).split('-').map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
const tone = n => n > 0 ? 'win' : n < 0 ? 'loss' : 'even';
const val = a => a == null ? '' : fmt(a).replace(' ₪', '');

let route = { v: 'home' }, stack = [], moving = null, cashErr = {}, sheetKey = '';
const W = () => Store.readOnly ? 'hidden' : '';
const night = () => { const n = Store.all()[route.id]; return n ? { id: route.id, ...n } : null; };
const patch = p => Store.patch(route.id, p);
const nights = () => Object.entries(Store.all()).filter(([id]) => id[0] !== '_').map(([id, n]) => ({ id, ...n }))
  .sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || String(b.date).localeCompare(a.date) || b.createdAt - a.createdAt);

const lastNight = () => nights().filter(n => !n.demo).sort((x, y) => y.createdAt - x.createdAt)[0];
// Everyone we know: the saved list in its order, then whoever played in a past night.
// A name taken off the list stays in the store as hidden, so old nights do not bring it back.
const saved = () => Object.entries(Store.all()).filter(([id]) => id[0] === '_').map(([id, p]) => ({ id, name: String(p.name), at: p.at || 0, hidden: !!p.hidden })).sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
const people = () => {
  const list = saved(), seen = new Set(list.filter(p => p.hidden).map(p => p.name)), all = list.filter(p => !p.hidden);
  for (const n of nights()) if (!n.demo) for (const p of Object.values(n.players || {})) if (!p.removed) all.push({ id: '_y' + [...String(p.name)].map(c => c.codePointAt(0).toString(36)).join('-'), name: String(p.name), at: 0 });
  return all.filter(p => !seen.has(p.name) && seen.add(p.name));
};
const namesIn = text => [...new Set(String(text).split(/[,\n;]+/).map(x => x.trim().slice(0, 24)).filter(Boolean))]; // "a, b, c" or one per line
function savePerson(name) {
  const all = saved(), old = all.filter(p => p.name === name); if (old.some(p => !p.hidden)) return;
  Store.create(old[0]?.id || '_' + uid(), { name, at: Math.max(Date.now(), ...all.map(p => p.at + 1)) });
}

/* ---------- keeps nodes (and focus, taps, half-typed text) across redraws ---------- */
function morph(a, b) {
  const A = [...a.childNodes], B = [...b.childNodes];
  B.forEach((n, i) => {
    const o = A[i];
    if (!o) return a.append(n);
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || (o.dataset?.k !== n.dataset?.k)) return o.replaceWith(n);
    if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
    if (o.nodeType !== 1) return;
    const newValue = n.getAttribute('value') !== o.getAttribute('value');
    for (const x of [...o.attributes]) if (!n.hasAttribute(x.name) && x.name !== 'open') o.removeAttribute(x.name);
    for (const x of n.attributes) if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value);
    if (o.nodeName === 'INPUT' && newValue && o !== document.activeElement) o.value = n.getAttribute('value') ?? '';
    morph(o, n);
  });
  A.slice(B.length).forEach(n => n.remove());
}
const into = (el, html) => { const t = document.createElement(el.nodeName); t.innerHTML = html; morph(el, t); };

/* ---------- toast ---------- */
let toastTimer, undoFn = null;
function toast(text, bad, undo) {
  const t = $('#toast'); undoFn = undo;
  t.className = bad ? 'bad' : '';
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button data-a="undo">ביטול הפעולה</button>' : ''}`;
  try { t.hidePopover(); } catch {} try { t.showPopover(); } catch {}
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { try { t.hidePopover(); } catch {} }, undo ? 7000 : bad ? 5000 : 2800);
}

/* ---------- seats, evenly spaced along the edge of a table with round ends ---------- */
const wide = matchMedia('(min-width:640px)');
function seatPoints(n) {
  const [w, h] = wide.matches ? [2.3, 1] : [1, n > 10 ? 1.95 : 1.5], r = Math.min(w, h) * 0.8, path = [[0, -h]]; // same ratios as .ring in the CSS
  [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].forEach(([x, y, from]) => {
    for (let d = 0; d <= 90; d += 3) { const t = (from + d) * Math.PI / 180; path.push([x * (w - r) + Math.cos(t) * r, y * (h - r) + Math.sin(t) * r]); }
  });
  path.push([0, -h]);
  const step = path.map((p, i) => i ? Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), len = step.reduce((a, b) => a + b, 0);
  return Array.from({ length: n }, (_, k) => {
    let left = len * k / n, i = 1; while (left > step[i]) left -= step[i++];
    const f = left / step[i], [p, q] = [path[i - 1], path[i]];
    return [50 + (p[0] + (q[0] - p[0]) * f) / w * 50, 50 + (p[1] + (q[1] - p[1]) * f) / h * 50];
  });
}

/* ---------- screens ---------- */
// Which nights are on screen: the group's or only this device's.
const space = () => !Store.cloud ? '' : Store.inGroup()
  ? `<div class="space group"><span><b>הקבוצה</b> הנתונים משותפים לכל מי שמחובר לקבוצה.</span><button data-a="open" data-s="cloud">${Store.status === 'signin' ? 'הזן קוד חדש' : 'ניהול'}</button></div>`
  : `<div class="space"><span><b>המכשיר שלי</b> הנתונים נשמרים רק כאן.</span><button data-a="open" data-s="cloud">התחבר לקבוצה</button></div>`;
function home() {
  const list = nights();
  if (!list.length) return `${space()}<section class="empty">
    <svg viewBox="0 0 260 330" aria-hidden="true"><defs><linearGradient id="rl" x2="0" y2="1"><stop stop-color="#4a5055"/><stop offset="1" stop-color="#15181a"/></linearGradient><radialGradient id="fl" cy=".4"><stop stop-color="#23905c"/><stop offset="1" stop-color="#0b4a2d"/></radialGradient></defs>
    <rect x="22" y="12" width="216" height="306" rx="100" fill="url(#rl)"/><rect x="35" y="25" width="190" height="280" rx="88" fill="url(#fl)"/><rect x="50" y="40" width="160" height="250" rx="74" fill="none" stroke="#fff" stroke-opacity=".16"/>
    <rect x="78" y="146" width="104" height="38" rx="19" fill="#072a19"/><text x="130" y="172" font-size="21" font-weight="800" text-anchor="middle" fill="#ffd84d" direction="ltr">0 ₪</text>
    ${[[130, 26], [34, 100], [226, 100], [34, 226], [226, 226], [130, 304]].map(([x, y]) => `<rect x="${x - 32}" y="${y - 16}" width="64" height="32" rx="8" fill="#1b1e21" stroke="#3b4146"/><rect x="${x - 19}" y="${y - 7}" width="38" height="5" rx="2.5" fill="#e9ecee"/><rect x="${x - 12}" y="${y + 3}" width="24" height="5" rx="2.5" fill="#5fd8f0"/>`).join('')}</svg>
    <h1>השולחן מוכן</h1><p>פתח ערב, הושב את החברים ותעד כל קנייה. בסוף תקבל רשימה קצרה של מי מעביר למי.</p>
    <div class="row" ${W()}><button class="gold big" data-a="open" data-s="new">ערב חדש</button><button class="big" data-a="open" data-s="people">רשימת השחקנים</button></div>${Store.hosted ? '' : '<button class="link" data-a="open" data-s="backup">שחזור מגיבוי</button>'}<button class="link" data-a="demo" ${W()}>טען ערב לדוגמה</button></section>`;
  return `${space()}<section class="page"><div class="head"><h1>הערבים שלנו</h1><div class="row" ${W()}>${Store.hosted ? '' : '<button class="big" data-a="open" data-s="backup">גיבוי</button>'}<button class="big" data-a="open" data-s="people">רשימת השחקנים</button><button class="gold big" data-a="open" data-s="new">ערב חדש</button></div></div>
    <ul class="nights">${list.map(n => {
      const s = summarize(n), top = s.complete && s.rows.reduce((a, b) => b.net > (a ? a.net : 0) ? b : a, null);
      const bad = n.status === 'closed' && !s.settled;
      return `<li data-k="${n.id}"><a href="#${n.status === 'closed' ? 'summary' : 'table'}-${n.id}"><b>${esc(n.name)}</b>
        <span class="tag ${n.status === 'closed' ? bad ? 'warn' : '' : 'live'}">${n.status === 'closed' ? bad ? 'דורש תיקון' : 'נסגר' : 'פתוח'}</span>
        <span class="dim">${dateText(n.date)}, ${s.rows.length === 1 ? 'שחקן אחד' : s.rows.length + ' שחקנים'}</span>
        <span class="pot">${money(s.buyIn)}</span>
        <span class="dim">${top ? `המרוויח הגדול: ${esc(top.name)} ${money(top.net, 1)}` : ''}</span></a>
        <button class="quiet" data-a="askDelNight" data-id="${n.id}" ${W()} aria-label="מחק את ${esc(n.name)}">מחק</button></li>`;
    }).join('')}</ul></section>`;
}

const share = p => Math.round(p.wins / p.games.length * 100);
const played = k => k === 1 ? 'ערב אחד' : k + ' ערבים';
let year = '';
const statNights = () => nights().filter(n => !year || String(n.date).startsWith(year));
function stats() {
  const years = [...new Set(nights().filter(n => n.status === 'closed' && !n.demo).map(n => String(n.date).slice(0, 4)))].sort().reverse();
  if (!years.includes(year)) year = '';
  const s = playerStats(statNights()), max = Math.max(1, ...s.players.map(p => Math.abs(p.net)));
  const note = s.skipped ? `<p class="warnt">${s.skipped === 1 ? 'ערב סגור אחד לא נספר' : s.skipped + ' ערבים סגורים לא נספרו'}, כי יש בהם פער או סכום חסר.</p>` : '';
  if (!s.count) return `${space()}<section class="page"><h1>סטטיסטיקה</h1><p>כל ערב שתסגור ייכנס לכאן לבד, עם התוצאות של כל שחקן.</p>${note}<a class="btn gold big" href="#home">לכל הערבים</a></section>`;
  return `${space()}<section class="page"><div class="head"><h1>סטטיסטיקה</h1>${years.length > 1 ? `<select id="year" aria-label="תקופה"><option value="">כל הזמנים</option>${years.map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>` : ''}</div>
    <p class="dim">${played(s.count)}, ${money(s.pot)} עברו בשולחן. לחיצה על שחקן מציגה את כל התוצאות שלו.</p>${note}
    <ol class="rank">${s.players.map((p, i) => `<li data-k="${esc(p.name)}"><button data-a="open" data-s="career" data-p="${esc(p.name)}"><span class="place">${i + 1}</span><b>${esc(p.name)}</b><strong class="${tone(p.net)}">${money(p.net, 1)}</strong>
      <span class="dim">${played(p.games.length)}, ${share(p)}% ברווח, ממוצע ${money(p.average, 1)}</span><i class="${tone(p.net)}" style="width:${(Math.abs(p.net) / max * 100).toFixed(1)}%"></i></button></li>`).join('')}</ol>
    <div class="row"><button class="big" data-a="copyStats">העתק דירוג לוואטסאפ</button></div></section>`;
}

function status(r) { return r.finished ? `<span class="tag done">סיים ב־${clock(r.finishedAt)}</span>` : '<span class="tag live">פעיל</span>'; }

function table(n, s) {
  const pts = seatPoints(n.seats), bySeat = {}; s.rows.forEach(r => bySeat[r.seat] = r);
  const out = s.rows.reduce((t, r) => t + (n.status !== 'closed' && r.finished && r.cash || 0), 0); // chips that already left the table
  const none = s.rows.filter(r => !r.hasInitial).length, src = moving && s.rows.find(r => r.id === moving.p);
  const seat = (r, i, xy) => {
    const pos = xy ? `style="left:${xy[0].toFixed(2)}%;top:${xy[1].toFixed(2)}%"` : '';
    if (!r) return `<button class="seat free" data-k="f${i}" data-a="seat" data-i="${i}" ${pos} ${Store.readOnly ? 'disabled' : ''} aria-label="מקום ${i} פנוי${moving ? '' : ', הוסף שחקן'}"><i>${moving ? 'פנוי' : '+'}</i></button>`;
    return `<button class="seat ${r.finished ? 'out' : ''} ${src && src.id === r.id ? 'picked' : ''}" data-k="p${r.id}" data-a="seat" data-i="${i}" data-p="${r.id}" ${pos}
      aria-label="${esc(r.name)}, ${i ? 'מקום ' + i : 'ללא מקום'}, ${r.finished ? 'סיים לשחק' : 'פעיל'}, השקיע ${fmt(r.total)}"><b>${esc(r.name)}</b><i>${money(r.total)}</i>${r.finished ? '<small>סיים</small>' : ''}</button>`;
  };
  const nowhere = s.rows.filter(r => !r.seat);
  return `<div class="room"><section class="felt" aria-label="שולחן">
      <div class="ring ${n.seats > 10 ? 'many' : ''}"><div class="rail"><div class="cloth"></div></div>
        <div class="middle"><div class="potbox"><span>כסף על השולחן</span><strong>${money(s.buyIn - out)}</strong></div>
          <svg viewBox="0 0 92 26" aria-hidden="true">${['#d23b3b', '#8f979c', '#3f9fe0', '#7fbf2f'].map((c, i) => `<g transform="translate(${13 + i * 22} 13)"><circle r="11.5" fill="${c}"/><circle r="9.5" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="4 5.95"/><circle r="6.5" fill="${c}" stroke="#fff" stroke-opacity=".6"/></g>`).join('')}</svg>
          <p>${out ? `נכנסו ${money(s.buyIn)}<br>יצאו עם שחקנים שסיימו ${money(out)}<br>` : ''}${s.rows.length ? `${s.active} פעילים מתוך ${s.rows.length}` : 'לחץ על מקום פנוי כדי להושיב שחקן'}</p></div>
        ${pts.map((xy, k) => seat(bySeat[k + 1], k + 1, xy)).join('')}</div>
      ${nowhere.length ? `<div class="nowhere"><span>ללא מקום:</span>${nowhere.map(r => seat(r, 0)).join('')}</div>` : ''}
      ${moving ? `<p class="hint">${src ? `לאן להעביר את ${esc(src.name)}? לחיצה על שחקן אחר תחליף ביניהם.` : 'בחר את השחקן שרוצים להזיז.'}</p>` : ''}
      <div class="row center" ${W()}>${moving ? '<button class="gold" data-a="stopMove">סיום שינוי הסדר</button>' :
        `<button class="gold" data-a="open" data-s="add">הוסף שחקן</button>${s.rows.length ? '<button data-a="move">שנה סדר ישיבה</button>' : ''}<button data-a="open" data-s="edit">הגדרות הערב</button>`}</div>
    </section>
    <section class="players"><div class="head"><h2>שחקנים</h2>${s.rows.length ? `<a class="btn" href="#summary-${n.id}">${n.status === 'closed' ? 'לסיכום' : 'לסיום הערב'}</a>` : ''}</div>
      ${none > 1 ? `<button class="wide" data-a="buyAll" ${W()}>${none} שחקנים נכנסים עם ${money(n.buyin)} כל אחד</button>` : ''}
      ${s.rows.map(r => card(n, r)).join('') || '<p class="dim">עוד אין שחקנים בערב הזה.</p>'}</section></div>`;
}

function card(n, r) {
  const buys = r.tx.filter(t => !t.void);
  return `<button class="card ${r.finished ? 'out' : ''}" data-k="${r.id}" data-a="tap" data-p="${r.id}"><b>${esc(r.name)}</b><strong>${money(r.total)}</strong>
    <span class="dim">${buys.length > 1 ? `<bdi dir="ltr">${buys.map(t => val(t.amount)).join(' + ')}</bdi>` : buys.length ? '' : 'עוד לא נכנס'}</span>
    <span class="dim">${r.stale ? 'חזר למשחק' : r.cash !== null ? `יצא עם ${money(r.cash)}` : r.finished ? 'סיים, חסר Cash-out' : ''}</span></button>`;
}

function summary(n, s) {
  if (!s.rows.length) return `<section class="page"><h1>סיום הערב</h1><p>עוד אין שחקנים בערב הזה.</p><a class="btn gold" href="#table-${n.id}">חזרה לשולחן</a></section>`;
  const closed = n.status === 'closed', max = Math.max(1, ...s.rows.map(r => Math.abs(r.net || 0)));
  const name = id => s.rows.find(r => r.id === id)?.name;
  let verdict;
  if (s.missing.length) verdict = ['wait', `חסר Cash-out של ${s.missing.length === 1 ? 'שחקן אחד' : s.missing.length + ' שחקנים'}`, `${esc(s.missing.map(r => r.name).join(', '))}. ${s.gap < 0 ? `נותרו ${money(-s.gap)} בקופה לחלוקה.` : s.gap > 0 ? `כבר עכשיו הסכומים גבוהים מהקופה ב־${money(s.gap)}.` : 'הסכומים שהוזנו כבר שווים לכל הקופה.'}`];
  else if (s.gap) verdict = ['bad', `פער של ${money(Math.abs(s.gap))} בקופה`, `נכנסו ${money(s.buyIn)} ויצאו ${money(s.cashOut)}. ${s.gap > 0 ? 'יצא יותר כסף ממה שנכנס: אולי חסרה קנייה או טעינה, או שנספרו ז׳יטונים מיותרים.' : 'יצא פחות כסף ממה שנכנס: אולי ספירת ז׳יטונים חסרה, או שנרשמה טעינה מיותרת.'}${s.gapApproved ? ' <b>הפער אושר על ידי המארגן.</b>' : ''}`];
  else if (s.stale.length) verdict = ['wait', 'הקופה מאוזנת, אבל יש Cash-out לבדיקה', 'הסכומים המסומנים הוזנו לפני שהשחקן חזר למשחק.'];
  else verdict = ['good', 'הקופה מאוזנת', `נכנסו ויצאו ${money(s.buyIn)}.`];
  const split = splitCash(s.settled ? settle(s.rows) : [], s.settled ? s.rows : []), transfers = split.moves, real = transfers.filter(t => t.from && t.to), open = transfers.filter(t => !t.from || !t.to);
  return `<section class="page"><div class="head"><h1>${closed ? 'סיכום הערב' : 'סיום הערב'}</h1><span class="dim">${dateText(n.date)}</span></div>
    <div class="verdict ${verdict[0]}" role="status"><h2>${verdict[1]}</h2><p>${verdict[2]}</p>
      ${s.suspects.length ? `<h3>כדאי לבדוק</h3><ul>${s.suspects.map(x => `<li><button class="link" data-a="open" data-s="player" data-p="${x.p}">${esc(x.text)}</button></li>`).join('')}</ul>` : ''}</div>
    <div class="cols"><div>
    <h2>כמה ז׳יטונים נשארו לכל אחד?</h2><p class="dim">שווי הז׳יטונים בסיום, בשקלים. כולל מי שעזב מוקדם.</p>
    <div class="cash">${s.rows.map(r => `<div data-k="${r.id}" class="${r.finished ? 'out' : ''} ${r.cash === null ? 'miss' : ''}">
      <label for="c-${r.id}"><b>${esc(r.name)}</b><small>${r.finished ? `סיים ב־${clock(r.finishedAt)}, ` : ''}השקיע ${money(r.total)}</small>${r.left ? `<small>השאיר ${money(r.left)} במזומן</small>` : ''}</label>
      <input id="c-${r.id}" data-cash="${r.id}" inputmode="decimal" dir="ltr" autocomplete="off" placeholder="חסר" value="${val(r.cash)}" ${Store.readOnly ? 'disabled' : ''} ${cashErr[r.id] ? 'aria-invalid="true"' : ''}>
      ${r.cash === null && !cashErr[r.id] ? `<button data-a="zero" data-p="${r.id}" ${W()}>יצא עם 0</button>` : ''}
      ${r.finished && (r.net < 0 || r.left) && !cashErr[r.id] ? `<button class="link" data-a="open" data-s="cash" data-p="${r.id}" ${W()}>${r.left ? 'תקן מזומן' : 'השאיר מזומן?'}</button>` : ''}
      ${cashErr[r.id] ? `<em>${esc(cashErr[r.id])}</em>` : r.stale ? `<em>הוזן לפני שחזר למשחק. עדכן את הסכום או <button class="link" data-a="confirmCash" data-p="${r.id}">אשר שהוא נכון</button></em>` : ''}</div>`).join('')}</div>
    </div><div>
    <h2>מי מעביר למי</h2>
    ${!s.settled ? `<p class="dim">${s.missing.length ? 'ההעברות יופיעו כשכל הסכומים יוזנו.' : s.stale.length ? 'ההעברות יופיעו אחרי בדיקת הסכומים המסומנים.' : 'ההעברות יופיעו כשהפער ייסגר, או אם תאשר אותו במפורש.'}</p>`
      : `${split.cash.length || split.back.length ? `<h3>המזומן שנשאר</h3><ol class="moves notes">${split.cash.map(t => `<li><span>${t.to ? `המזומן של <b>${esc(name(t.from))}</b> הולך ${esc(to(name(t.to))).replace(/^(ל־)(.*)$/, '$1<b>$2</b>')}` : `המזומן של <b>${esc(name(t.from))}</b> עוד לא שויך לאף אחד`}</span>${money(t.amount)}</li>`).join('')}${split.back.map(t => `<li><span>עודף להחזיר ${esc(to(name(t.id))).replace(/^(ל־)(.*)$/, '$1<b>$2</b>')}</span>${money(t.amount)}</li>`).join('')}</ol>${real.length ? '<h3>מה שנשאר להעביר</h3>' : ''}` : ''}${real.length ? `<ol class="moves">${real.map(t => `<li><span><b>${esc(name(t.from))}</b> מעביר ${esc(to(name(t.to))).replace(/^(ל־)(.*)$/, '$1<b>$2</b>')}</span>${money(t.amount)}</li>`).join('')}</ol>
        <p class="sum">${real.length === 1 ? 'העברה אחת' : real.length + ' העברות'}, סך הכול ${money(real.reduce((a, t) => a + t.amount, 0))}</p>` : `<p>${split.cash.length ? 'המזומן כיסה הכול, אין צורך בהעברות נוספות.' : 'אין צורך בהעברות.'}</p>`}
        ${open.length ? `<div class="verdict bad"><h3>הפער לא חולק בין השחקנים</h3><p>${open.map(t => t.from ? `${esc(name(t.from))} עדיין צריך לשלם ${money(t.amount)}, ואין למי.` : `${esc(to(name(t.to)))} עדיין חסרים ${money(t.amount)}, ואין ממי.`).join('<br>')} החליטו יחד מי סופג את ההפרש.</p></div>` : ''}`}
    <div class="row"><button class="${s.settled ? 'gold' : ''} big" data-a="copy">העתק סיכום לוואטסאפ</button><button class="big" data-a="copyMoves" ${real.length || split.cash.length ? '' : 'hidden'}>העתק רק העברות</button></div>
    </div></div>
    <h2>רווח והפסד</h2>
    <div class="scroll"><table><thead><tr><th>שחקן<th>ראשונית<th>טעינות<th>סך השקעה<th>Cash-out<th>נטו</tr></thead><tbody>
    ${[...s.rows].sort((a, b) => (b.net ?? -Infinity) - (a.net ?? -Infinity)).map(r => `<tr data-k="${r.id}" class="${r.finished ? 'out' : ''}"><th scope="row">${esc(r.name)}</th><td data-l="ראשונית">${money(r.initial)}</td><td data-l="טעינות">${money(r.rebuys)}</td><td data-l="סך השקעה">${money(r.total)}</td><td data-l="Cash-out">${r.cash === null ? 'חסר' : money(r.cash)}</td>
      <td data-l="נטו" class="net ${r.net === null ? '' : tone(r.net)}">${r.net === null ? '' : `${money(r.net, 1)}<i style="width:${(Math.abs(r.net) / max * 100).toFixed(1)}%"></i>`}</td></tr>`).join('')}
    </tbody><tfoot><tr><th scope="row">סך הכול</th><td data-l="ראשונית">${money(s.rows.reduce((a, r) => a + r.initial, 0))}</td><td data-l="טעינות">${money(s.rows.reduce((a, r) => a + r.rebuys, 0))}</td><td data-l="סך השקעה">${money(s.buyIn)}</td><td data-l="Cash-out">${money(s.cashOut)}</td><td data-l="${s.missing.length ? 'נותר' : 'פער'}">${money(s.gap, 1)}</td></tr></tfoot></table></div>
    <div class="row close" ${W()}>${closed ? `<span class="dim">הערב נסגר ב־${clock(n.closedAt)}. אפשר לתקן כל נתון גם עכשיו.</span><button data-a="reopen">פתח את הערב מחדש</button>${s.gap && s.complete && !s.gapApproved ? '<button data-a="open" data-s="gap">אשר את הפער</button>' : ''}`
      : '<button class="gold big" data-a="close">סגור את הערב</button>'}</div></section>`;
}

/* ---------- dialogs ---------- */
const amountField = (id, label, value, req) => `<label for="${id}">${label}</label><div class="amount"><input id="${id}" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" value="${value}" ${req ? 'required' : ''} autofocus><span>₪</span></div><p class="err" id="err" role="alert"></p>`;
const QUICK = [10000, 15000, 20000, 25000, 30000];
const foot = (ok, cls = 'gold') => `<div class="row"><button class="${cls} big">${ok}</button><button type="button" class="big" data-a="back">ביטול</button></div>`;
const seatOptions = (n, s, cur) => `<option value="0">ללא מקום</option>` + Array.from({ length: n.seats }, (_, i) => i + 1).filter(i => i === cur || !s.rows.some(r => r.seat === i)).map(i => `<option value="${i}" ${i === cur ? 'selected' : ''}>מקום ${i}</option>`).join('');
const seatCount = v => `<label for="seats">מספר מקומות בשולחן</label><select id="seats" name="seats">${Array.from({ length: 13 }, (_, i) => i + 2).map(i => `<option ${i === v ? 'selected' : ''}>${i}</option>`).join('')}</select>`;

function sheetHtml(d) {
  if (d.s === 'confirm') return `<h2>${esc(d.title)}</h2><p>${esc(d.text)}</p>${foot(esc(d.ok), 'danger')}`;
  if (d.s === 'text') return `<h2>הטקסט מוכן</h2><p>${d.copied ? 'הועתק. אפשר להדביק בקבוצה, או לפתוח ישר בוואטסאפ.' : 'ההעתקה נחסמה בדפדפן. סמן את הטקסט והעתק אותו ידנית.'}</p><textarea id="out" readonly rows="12">${esc(d.text)}</textarea>
    <div class="row"><a class="btn gold big" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(d.text)}">פתח בוואטסאפ</a><button type="button" class="big" data-a="back">סגור</button></div>`;
  if (d.s === 'new') {
    const last = lastNight(), came = last ? summarize(last).rows.map(r => r.name) : [], all = people();
    const names = all;
    return `<h2 tabindex="-1" autofocus>ערב חדש</h2><label for="nbuy">עם כמה כל שחקן נכנס? (₪)</label><input id="nbuy" name="buyin" inputmode="decimal" dir="ltr" autocomplete="off" value="${val(last ? last.buyin : 10000)}">
      ${seatCount(last ? last.seats : 8)}
<h3>מי משחק הערב?</h3><p class="dim">כל מי שתסמן ייכנס עם הסכום שלמעלה.</p>
      <div class="who">${names.map(p => `<label data-k="${p.id}"><input type="checkbox" id="w${p.id}" name="who" value="${esc(p.name)}" ${came.includes(p.name) ? 'checked' : ''}><span>${esc(p.name)}</span></label>`).join('')}</div>
      <div class="amount"><input id="other" name="other" autocomplete="off" placeholder="שם נוסף" aria-label="שם נוסף"><button type="button" class="big" data-a="addWho">הוסף לרשימה</button></div>
      <details><summary>שם ותאריך</summary><label for="nname">שם הערב</label><input id="nname" name="name" maxlength="40" value="ערב פוקר">
      <label for="ndate">תאריך</label><input id="ndate" name="date" type="date" value="${today()}"></details>
      <p class="err" id="err" role="alert"></p>${foot('פתח ערב')}`;
  }
  if (d.s === 'career') { const p = playerStats(statNights()).players.find(x => x.name === d.p); if (!p) return '';
    return `<div class="head"><h2 tabindex="-1" autofocus>${esc(p.name)}</h2>${year ? `<span class="dim">${esc(year)}</span>` : ''}</div>
      <dl class="stats grid"><div><dt>סך הכול</dt><dd class="${tone(p.net)}">${money(p.net, 1)}</dd></div><div><dt>ממוצע לערב</dt><dd class="${tone(p.average)}">${money(p.average, 1)}</dd></div><div><dt>ערבים ברווח</dt><dd>${p.wins} מתוך ${p.games.length}</dd></div>
      <div><dt>הערב הטוב</dt><dd class="${tone(p.best)}">${money(p.best, 1)}</dd></div><div><dt>הערב החלש</dt><dd class="${tone(p.worst)}">${money(p.worst, 1)}</dd></div><div><dt>טעינות לערב</dt><dd>${(p.rebuys / p.games.length).toFixed(1).replace('.0', '')}</dd></div></dl>
      <h3>ערב אחרי ערב</h3><ul class="log">${[...p.games].reverse().map(g => `<li><a href="#summary-${g.id}" data-a="leave">${dateText(g.date)}</a><small>השקיע ${money(g.total)}</small><b class="${tone(g.net)}">${money(g.net, 1)}</b></li>`).join('')}</ul>
      <div class="row"><button type="button" class="big" data-a="back">סגור</button></div>`; }
  if (d.s === 'cloud') { const k = Store.inGroup() ? Store.ownNights() : 0; return Store.inGroup() && Store.status !== 'signin'
    ? `<h2 tabindex="-1" autofocus>הקבוצה</h2><p>כל ערב, שחקן וסטטיסטיקה כאן משותפים לכל מי שמחובר. הערבים הפרטיים שלך נשמרים בנפרד במכשיר הזה.</p>
      ${k ? `<div class="row"><button type="button" class="gold big wide" data-a="askCopy">העתק ${k === 1 ? 'ערב פרטי אחד' : k + ' ערבים פרטיים'} לקבוצה</button></div>` : ''}
      <div class="row"><button type="button" class="big" data-a="back">סגור</button><button type="button" class="big" data-a="leaveCloud">התנתק מהקבוצה</button></div>`
    : `<h2>התחבר לקבוצה</h2><p>${Store.inGroup() ? 'קוד הקבוצה הוחלף. הזן את החדש כדי להמשיך.' : 'צריך רק את הקוד, בלי מייל ובלי הרשמה. תראה את הערבים והסטטיסטיקה של הקבוצה. מה ששמור במכשיר הזה נשאר פרטי ולא עובר לקבוצה.'}</p><label for="code">קוד הקבוצה</label><input id="code" name="code" type="text" dir="ltr" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" autofocus><p class="err" id="err" role="alert"></p>${foot('התחבר')}`; }
  if (d.s === 'backup') return `<h2>גיבוי ושחזור</h2><p>${Store.inGroup() ? 'הקובץ יכיל את הנתונים של הקבוצה. שחזור יוסיף ערבים לקבוצה, אצל כולם.' : 'הנתונים שמורים רק במכשיר הזה.'} שמור קובץ גיבוי מדי פעם, למשל אחרי כל ערב.</p>
    <div class="row"><button type="button" class="gold big wide" data-a="saveBackup">שמור קובץ גיבוי</button></div>
    <label for="bfile">שחזור מקובץ</label><input id="bfile" type="file" accept=".json,application/json"><p class="dim">השחזור מוסיף ערבים ושחקנים חסרים ולא מוחק דבר.</p><p class="err" id="err" role="alert"></p><div class="row"><button type="button" class="big" data-a="back">סגור</button></div>`;
  if (d.s === 'people') return `<h2 tabindex="-1" autofocus>רשימת השחקנים</h2><p class="dim">השמות שמוצעים בכל ערב. הסרה מכאן לא משנה ערבים קודמים.</p>
    <ul class="log">${people().map(p => `<li data-k="${p.id}"><span>${esc(p.name)}</span><button type="button" data-a="dropPerson" data-id="${p.id}" aria-label="הסר את ${esc(p.name)}">הסר</button></li>`).join('') || '<li>הרשימה ריקה.</li>'}</ul>
    <label for="other">הוסף שחקנים</label><textarea id="other" name="other" rows="3" placeholder="שם אחד, או כמה שמות עם פסיקים ביניהם"></textarea><button class="gold big wide">הוסף לרשימה</button><p class="err" id="err" role="alert"></p><div class="row"><button type="button" class="big" data-a="back">סגור</button></div>`;
  const n = night(); if (!n) return ''; const s = summarize(n), r = s.rows.find(x => x.id === d.p);
  if (d.s === 'edit') return `<h2>הגדרות הערב</h2><label for="ename">שם הערב</label><input id="ename" name="name" maxlength="40" value="${esc(n.name)}"><label for="edate">תאריך</label><input id="edate" name="date" type="date" value="${esc(n.date)}" required>${seatCount(n.seats)}
    <label for="ebuy">עם כמה כל שחקן נכנס? (₪)</label><input id="ebuy" name="buyin" inputmode="decimal" dir="ltr" autocomplete="off" value="${val(n.buyin)}"><p class="err" id="err" role="alert"></p>${foot('שמור')}
    <button type="button" class="link loss" data-a="askDelNight" data-id="${n.id}">מחק את הערב</button>`;
  if (d.s === 'add') {
    const known = people().filter(p => !s.rows.some(r => r.name === p.name));
    const free = d.i || Array.from({ length: n.seats }, (_, i) => i + 1).find(i => !s.rows.some(p => p.seat === i)) || 0;
    return `<h2 tabindex="-1" autofocus>${free ? `מי יושב במקום ${free}?` : 'מי מצטרף?'}</h2><label for="pbuy">עם כמה נכנס? (₪)</label><input id="pbuy" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(d.amt ?? val(n.buyin))}"><input type="hidden" name="seat" value="${free}">
      ${known.length ? `<div class="picks names">${known.map(p => `<button type="button" data-k="${p.id}" data-a="join" data-v="${esc(p.name)}">${esc(p.name)}</button>`).join('')}</div>` : people().length ? '' : '<button type="button" class="link" data-a="open" data-s="people">הכן רשימת שחקנים קבועה</button>'}
      <label for="pname">${known.length ? 'שם אחר' : 'שם'}</label><div class="amount"><input id="pname" name="name" maxlength="24" autocomplete="off"><button class="gold big">הוסף לשולחן</button></div><p class="err" id="err" role="alert"></p>
      <div class="row"><button type="button" class="big" data-a="back">סיום</button></div>`;
  }
  if (d.s === 'gap') return `<h2>לסגור עם פער של ${money(Math.abs(s.gap))}?</h2><p>נכנסו ${money(s.buyIn)} ויצאו ${money(s.cashOut)}. שום נתון של שחקן לא ישתנה, והפער יופיע בסיכום.</p>
    <label class="check"><input type="checkbox" id="gapok" name="ok" required> <span>בדקתי את הסכומים ואני מאשר את הפער</span></label><p class="err" id="err" role="alert"></p>${foot('אשר וסגור את הערב')}`;
  if (d.s === 'missing') return `<h2>אי אפשר לסגור עדיין</h2><p>חסר Cash-out של: <b>${esc(s.missing.map(x => x.name).join(', '))}</b>.</p><p>הזן את הסכומים, או אשר שכל אחד מהם סיים בלי ז׳יטונים.</p>
    <div class="row"><button type="button" class="gold big" data-a="back">חזור להזנה</button><button class="big">כולם סיימו עם 0</button></div>`;
  if (!r) return '';
  if (d.s === 'act') return `<div class="head"><h2>${esc(r.name)}</h2><span>השקיע ${money(r.total)}</span></div>
    ${r.finished ? `<p>${r.cash === null ? 'סיים לשחק, חסר Cash-out.' : `יצא עם ${money(r.cash)}, ${r.net ? (r.net > 0 ? 'רווח' : 'הפסד') + ' של ' + money(Math.abs(r.net)) : 'מאוזן'}.${r.left ? ` השאיר ${money(r.left)} במזומן.` : ''}`}</p><div class="row"><button type="button" class="gold big" data-a="open" data-s="cash" data-p="${r.id}">${r.cash === null ? 'הזן' : 'תקן'} Cash-out</button><button type="button" class="big" data-a="return" data-p="${r.id}">חזר למשחק</button></div>`
    : `<div class="quick" aria-label="הוספה מהירה">${QUICK.map(v => `<button type="button" data-a="quick" data-p="${r.id}" data-v="${v}" aria-label="הוסף ${plain(v)}"><bdi dir="ltr">+${val(v)}</bdi></button>`).join('')}</div>
      <label for="amt">${r.hasInitial ? 'טעינה בסכום אחר' : 'נכנס עם סכום אחר'}</label><div class="amount"><input id="amt" name="amount" inputmode="decimal" dir="ltr" autocomplete="off"><button class="gold big">${r.hasInitial ? 'הוסף טעינה' : 'הוסף כניסה'}</button></div><p class="err" id="err" role="alert"></p>
      <div class="pair"><button type="button" class="big" data-a="open" data-s="cash" data-p="${r.id}">Cash-out</button><button type="button" class="big" data-a="open" data-s="cash" data-bust="1" data-p="${r.id}">סיים בלי צ׳יפים</button></div>`}
    <div class="head"><button type="button" class="link" data-a="open" data-s="player" data-p="${r.id}">היסטוריה ותיקונים</button><button type="button" class="quiet" data-a="back">סגור</button></div>`;
  if (d.s === 'cash') { const left = `<label for="left">השאיר מזומן על חשבון ההפסד? (לא חובה)</label><div class="amount"><input id="left" name="left" inputmode="decimal" dir="ltr" autocomplete="off" placeholder="0" value="${r.left ? val(r.left) : ''}"><span>₪</span></div>`;
    return d.bust ? `<h2 tabindex="-1" autofocus>${esc(r.name)} סיים בלי צ׳יפים</h2><p>הפסד של ${money(r.total)}.</p>${left}<p class="err" id="err" role="alert"></p>${foot('סיים לשחק')}`
      : `<h2>Cash-out: ${esc(r.name)}</h2>${amountField('amt', 'עם כמה יצא?', r.stale ? '' : val(r.cash), 1)}${left}${foot(r.finished ? 'שמור' : 'סיים לשחק')}`; }
  if (d.s === 'tx') { const t = r.tx.find(x => x.id === d.id); if (!t) return '';
    return `<h2>${t.type === 'initial' ? 'קנייה ראשונית' : 'טעינה'} של ${esc(r.name)}</h2><p>נרשמה ב־${clock(t.at)}.</p>${amountField('amt', 'סכום', val(t.amount), 1)}${foot('שמור')}<button type="button" class="link loss" data-a="void" data-id="${t.id}">בטל את ה${t.type === 'initial' ? 'קנייה' : 'טעינה'}</button>`; }
  if (d.s === 'player') {
    const log = [...r.tx.map(t => ({ at: t.at, html: `<span class="${t.void ? 'void' : ''}">${t.type === 'initial' ? 'קנייה ראשונית' : 'טעינה'} ${money(t.amount)}</span>${t.void ? '<small>בוטלה</small>' : t.editedAt ? `<small>נערכה ב־${clock(t.editedAt)}</small>` : ''}
        ${Store.readOnly ? '' : t.void ? `<button type="button" data-a="unvoid" data-id="${t.id}">שחזר</button>` : `<button type="button" data-a="open" data-s="tx" data-id="${t.id}" data-p="${r.id}">ערוך</button>`}` })),
      ...r.events.map(e => ({ at: e.at, html: e.type === 'finish' ? `<span>סיים לשחק${Number.isInteger(e.cash) ? ` עם ${money(e.cash)}` : ''}</span>` : '<span>חזר למשחק</span>' })),
      ...(r.left ? [{ at: night().left[r.id].at, html: `<span>השאיר ${money(r.left)} במזומן</span>` }] : []),
      ...(r.cash !== null && r.events.filter(e => e.type === 'finish').pop()?.cash !== r.cash ? [{ at: r.cashAt, html: `<span>Cash-out ${money(r.cash)}</span>` }] : [])].sort((a, b) => a.at - b.at);
    return `<div class="head"><h2>${esc(r.name)}</h2>${status(r)}</div>
      <dl class="stats"><div><dt>סך ההשקעה</dt><dd>${money(r.total)}</dd></div><div><dt>Cash-out</dt><dd>${r.cash === null ? 'חסר' : money(r.cash)}</dd></div><div><dt>נטו</dt><dd class="${r.net === null ? '' : tone(r.net)}">${r.net === null ? '' : money(r.net, 1)}</dd></div></dl>
      <h3>מה קרה הערב</h3><ol class="log">${log.map(x => `<li><time>${clock(x.at)}</time>${x.html}</li>`).join('') || '<li>עוד לא נרשמה פעילות.</li>'}</ol>
      <div ${W()}><label for="rname">שם</label><input id="rname" name="name" maxlength="24" value="${esc(r.name)}" required><label for="rseat">מקום</label><select id="rseat" name="seat">${seatOptions(n, s, r.seat)}</select><p class="err" id="err" role="alert"></p></div>
      <div class="row">${Store.readOnly ? '' : '<button class="big">שמור שם ומקום</button>'}<button type="button" class="big" data-a="back">סגור</button></div><button type="button" class="link loss" data-a="askRemove" data-p="${r.id}" ${W()}>הסר מהערב</button>`;
  }
  return '';
}

function drawSheet() {
  const el = $('#sheet'), d = stack[stack.length - 1], html = d && sheetHtml(d);
  if (!html) { stack = []; sheetKey = ''; if (el.open) el.close(); return; }
  const key = stack.length + JSON.stringify(d), body = `<form method="dialog" novalidate>${html}</form>`;
  if (key === sheetKey) return into(el, body);
  sheetKey = key; el.innerHTML = body; el.scrollTop = 0;
  if (!el.open) { try { if (undoFn) $('#toast').hidePopover(); } catch {} el.showModal(); } // an open dialog blocks the undo button
  const f = el.querySelector('[autofocus]'); if (f) { f.focus(); f.select?.(); }
}
const open = d => { stack.push(d); drawSheet(); };
const back = () => { stack.pop(); drawSheet(); };
const fail = (msg, sel) => { $('#err').textContent = msg; const i = sel && $(sel); if (i) { i.setAttribute('aria-invalid', 'true'); i.focus(); } };

/* ---------- on-screen keyboard: keep the dialog just above it, small, with the field in view ---------- */
const vv = window.visualViewport; let tallest = 0, lastWidth = 0;
function fit() {
  if (!vv || vv.scale > 1.05) return; // zoomed in by hand
  if (lastWidth !== vv.width) { tallest = 0; lastWidth = vv.width; }
  tallest = Math.max(tallest, vv.height);
  const f = document.activeElement, el = $('#sheet'), typing = f && /^(INPUT|TEXTAREA)$/.test(f.nodeName) && !/checkbox|file|date/.test(f.type) && vv.height < tallest * 0.8;
  const root = document.documentElement.style;
  root.setProperty('--below', Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) + 'px'); root.setProperty('--seen', Math.round(vv.height) + 'px');
  el.classList.toggle('typing', !!typing && el.contains(f));
  if (typing && el.contains(f)) { const a = f.getBoundingClientRect(), b = el.getBoundingClientRect(); if (a.top < b.top + 30 || a.bottom > b.bottom - 12) el.scrollTop += a.top - b.top - 44; }
}
vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
document.addEventListener('focusin', () => requestAnimationFrame(fit)); document.addEventListener('focusout', () => requestAnimationFrame(fit));

/* ---------- changes ---------- */
function addTx(p, amount) {
  const id = uid(), type = summarize(night()).rows.find(r => r.id === p).hasInitial ? 'rebuy' : 'initial';
  back(); patch({ tx: { [id]: { p, type, amount, at: Date.now() } } });
  toast(`${night().players[p].name}: ${type === 'rebuy' ? 'טעינה' : 'כניסה'} של ${plain(amount)}`, 0, () => patch({ tx: { [id]: { void: true } } }));
}
const setCash = (p, amount) => patch({ cash: { [p]: { amount, at: Date.now() } } });
function cashOut(p, amount, left = 0) {
  const n = night(), r = summarize(n).rows.find(x => x.id === p), at = Date.now(), e = uid(), old = n.cash?.[p], had = r.left, ends = !r.finished;
  stack = []; patch({ cash: { [p]: { amount, at } }, ...(left !== had && { left: { [p]: { amount: left, at } } }), ...(ends && { events: { [e]: { p, type: 'finish', at, cash: amount } } }) }); drawSheet();
  toast((amount ? `${r.name} יצא עם ${plain(amount)}` : `${r.name} סיים בלי צ׳יפים`) + (left ? `, והשאיר ${plain(left)} במזומן` : ''), 0, () => patch({ cash: { [p]: old || { amount: null, at } }, ...(left !== had && { left: { [p]: { amount: had, at } } }), ...(ends && { events: { [e]: { removed: true } } }) }));
}
function nameError(n, name, self) { return !name ? 'צריך שם' : summarize(n).rows.some(r => r.id !== self && r.name === name) ? 'כבר יש שחקן בשם הזה. הוסף אות או כינוי' : ''; }
function doClose(extra) { patch({ status: 'closed', closedAt: Date.now(), ...extra }); toast(night().demo ? 'הערב נסגר. ערב לדוגמה לא נכנס לסטטיסטיקה' : 'הערב נסגר ונכנס לסטטיסטיקה'); }

const submit = {
  confirm(d) { stack.pop(); acts[d.act](d); drawSheet(); },
  new(d, f) {
    const buyin = parseMoney(f.buyin);
        if (!buyin.value) return fail(buyin.error || 'צריך סכום גדול מאפס', '#nbuy');
    const last = lastNight(), id = uid(), now = Date.now(), players = {}, tx = {}, taken = new Set();
    const who = [...document.querySelectorAll('#sheet [name=who]:checked')].map(x => x.value), extra = namesIn(f.other);
    extra.forEach(x => { savePerson(x); if (!who.includes(x)) who.push(x); });
    const seats = Math.max(Number(f.seats), Math.min(14, who.length)), before = last ? summarize(last).rows : []; // the table grows if more were picked
    const seatOf = {}; // same seats as last time, everyone else in the free ones
    who.forEach(x => { const s = before.find(r => r.name === x)?.seat; if (s && s <= seats && !taken.has(s)) taken.add(seatOf[x] = s); });
    who.forEach((name, i) => {
      let seat = seatOf[name]; if (!seat) { seat = 1; while (taken.has(seat)) seat++; if (seat > seats) seat = 0; else taken.add(seat); }
      const p = uid(); players[p] = { name, seat, at: now + i }; tx[uid()] = { p, type: 'initial', amount: buyin.value, at: now };
    });
    Store.create(id, { name: f.name.trim() || 'ערב פוקר', date: f.date || today(), seats, buyin: buyin.value, status: 'live', createdAt: now, updatedAt: now, players, tx, events: {}, cash: {} });
    stack = []; location.hash = 'table-' + id; drawSheet(); toast('הערב נפתח');
  },
  async cloud(d, f) {
    if (!f.code?.trim()) return fail('צריך קוד', '#code');
    const b = $('#sheet .gold'); if (b.disabled) return; b.disabled = true; b.textContent = 'מתחבר…';
    try { await Store.join(f.code.trim()); stack = []; drawSheet(); location.hash = 'home'; toast('התחברת לקבוצה'); }
    catch (e) { const el = $('#code'); if (!el) return; b.disabled = false; b.textContent = 'התחבר';
      fail(e.code !== 'auth' ? 'אין חיבור לאינטרנט. נסה שוב' : /TOO_MANY/.test(e.reason) ? 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות' : /PASSWORD|CREDENTIAL|EMAIL_NOT_FOUND/.test(e.reason) ? 'הקוד לא נכון' : 'המאגר עוד לא הוגדר נכון (' + e.reason.slice(0, 60) + ')', '#code'); }
  },
  people(d, f) {
    const all = namesIn(f.other), fresh = all.filter(x => !people().some(p => p.name === x));
    if (!fresh.length) return fail(all.length ? 'השמות כבר ברשימה' : 'צריך שם', '#other');
    $('#other').value = ''; fresh.forEach(savePerson); toast(fresh.length === 1 ? `${fresh[0]} נוסף לרשימה` : `${fresh.length} שחקנים נוספו לרשימה`);
  },
  edit(d, f) {
    const n = night(), seats = Number(f.seats), buyin = parseMoney(f.buyin), over = summarize(n).rows.filter(r => r.seat > seats);
    if (!f.date) return fail('צריך תאריך', '#edate');
    if (over.length) return fail(`אי אפשר להקטין: ${over.map(r => `${r.name} במקום ${r.seat}`).join(', ')}. העבר אותם קודם`, '#seats');
    if (!buyin.value) return fail(buyin.error || 'צריך סכום גדול מאפס', '#ebuy');
    patch({ name: f.name.trim() || n.name, date: f.date, seats, buyin: buyin.value }); back(); toast('ההגדרות נשמרו');
  },
  add(d, f) {
    const name = f.name.trim(), e = nameError(night(), name), a = parseMoney(f.amount);
    if (e) return fail(e, '#pname');
    if (a.error || a.value === 0) return fail(a.error || 'הסכום צריך להיות גדול מאפס, או ריק', '#pbuy');
    const p = uid(), at = Date.now();
    patch({ players: { [p]: { name, seat: Number(f.seat), at } }, ...(a.empty ? {} : { tx: { [uid()]: { p, type: 'initial', amount: a.value, at } } }) });
    savePerson(name); // stays open on the next free seat, so several players can be seated in a row
    stack[stack.length - 1] = { s: 'add', amt: f.amount, last: p }; drawSheet(); toast(`${name} בשולחן${a.empty ? '' : `, נכנס עם ${plain(a.value)}`}`);
  },
  act(d, f) { const a = parseMoney(f.amount); if (!a.value) return fail(a.error || 'צריך סכום גדול מאפס', '#amt'); addTx(d.p, a.value); },
  tx(d, f) {
    const a = parseMoney(f.amount); if (!a.value) return fail(a.error || 'צריך סכום גדול מאפס', '#amt');
    if (night().tx[d.id].amount !== a.value) patch({ tx: { [d.id]: { amount: a.value, editedAt: Date.now() } } });
    back(); toast('הסכום עודכן');
  },
  cash(d, f) {
    const a = parseMoney(d.bust ? '0' : f.amount); if (a.error || a.empty) return fail(a.error || 'צריך סכום. אם יצא בלי כלום, הזן 0', '#amt');
    const c = parseMoney(f.left || '0'), owes = summarize(night()).rows.find(x => x.id === d.p).total - a.value;
    if (c.error) return fail(c.error, '#left');
    if (c.value > Math.max(0, owes)) return fail(owes > 0 ? `ההפסד הוא ${plain(owes)}, אי אפשר להשאיר יותר מזה` : 'השחקן לא בהפסד, אז אין מזומן להשאיר', '#left');
    cashOut(d.p, a.value, c.value);
  },
  player(d, f) {
    const name = f.name.trim(), e = nameError(night(), name, d.p); if (e) return fail(e, '#rname');
    patch({ players: { [d.p]: { name, seat: Number(f.seat) } } }); back(); toast('נשמר');
  },
  gap(d, f) { if (!f.ok) return fail('כדי לסגור עם פער צריך לסמן את האישור', '#gapok'); const g = summarize(night()).gap; stack = []; doClose({ approved: { gap: g, at: Date.now() } }); drawSheet(); },
  missing() { const at = Date.now(); patch({ cash: Object.fromEntries(summarize(night()).missing.map(r => [r.id, { amount: 0, at }])) }); stack = []; drawSheet(); acts.close(); },
};

function summaryText(n, movesOnly) {
  const s = summarize(n), name = id => s.rows.find(r => r.id === id)?.name, L = [];
  L.push(`*${n.name}*`, dateText(n.date), '');
  if (!s.settled) L.push('*שימו לב: ההתחשבנות עוד לא סופית*', '');
  if (!movesOnly) {
    L.push('*רווח והפסד*');
    [...s.rows].sort((a, b) => (b.net ?? -Infinity) - (a.net ?? -Infinity)).forEach(r =>
      L.push(`${r.net === null ? '⚪' : r.net > 0 ? '🟢' : r.net < 0 ? '🔴' : '⚪'} ${r.name}: ${r.net === null ? 'חסר Cash-out' : `*${plain(r.net, 1)}*`} (נכנס ${plain(r.total)}${r.cash === null ? '' : `, יצא ${plain(r.cash)}`}${r.left ? `, השאיר ${plain(r.left)} במזומן` : ''})`));
    L.push('');
  }
  if (s.complete && s.gap) L.push(`⚠️ פער בקופה: ${plain(Math.abs(s.gap))} ${s.gap > 0 ? 'יצאו מעבר למה שנכנס' : 'חסרים'}`, '');
  if (s.settled) {
    const { cash, back, moves: t } = splitCash(settle(s.rows), s.rows), real = t.filter(x => x.from && x.to);
    if (cash.length || back.length) {
      L.push('*המזומן שנשאר*');
      cash.forEach(x => L.push(x.to ? `${plain(x.amount)} של ${name(x.from)} הולכים ${to(name(x.to))}` : `${plain(x.amount)} של ${name(x.from)} עוד לא שויכו לאף אחד`));
      back.forEach(x => L.push(`${plain(x.amount)} עודף, להחזיר ${to(name(x.id))}`));
      L.push('');
    }
    L.push('*העברות*');
    real.forEach(x => L.push(`${name(x.from)} מעביר ${plain(x.amount)} ${to(name(x.to))}`));
    if (!real.length) L.push(cash.length ? 'המזומן כיסה הכול' : 'אין צורך בהעברות');
    t.filter(x => !x.from || !x.to).forEach(x => L.push(x.from ? `לא מכוסה: ${name(x.from)} צריך לשלם עוד ${plain(x.amount)}` : `לא מכוסה: ${to(name(x.to))} חסרים ${plain(x.amount)}`));
    if (real.length) L.push('', `סך כל ההעברות: ${plain(real.reduce((a, x) => a + x.amount, 0))} (${real.length})`);
  }
  return L.join('\n').trim();
}
async function copy(text) {
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  open({ s: 'text', text, copied }); if (copied) toast('הטקסט הועתק');
}

const acts = {
  open(d) { open({ s: d.s, ...(d.p && { p: d.p }), ...(d.id && { id: d.id }), ...(d.i && { i: Number(d.i) }), ...(d.bust && { bust: 1 }) }); },
  back, undo() { const f = undoFn; undoFn = null; try { $('#toast').hidePopover(); } catch {} f && f(); },
  leaveCloud() { if (Store.pending) return toast('יש שינויים שעוד לא נשלחו. התחבר לאינטרנט ונסה שוב', 1); stack = []; Store.leave(); drawSheet(); location.hash = 'home'; toast('התנתקת. מוצגים הערבים של המכשיר הזה'); },
  askCopy() { open({ s: 'confirm', act: 'copyOwn', title: 'להעתיק לקבוצה?', text: 'הערבים והשמות ששמורים במכשיר הזה יופיעו אצל כל חברי הקבוצה וייכנסו לסטטיסטיקה המשותפת.', ok: 'העתק לקבוצה' }); },
  copyOwn() { stack = []; const r = Store.copyToGroup(); toast(r.nights === 1 ? 'ערב אחד הועתק לקבוצה' : `${r.nights} ערבים הועתקו לקבוצה`); },
  leave() { stack = []; drawSheet(); },
  copyStats() { const s = playerStats(statNights()); copy([`*דירוג הפוקר שלנו${year ? ' ' + year : ''}*`, played(s.count), '', ...s.players.map((p, i) => `${i + 1}. ${p.name}: *${plain(p.net, 1)}* (${played(p.games.length)})`)].join('\n')); },
  quick(d) { addTx(d.p, Number(d.v)); },
  tap(d) { open({ s: Store.readOnly ? 'player' : 'act', p: d.p }); },
  join(d) { submit.add(stack[stack.length - 1], { ...Object.fromEntries(new FormData($('#sheet form'))), name: d.v }); },
  addWho() { const xs = namesIn($('#other').value); if (!xs.length) return $('#other').focus(); $('#other').value = ''; xs.forEach(savePerson);
    document.querySelectorAll('#sheet [name=who]').forEach(b => { if (xs.includes(b.value)) b.checked = true; }); },
  async saveBackup() {
    const file = new File([JSON.stringify(Store.export())], `poker-backup-${today()}.json`, { type: 'application/json' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const l = document.createElement('a'); l.href = URL.createObjectURL(file); l.download = file.name; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 10000);
  },
  dropPerson(d) { const p = people().find(x => x.id === d.id); saved().filter(x => x.name === p.name).forEach(x => Store.remove(x.id)); Store.create('_' + uid(), { name: p.name, at: 0, hidden: true }); toast(`${p.name} הוסר מהרשימה`); },
  seat(d) {
    const i = Number(d.i);
    if (!moving) return d.p ? acts.tap(d) : open({ s: 'add', i });
    if (!moving.p) { if (d.p) { moving.p = d.p; draw(); } return; }
    if (d.p === moving.p) { moving.p = null; return draw(); }
    const from = summarize(night()).rows.find(r => r.id === moving.p), ps = { [moving.p]: { seat: i } };
    if (d.p) ps[d.p] = { seat: from.seat };
    moving.p = null; patch({ players: ps }); toast('סדר הישיבה עודכן');
  },
  move() { moving = { p: null }; draw(); }, stopMove() { moving = null; draw(); },
  buyAll() { const n = night(), at = Date.now(), tx = {}; summarize(n).rows.filter(r => !r.hasInitial).forEach(r => tx[uid()] = { p: r.id, type: 'initial', amount: n.buyin, at });
    const ids = Object.keys(tx); patch({ tx }); toast(`נרשמו ${ids.length} קניות`, 0, () => patch({ tx: Object.fromEntries(ids.map(i => [i, { void: true }])) })); },
  return(d) { const e = uid(); stack = []; drawSheet(); patch({ events: { [e]: { p: d.p, type: 'return', at: Date.now() } } }); toast('השחקן חזר למשחק', 0, () => patch({ events: { [e]: { removed: true } } })); },
  void(d) { patch({ tx: { [d.id]: { void: true } } }); back(); toast('הרישום בוטל', 0, () => patch({ tx: { [d.id]: { void: false } } })); },
  unvoid(d) { const n = night(), t = n.tx[d.id];
    if (t.type === 'initial' && Object.entries(n.tx).some(([i, x]) => i !== d.id && x.p === t.p && x.type === 'initial' && !x.void)) return toast('כבר רשומה קנייה ראשונית אחרת. בטל אותה קודם', 1);
    patch({ tx: { [d.id]: { void: false } } }); toast('הרישום שוחזר'); },
  zero(d) { delete cashErr[d.p]; const i = $('#c-' + d.p); if (i) i.value = ''; setCash(d.p, 0); },
  confirmCash(d) { patch({ cash: { [d.p]: { at: Date.now() } } }); toast('הסכום אושר'); },
  askRemove(d) { const r = summarize(night()).rows.find(x => x.id === d.p); open({ s: 'confirm', act: 'removePlayer', p: d.p, title: `להסיר את ${r.name}?`, text: r.total ? `קניות של ${fmt(r.total)} יצאו מהחישוב. אם השחקן רק הפסיק לשחק, בחר Cash-out במקום.` : 'השחקן יוסר מהערב הזה בלבד.', ok: 'הסר מהערב' }); },
  removePlayer(d) { const seat = night().players[d.p].seat; stack = []; patch({ players: { [d.p]: { removed: true, seat: 0 } } });
    toast('השחקן הוסר', 0, () => patch({ players: { [d.p]: { removed: false, seat: summarize(night()).rows.some(r => r.seat === seat) ? 0 : seat } } })); },
  askDelNight(d) { const n = Store.all()[d.id]; open({ s: 'confirm', act: 'delNight', id: d.id, title: `למחוק את „${n.name}”?`, text: 'כל השחקנים, הקניות והתוצאות של הערב יימחקו. אי אפשר לשחזר.', ok: 'מחק לתמיד' }); },
  delNight(d) { stack = []; if (route.id === d.id) location.hash = 'home'; Store.remove(d.id); toast('הערב נמחק'); },
  close() { const s = summarize(night());
    if (Object.keys(cashErr).length) { toast('יש סכום לא תקין. תקן אותו לפני הסגירה', 1); $('#c-' + Object.keys(cashErr)[0])?.focus(); return; }
    if (s.missing.length) return open({ s: 'missing' });
    if (s.stale.length) { toast(`צריך לעדכן או לאשר את ה-Cash-out של ${s.stale.map(r => r.name).join(', ')}`, 1); $('#c-' + s.stale[0].id)?.focus(); return; }
    if (s.gap && !s.gapApproved) return open({ s: 'gap' });
    doClose(); },
  reopen() { patch({ status: 'live', closedAt: null }); toast('הערב פתוח שוב'); },
  copy() { copy(summaryText(night())); }, copyMoves() { copy(summaryText(night(), true)); }, demo,
};

function demo() {
  const id = uid(), t = Date.now() - 4 * 36e5, m = 6e4, P = {}, tx = {}, events = {}, cash = {};
  const add = (k, name, seat, buys, out) => { P[k] = { name, seat, at: t + seat }; buys.forEach(([a, min], i) => tx[k + i] = { p: k, type: i ? 'rebuy' : 'initial', amount: a * 100, at: t + min * m }); if (out) cash[k] = { amount: out[0] * 100, at: t + out[1] * m }; };
  add('d1', 'נועה', 1, [[100, 0]]);                                   // still playing
  add('d2', 'יוסי', 3, [[100, 0], [50, 40]], [80, 90]);                // left early
  add('d3', 'דנה', 4, [[100, 2], [100, 130]], [120, 70]);              // left, returned, rebought
  add('d4', 'אורי', 6, [[100, 0], [100, 35], [50, 80], [100, 150]]); // many rebuys
  add('d5', 'מיכל', 7, [[100, 5]]);
  events.e1 = { p: 'd2', type: 'finish', at: t + 90 * m, cash: 8000 };
  events.e2 = { p: 'd3', type: 'finish', at: t + 70 * m, cash: 12000 };
  events.e3 = { p: 'd3', type: 'return', at: t + 125 * m };
  Store.create(id, { name: 'ערב לדוגמה', demo: true, date: today(), seats: 8, buyin: 10000, status: 'live', createdAt: Date.now(), updatedAt: Date.now(), players: P, tx, events, cash });
  location.hash = 'table-' + id;
}

/* ---------- drawing and events ---------- */
function draw() {
  const n = route.id && night(), main = $('#main');
  if (route.id && !n && Store.ready) { stack = []; drawSheet(); }
  $('#sync').textContent = Store.readOnly ? 'צפייה בלבד' : { connecting: 'מתחבר…', offline: 'אין חיבור', local: Store.localOk === false ? 'לא נשמר בדפדפן הזה' : 'במכשיר בלבד', signin: 'צריך קוד קבוצה', cloud: Store.pending ? 'שומר…' : 'נשמר' }[Store.status] || '';
  into($('#tabs'), n ? `<a href="#table-${n.id}" ${route.v === 'table' ? 'aria-current="page"' : ''}>שולחן</a><a href="#summary-${n.id}" ${route.v === 'summary' ? 'aria-current="page"' : ''}>התחשבנות</a>` : `<a href="#home" ${route.v === 'home' ? 'aria-current="page"' : ''}>ערבים</a><a href="#stats" ${route.v === 'stats' ? 'aria-current="page"' : ''}>סטטיסטיקה</a>`);
  const html = !Store.ready && !(route.id && n) ? '<p class="wait">טוען את הערבים…</p>' : route.v === 'home' ? home() : route.v === 'stats' ? stats()
    : !n ? '<section class="page"><h1>הערב לא נמצא</h1><p>ייתכן שנמחק במכשיר אחר.</p><a class="btn gold" href="#home">לכל הערבים</a></section>'
    : `<h2 class="title">${esc(n.name)}${n.status === 'closed' ? ' <span class="tag">נסגר</span>' : ''}</h2>` + (route.v === 'table' ? table : summary)(n, summarize(n));
  into(main, html);
  if (stack.length) drawSheet();
}
function go() {
  const m = /^#(table|summary)-([\w-]+)$/.exec(location.hash), was = route.v + route.id;
  route = m ? { v: m[1], id: m[2] } : { v: location.hash === '#stats' ? 'stats' : 'home' }; moving = null; cashErr = {};
  if (was !== route.v + route.id) { $('#main').innerHTML = ''; scrollTo(0, 0); }
  draw();
}
addEventListener('hashchange', go);
wide.addEventListener('change', draw);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && !b.disabled) acts[b.dataset.a](b.dataset);
  else if (e.target === $('#sheet') && stack[stack.length - 1]?.s !== 'confirm') {
    const r = $('#sheet').getBoundingClientRect(); // only a tap outside the panel
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) back();
  }
});
$('#sheet').addEventListener('submit', e => { e.preventDefault(); const d = stack[stack.length - 1]; if (d && submit[d.s] && !(Store.readOnly)) submit[d.s](d, Object.fromEntries(new FormData(e.target))); });
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); back(); });
document.addEventListener('input', e => {
  const t = e.target; t.removeAttribute('aria-invalid');
  if (!t.dataset.cash) { if ($('#err') && t.closest('dialog')) $('#err').textContent = ''; return; }
  const p = t.dataset.cash, a = parseMoney(t.value), old = night().cash?.[p]?.amount ?? null;
  if (a.error) { cashErr[p] = a.error; return draw(); }
  delete cashErr[p]; const v = a.empty ? null : a.value;
  if (v !== old) setCash(p, v); else draw();
});
document.addEventListener('change', async e => {
  if (e.target.id === 'year') { year = e.target.value; return draw(); }
  if (e.target.id !== 'bfile' || !e.target.files[0]) return;
  try { const r = Store.import(JSON.parse(await e.target.files[0].text())); back(); toast(`שוחזרו ${r.nights} ערבים ו־${r.people} שחקנים`); }
  catch { fail('זה לא קובץ גיבוי של האפליקציה', '#bfile'); }
});
document.addEventListener('keydown', e => { // Enter moves to the next cash-out
  if (e.key !== 'Enter' || !e.target.dataset?.cash) return;
  const all = [...document.querySelectorAll('[data-cash]')], next = all[all.indexOf(e.target) + 1]; next ? (next.focus(), next.select()) : e.target.blur();
});

Store.onchange = draw; Store.onerror = m => toast(m, 1);
const fields = () => [...document.querySelectorAll('#sheet input,#sheet select,#sheet textarea:not([readonly])')].filter(i => i.id && i.type !== 'file').map(i => [i.id, i.type === 'checkbox' ? i.checked : i.value]);
const boot = data => {
  fit(); Store.start(); go();
  if (data && Array.isArray(data.stack) && data.stack.length) {
    stack = data.stack; drawSheet();
    (data.fields || []).forEach(([id, v]) => { const i = document.getElementById(id); if (i) i.type === 'checkbox' ? i.checked = v : i.value = v; });
  }
};
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ stack, fields: fields() }));
hot?.ready ? hot.ready(boot) : boot(hot?.data ?? {});
