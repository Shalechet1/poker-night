const test = require('node:test'), A = require('node:assert');
const { parseMoney, fmt, summarize, settle, splitCash, merge, playerStats } = require('../logic.js');
const N = (players, extra) => {
  const n = { status: 'live', players: {}, tx: {}, events: {}, cash: {}, ...extra };
  players.forEach(([id, buys, cash], i) => {
    n.players[id] = { name: id, seat: i + 1, at: i };
    buys.forEach((a, k) => n.tx[id + k] = { p: id, type: k ? 'rebuy' : 'initial', amount: a * 100, at: 10 + k * 1e6 });
    if (cash != null) n.cash[id] = { amount: Math.round(cash * 100), at: 1e9 };
  });
  return n;
};
const zeroes = (bal, tr) => { const b = Object.fromEntries(bal.map(x => [x.id, x.net]));
  tr.forEach(t => { A.ok(t.amount > 0 && t.from !== t.to); b[t.from] += t.amount; b[t.to] -= t.amount; }); A.ok(Object.values(b).every(v => v === 0)); };

test('money parsing', () => {
  A.equal(parseMoney('1,250.5').value, 125050); A.equal(parseMoney('0.1').value + parseMoney('0.2').value, 30);
  A.ok(parseMoney('').empty); A.equal(parseMoney('0').value, 0);
  for (const bad of ['-5', 'abc', '1.234', '1e5', '99999999', '1,2', '.']) A.ok(parseMoney(bad).error, bad);
  A.equal(fmt(-125050), '-1,250.50 ₪'); A.equal(fmt(20000, true), '+200 ₪'); A.equal(fmt(5), '0.05 ₪');
});
test('spec scenario: stayed, left early, left+returned+rebuy, many rebuys', () => {
  const n = N([['stay', [100], 350], ['early', [100], 40], ['back', [100, 100], 160], ['many', [100, 50, 50, 100], 150]]);
  n.events = { a: { p: 'early', type: 'finish', at: 5e6 }, b: { p: 'back', type: 'finish', at: 2e5 }, c: { p: 'back', type: 'return', at: 3e5 } };
  const s = summarize(n);
  A.deepEqual(s.rows.map(r => r.net / 100), [250, -60, -40, -150]);
  A.deepEqual(s.rows.map(r => r.finished), [true, true, true, true]);
  A.equal(s.gap, 0); A.ok(s.settled); const t = settle(s.rows); A.equal(t.length, 3); zeroes(s.rows, t);
  A.equal(summarize({ ...n, cash: {} }).rows.map(r => +r.finished).join(''), '0100'); // no cash-out: only the one who left
  // status never changes money
  const s2 = summarize({ ...n, events: {} }); A.deepEqual(s2.rows.map(r => [r.net, r.total]), s.rows.map(r => [r.net, r.total]));
});
test('return after cash-out is flagged, value kept', () => {
  const n = N([['a', [100], 100]]); n.events = { x: { p: 'a', type: 'finish', at: 1e9 }, y: { p: 'a', type: 'return', at: 2e9 } };
  const s = summarize(n); A.equal(s.rows[0].cash, 10000); A.ok(s.rows[0].stale); A.ok(!s.rows[0].finished); A.ok(!s.settled);
});
test('gap is reported, never hidden; approval is tied to its size', () => {
  const n = N([['a', [100], 250], ['b', [100], 0]]);
  let s = summarize(n); A.equal(s.gap, 5000); A.ok(!s.settled); A.deepEqual(s.rows.map(r => r.net), [15000, -10000]);
  A.ok(summarize({ ...n, approved: { gap: 5000 } }).settled); A.ok(!summarize({ ...n, approved: { gap: 4000 } }).settled);
  const t = settle(s.rows); A.deepEqual(t.find(x => x.from === null), { from: null, to: 'a', amount: 5000 });
});
test('missing, void and removed', () => {
  const n = N([['a', [100, 50], null], ['b', [100], 0]]); n.tx.a1.void = 1;
  let s = summarize(n); A.equal(s.rows[0].total, 10000); A.equal(s.missing.length, 1); A.ok(!s.settled);
  n.players.a.removed = 1; A.equal(summarize(n).buyIn, 10000);
});
test('fewest transfers: beats greedy, matches brute force', () => {
  const bal = [6, 5, -4, -4, -3].map((v, i) => ({ id: 'p' + i, net: v })); zeroes(bal, settle(bal));
  const g = [[300, -300, 200, -100, -100].map((v, i) => ({ id: i + '', net: v }))][0]; A.equal(settle(g).length, 3);
  const parts = b => { // max zero-sum groups, by brute-force set partitions
    let best = 0; const go = (i, sums) => { if (i === b.length) { if (sums.every(x => !x)) best = Math.max(best, sums.length); return; }
      for (let k = 0; k < sums.length; k++) { sums[k] += b[i]; go(i + 1, sums); sums[k] -= b[i]; } go(i + 1, [...sums, b[i]]); }; go(0, []); return best; };
  for (let r = 0; r < 300; r++) {
    const v = Array.from({ length: 1 + Math.floor(Math.random() * 6) }, () => Math.floor(Math.random() * 9) - 4).filter(Boolean);
    const d = v.reduce((a, b) => a + b, 0); if (d) v.push(-d); const B = v.map((net, i) => ({ id: 'q' + i, net }));
    const t = settle(B); zeroes(B, t); A.equal(t.length, v.length - (v.length ? parts(v) : 0));
  }
  for (const n of [20, 40]) { const v = Array.from({ length: n - 1 }, () => Math.floor(Math.random() * 99999) - 5e4); v.push(-v.reduce((a, b) => a + b, 0));
    const B = v.map((net, i) => ({ id: 'z' + i, net })); const t0 = Date.now(), t = settle(B); zeroes(B, t); A.ok(t.length < n); A.ok(Date.now() - t0 < 1500); }
});
test('cash left behind pays the owner\'s transfers, nothing is lost', () => {
  const rows = [{ id: 'a', left: 20000 }, { id: 'b', left: 5000 }, { id: 'c', left: 0 }], T = [{ from: 'a', to: 'x', amount: 45000 }, { from: 'a', to: 'y', amount: 20000 }, { from: 'b', to: 'x', amount: 3000 }, { from: 'c', to: 'x', amount: 1000 }];
  const r = splitCash(T, rows); A.deepEqual(r.cash, [{ from: 'a', to: 'y', amount: 20000 }, { from: 'b', to: 'x', amount: 3000 }]); A.deepEqual(r.back, [{ id: 'b', amount: 2000 }]);
  A.deepEqual(r.moves, [{ from: 'a', to: 'x', amount: 45000 }, { from: 'c', to: 'x', amount: 1000 }]); A.equal(T[1].amount, 20000);
  for (let k = 0; k < 300; k++) { // every receiver still gets the full amount, cash and transfers together
    const v = Array.from({ length: 2 + k % 7 }, () => Math.floor(Math.random() * 9e4) - 45000); v.push(-v.reduce((x, y) => x + y, 0));
    const B = v.map((net, i) => ({ id: 'q' + i, net, left: net < 0 && i % 2 ? Math.floor(Math.random() * -net * 1.2) : 0 })), s = splitCash(settle(B), B);
    for (const b of B) { const all = [...s.cash, ...s.moves], got = all.filter(t => t.to === b.id).reduce((x, t) => x + t.amount, 0), paid = all.filter(t => t.from === b.id).reduce((x, t) => x + t.amount, 0); A.equal(got - paid, b.net);
      A.equal([...s.cash.filter(t => t.from === b.id), ...s.back.filter(t => t.id === b.id)].reduce((x, t) => x + t.amount, 0), b.left); }
  }
});
test('merge', () => A.deepEqual(merge({ a: { x: 1 }, b: 1 }, { a: { y: 2 }, b: null }), { a: { x: 1, y: 2 }, b: null }));
test('lifetime stats: closed settled nights only, by name, never the demo', () => {
  const mk = (id, rows, x) => ({ ...N(rows, { status: 'closed', ...x }), id, name: id, createdAt: 1, date: x?.date || '2026-01-01' });
  const s = playerStats([mk('n2', [['a', [100], 50], ['b', [100, 50], 200]], { date: '2026-02-01' }), mk('n1', [['a', [100], 200], ['c', [100], 0]]),
    mk('open', [['a', [100], 900]], { status: 'live' }), mk('gap', [['a', [100], 900]]), mk('demo', [['a', [100], 100]], { demo: true }), mk('ok-gap', [['c', [100], 150]], { approved: { gap: 5000 } })]);
  A.equal(s.count, 3); A.equal(s.skipped, 1); A.equal(s.players.reduce((t, p) => t + p.net, 0), 5000);
  const a = s.players.find(p => p.name === 'a'); A.deepEqual([a.net, a.wins, a.games.length, a.best, a.worst, a.average, a.games[0].id], [5000, 1, 2, 10000, -5000, 2500, 'n1']);
  A.equal(s.players.find(p => p.name === 'b').rebuys, 1); A.deepEqual(playerStats([]).players, []);
});
