// Pure rules of the app: money is always an integer number of agorot (1 ₪ = 100).
// A night is one document. Its entities live in separate maps keyed by id:
//   players  {id: {name, seat, at, removed}}
//   tx       {id: {p, type: 'initial'|'rebuy', amount, at, editedAt, void}}
//   events   {id: {p, type: 'finish'|'return', at, cash, removed}}
//   cash     {playerId: {amount, at}}            amount null = not entered
//   approved {gap, at}                           a gap the organizer accepted
const MAX_AMOUNT = 100000000; // 1,000,000 ₪

function parseMoney(text) {
  const s = String(text ?? '').replace(/[\s₪\u200e\u200f\u2066-\u2069]/g, '');
  if (!s) return { empty: true };
  if (/^-/.test(s)) return { error: 'אי אפשר להזין סכום שלילי' };
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s)) return { error: 'צריך להזין מספר, למשל 150 או 150.50' };
  const [whole, frac = ''] = s.replace(/,/g, '').split('.');
  if (frac.length > 2) return { error: 'אפשר עד שתי ספרות אחרי הנקודה' };
  const value = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (value > MAX_AMOUNT) return { error: 'הסכום גבוה מדי (עד 1,000,000 ₪)' };
  return { value };
}

function fmt(agorot, sign) {
  const a = Math.abs(agorot), whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  const frac = a % 100 ? '.' + String(a % 100).padStart(2, '0') : '';
  return (agorot < 0 ? '-' : sign && agorot > 0 ? '+' : '') + whole + frac + ' ₪';
}

const entries = m => Object.entries(m || {}).map(([id, v]) => ({ id, ...v }));

function summarize(night) {
  const tx = entries(night.tx), events = entries(night.events).filter(e => !e.removed);
  const rows = entries(night.players).filter(p => !p.removed).map(p => {
    const mine = tx.filter(t => t.p === p.id).sort((a, b) => a.at - b.at);
    const live = mine.filter(t => !t.void);
    const sum = type => live.filter(t => t.type === type).reduce((s, t) => s + t.amount, 0);
    const ev = events.filter(e => e.p === p.id).sort((a, b) => a.at - b.at);
    const last = ev[ev.length - 1];
    const c = (night.cash || {})[p.id];
    const cash = c && Number.isInteger(c.amount) ? c.amount : null;
    const initial = sum('initial'), rebuys = sum('rebuy'), total = initial + rebuys;
    const lastReturn = Math.max(0, ...ev.filter(e => e.type === 'return').map(e => e.at));
    const stale = cash !== null && lastReturn > c.at;          // came back after this cash-out
    // A cash-out ends the player's game. Status never feeds back into the money.
    const byEvent = !!last && last.type === 'finish', finished = byEvent || (cash !== null && !stale);
    return {
      id: p.id, name: p.name, seat: p.seat || 0, joined: p.at, tx: mine, events: ev, finished,
      finishedAt: byEvent ? last.at : finished ? c.at : 0, initial, rebuys, total, cash,
      hasInitial: live.some(t => t.type === 'initial'),
      stale, cashAt: c ? c.at : 0,
      net: cash === null ? null : cash - total,
      left: Math.max(0, (night.left || {})[p.id]?.amount || 0),   // banknotes left on the table towards the debt
    };
  }).sort((a, b) => (a.seat || 99) - (b.seat || 99) || a.joined - b.joined);

  const buyIn = rows.reduce((s, r) => s + r.total, 0);
  const cashOut = rows.reduce((s, r) => s + (r.cash || 0), 0);
  const missing = rows.filter(r => r.cash === null), stale = rows.filter(r => r.stale);
  const gap = cashOut - buyIn;
  const complete = rows.length > 0 && !missing.length;
  const gapApproved = complete && gap !== 0 && !!night.approved && night.approved.gap === gap;

  const suspects = [];
  for (const r of rows) {
    if (!r.total) suspects.push({ p: r.id, text: `${to(r.name)} לא רשומה אף קנייה` });
    if (r.cash !== null && r.cash > buyIn) suspects.push({ p: r.id, text: `ה-Cash-out של ${r.name} גבוה מכל הכסף שנכנס לקופה` });
    const live = r.tx.filter(t => !t.void && t.type === 'rebuy');
    if (live.some((t, i) => i && t.amount === live[i - 1].amount && t.at - live[i - 1].at < 60000))
      suspects.push({ p: r.id, text: `${to(r.name)} יש שתי טעינות זהות בהפרש של פחות מדקה` });
  }
  const settled = complete && !stale.length && (gap === 0 || gapApproved);
  return { rows, buyIn, cashOut, missing, stale, gap, complete, gapApproved, suspects, settled,
    active: rows.filter(r => !r.finished).length };
}
const to = name => 'ל־' + name; // the dash keeps nicknames readable

// Cash a player left behind pays that player's transfers first, a transfer it covers exactly
// before the largest one. What is beyond the debt goes back to the player and is never dropped.
function splitCash(transfers, rows) {
  const moves = transfers.map(t => ({ ...t })), cash = [], back = [];
  for (const r of rows) {
    let left = r.left; if (!left) continue;
    const mine = moves.filter(t => t.from === r.id).sort((a, b) => !a.to - !b.to || (b.amount === left) - (a.amount === left) || b.amount - a.amount);
    for (const t of mine) { const x = Math.min(left, t.amount); if (!x) break; cash.push({ from: r.id, to: t.to, amount: x }); t.amount -= x; left -= x; }
    if (left) back.push({ id: r.id, amount: left });
  }
  return { cash, back, moves: moves.filter(t => t.amount) };
}

// Fewest possible transfers. Splitting the balances into the largest number of
// groups that each sum to zero gives n - groups transfers, which is optimal.
// If the balances do not sum to zero, the difference is an extra party with
// id null: the gap stays visible and is never folded into a player's number.
function settle(balances) {
  const list = balances.filter(b => b.net !== 0).map(b => ({ id: b.id, net: b.net }));
  const diff = list.reduce((s, b) => s + b.net, 0);
  if (diff) list.push({ id: null, net: -diff });
  const n = list.length;
  if (!n) return [];
  let groups = [];
  if (n <= 20) {
    const size = 1 << n, sum = new Float64Array(size), best = new Int8Array(size), pick = new Int8Array(size);
    for (let m = 1; m < size; m++) {
      const low = 31 - Math.clz32(m & -m);
      sum[m] = sum[m & (m - 1)] + list[low].net;
      let b = -1, w = 0;
      for (let i = 0; i < n; i++) if (m >> i & 1 && best[m ^ (1 << i)] > b) { b = best[m ^ (1 << i)]; w = i; }
      best[m] = b + (sum[m] === 0 ? 1 : 0); pick[m] = w;
    }
    let g = [];
    for (let m = size - 1; m; m ^= 1 << pick[m]) {
      if (sum[m] === 0 && g.length) { groups.push(g); g = []; }
      g.push(list[pick[m]]);
    }
    groups.push(g);
  } else {
    const rest = [...list];
    for (let i = 0; i < rest.length; i++) {
      const j = rest.findIndex((x, k) => k > i && x.net === -rest[i].net);
      if (j > 0) { groups.push([rest[i], rest[j]]); rest.splice(j, 1); rest.splice(i--, 1); }
    }
    groups.push(rest);
  }
  const out = [];
  for (const g of groups) {
    const pay = g.filter(b => b.net < 0).map(b => ({ id: b.id, left: -b.net })).sort((a, b) => b.left - a.left);
    const get = g.filter(b => b.net > 0).map(b => ({ id: b.id, left: b.net })).sort((a, b) => b.left - a.left);
    for (let i = 0, j = 0; i < pay.length && j < get.length;) {
      const amount = Math.min(pay[i].left, get[j].left);
      out.push({ from: pay[i].id, to: get[j].id, amount });
      if (!(pay[i].left -= amount)) i++;
      if (!(get[j].left -= amount)) j++;
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

// Lifetime results per player name, computed from the nights themselves, so a
// later correction or deletion is always reflected. Only closed, settled nights count.
function playerStats(nights) {
  const by = new Map(); let count = 0, pot = 0, skipped = 0;
  for (const n of [...nights].sort((a, b) => String(a.date).localeCompare(b.date) || a.createdAt - b.createdAt)) {
    if (n.demo || n.status !== 'closed') continue;
    const s = summarize(n);
    if (!s.settled) { skipped++; continue; }
    count++; pot += s.buyIn;
    for (const r of s.rows) {
      const p = by.get(r.name) || { name: r.name, games: [], net: 0, invested: 0, wins: 0, rebuys: 0 };
      p.games.push({ id: n.id, date: n.date, night: n.name, net: r.net, total: r.total });
      p.net += r.net; p.invested += r.total; p.wins += r.net > 0 ? 1 : 0;
      p.rebuys += r.tx.filter(t => !t.void && t.type === 'rebuy').length;
      by.set(r.name, p);
    }
  }
  const players = [...by.values()].map(p => ({ ...p, average: Math.round(p.net / p.games.length / 100) * 100,
    best: Math.max(...p.games.map(g => g.net)), worst: Math.min(...p.games.map(g => g.net)) }))
    .sort((a, b) => b.net - a.net || b.games.length - a.games.length || a.name.localeCompare(b.name));
  return { players, count, pot, skipped };
}

// Merge a patch the way the database does: objects merge, anything else replaces.
function merge(base, patch) {
  const out = { ...base };
  for (const k in patch) {
    const v = patch[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(out[k] && typeof out[k] === 'object' ? out[k] : {}, v) : v;
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { playerStats, to, parseMoney, fmt, summarize, settle, splitCash, merge };
