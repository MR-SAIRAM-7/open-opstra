import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bars, isDate, replay } from '../server/market.js'
import { black, implied, last, positions, portfolio, trade, strategy, carry } from '../src/engine.js'

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' differs from ' + y)
const fixtures = {
  lot: 10,
  strikes: [90, 100, 110, 120],
  spot: [
    [556, 100],
    [557, 105],
    [558, 108],
  ],
  chain: {
    '100CE': [
      [556, 5],
      [557, 7],
      [558, 9],
    ],
    '110CE': [
      [556, 2],
      [557, 3],
      [558, 4],
    ],
    '100PE': [[557, 3]],
  },
}
const snap = {
  spot: 105,
  forward: 105,
  rootT: 0.1,
  quotes: { '100CE': { vol: 0.2 }, '110CE': { vol: 0.2 }, '100PE': { vol: 0.2 } },
}
test('candles are sorted, shown at close, and limited to the regular session', () => {
  const raw = ['15:29', '09:15', '15:30', '09:14'].map((t, i) => [
    '2026-11-10T' + t + ':00+05:30',
    1,
    1,
    1,
    10 + i,
    3,
    5,
  ])
  assert.deepEqual(bars(raw, '2026-11-10'), [
    [556, 11, 5],
    [930, 10, 5],
  ])
  assert.equal(last(fixtures.spot, 555), undefined)
  assert.equal(last(fixtures.spot, 557)[1], 105)
})
test('invalid days and symbols are rejected before requesting candles', async () => {
  assert.equal(isDate('2026-02-30'), false)
  await assert.rejects(replay('other', '2025-01-20', '2025-01-21'))
  await assert.rejects(replay('NIFTY', '2025-01-22', '2025-01-21'))
})
test('missing, future and stale trades cannot fill', () => {
  assert.throws(() => trade(fixtures, 556, 100, 'PE', 1))
  assert.throws(() => trade(fixtures, 558, 100, 'PE', 1))
  assert.throws(() => strategy(fixtures, 556, 'Short straddle'))
})
test('exited positions remain realized and rewinding respects entry and exit times', () => {
  const leg = { ...trade(fixtures, 557, 100, 'CE', 1), lots: 2, exit: 9, exitAt: 558 }
  const at = (t) => positions(fixtures, [leg], t)[0]
  assert.equal(at(556).pending, true)
  assert.equal(at(556).pnl, 0)
  assert.equal(at(557).closed, false)
  assert.equal(at(559).pnl, 40)
  const book = portfolio([at(559)], snap)
  assert.equal(book.realized, 40)
  assert.equal(book.expiry(0), 40)
})
test('positions carry into the next session at its prices', () => {
  const today = { ...fixtures, day: '2026-12-04' }
  const next = {
    ...fixtures,
    day: '2026-12-07',
    chain: { '100CE': [[557, 12]], '110CE': [[556, 1]] },
  }
  const open = trade(today, 558, 100, 'CE', 1)
  const exited = { ...trade(today, 556, 110, 'CE', -1), exitAt: 557, exit: 3 }
  const legs = carry(today, [open, exited])
  assert.equal(legs[0].day, '2026-12-04')
  assert.deepEqual(legs[0].closes, { '2026-12-04': 9 })
  assert.equal(legs[1].exitDay, '2026-12-04')
  const [a, b] = positions(next, legs, 556)
  assert.equal(a.carried, true)
  assert.equal(a.pending, false)
  assert.equal(a.mark, 9)
  assert.equal(a.stale, true)
  assert.equal(positions(next, legs, 557)[0].pnl, 30)
  assert.equal(b.closed, true)
  assert.equal(b.pnl, -10)
  const later = positions(next, [...legs, trade(next, 557, 100, 'CE', -1)], 556)[2]
  assert.equal(later.pending, true)
})
test('going back a session leaves later trades pending and later exits open', () => {
  const first = { ...fixtures, day: '2026-12-03', chain: { '100CE': [[558, 6]] } }
  const second = { ...fixtures, day: '2026-12-04' }
  const third = { ...fixtures, day: '2026-12-07', chain: { '100CE': [[558, 11]] } }
  const held = { ...trade(first, 558, 100, 'CE', 1), exitAt: 557, exitDay: '2026-12-07', exit: 10 }
  const fresh = trade(second, 557, 110, 'CE', -1)
  // Forward 03 → 04 → 07 records each day's close, then back to 04.
  const legs = carry(second, carry(first, [held]).concat(fresh))
  assert.deepEqual(legs[0].closes, { '2026-12-03': 6, '2026-12-04': 9 })
  const [a, b] = positions(first, legs, 558)
  assert.equal(a.pending, false)
  assert.equal(a.closed, false)
  assert.equal(b.pending, true)
  assert.equal(b.pnl, 0)
  // Before its first trade on 07 Dec, the leg is valued at the 04 Dec close.
  const early = positions(third, legs, 556)[0]
  assert.equal(early.mark, 9)
  assert.equal(positions(third, legs, 557)[0].closed, true)
  assert.equal(positions(third, legs, 557)[0].pnl, 40)
  // Back on 04 Dec, the fallback is the 03 Dec close, not a later one.
  const back = positions({ ...second, chain: {} }, legs, 556)[0]
  assert.equal(back.mark, 6)
})
test('bull spread reports exact risk limits and breakeven', () => {
  const legs = [trade(fixtures, 556, 100, 'CE', 1), trade(fixtures, 556, 110, 'CE', -1)]
  const book = portfolio(positions(fixtures, legs, 557), snap)
  assert.equal(book.max, 70)
  assert.equal(book.min, -30)
  assert.deepEqual(book.roots, [103])
  assert.equal(book.total, 10)
  close(book.current(105), book.total)
})
test('short call risk is unbounded and put payoff stops at zero spot', () => {
  const calc = (t, side) =>
    portfolio(positions(fixtures, [trade(fixtures, 557, 100, t, side)], 557), snap)
  assert.equal(calc('CE', -1).min, -Infinity)
  assert.deepEqual(calc('CE', -1).roots, [107])
  assert.equal(calc('PE', 1).max, 970)
  assert.deepEqual(calc('PE', 1).roots, [97])
})
test('volatility inverts prices for both sides and is absent at expiry', () => {
  for (const type of ['CE', 'PE']) {
    const price = black(100, 102, type, 0.2 * 0.12)
    close(implied(100, 102, type, price, 0.12), 0.2)
    assert.equal(implied(100, 102, type, price, 0), null)
  }
})
