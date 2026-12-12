import test from 'node:test'
import assert from 'node:assert/strict'
import { openArchive, partition } from '../server/archive.js'
import { parseReport, shared, legacyLot } from '../server/provider.js'
import { parseMinuteFile } from '../server/importMinutes.js'
import { closeReplay, expiries, coverage, replay, windowOf } from '../server/market.js'
import {
  snapshot,
  positions,
  portfolio,
  trade,
  adjust,
  journal,
  greeks,
  scenario,
  black,
} from '../src/engine.js'

test('archive keys isolate expiry and symbol, empty checkpoints persist and writes roll back together', (t) => {
  const a = openArchive(':memory:')
  t.after(() => a.close())
  const day = '2022-01-03'
  a.put('option', 'NIFTY', day, [[556, 1]], 'a')
  a.put('option', 'BANKNIFTY', day, [], 'a')
  a.put('option', 'NIFTY', day, [[558, 2]], 'b')
  assert.deepEqual(a.get('option', 'NIFTY', day, 'a'), [[556, 1]])
  assert.deepEqual(a.get('option', 'BANKNIFTY', day, 'a'), [])
  assert.equal(a.get('option', 'NIFTY', day, 'missing'), undefined)
  assert.throws(() =>
    a.putMany([
      ['option', 'NIFTY', day, 'a', []],
      ['option', null, day, 'b', []],
    ]),
  )
  assert.deepEqual(a.get('option', 'NIFTY', day, 'a'), [[556, 1]])
  assert.equal(a.stats('option', 'NIFTY').count, 2)
})
test('shared throttle reserves headroom for interactive requests and isolates providers', (t) => {
  const a = openArchive(':memory:')
  t.after(() => a.close())
  for (let i = 0; i < 380; i++) assert.equal(a.reserve('upstox', true, i * 145), 0)
  assert.ok(a.reserve('upstox', true, 55100) > 0)
  assert.equal(a.reserve('upstox', false, 55100), 0)
  assert.equal(a.reserve('nse', true, 55100), 0)
  assert.ok(a.reserve('nse', false, 55100) > 0)
  assert.equal(a.reserve('upstox', true, 1800001), 0)
})
test('concurrent work is deduplicated, failures can be retried', async () => {
  let calls = 0
  const run = () => shared('fixture', () => ++calls)
  assert.deepEqual(await Promise.all([run(), run()]), [1, 1])
  await assert.rejects(
    shared('fixture', () => {
      throw Error('retry')
    }),
  )
  assert.equal(await run(), 2)
})
test('candle import groups by IST session, filters outside the interval and deduplicates', () => {
  const c = (stamp, v) => [stamp + ':00+05:30', 1, 4, 1, v, 55, 66]
  const days = partition(
    [
      c('2022-01-03T09:15', 2),
      c('2022-01-03T09:15', 3),
      c('2022-01-03T15:30', 5),
      c('2022-01-04T09:15', 6),
    ],
    '2022-01-03',
    '2022-01-03',
  )
  assert.deepEqual(days, [['2022-01-03', [[556, 3, 66, 55, 1, 4, 1]]]])
})
const legacy = ['SYMBOL,EXPIRY_DT,STRIKE_PR,OPTION_TYP,CONTRACTS,CLOSE,OPEN_INT,TIMESTAMP'].map(
  (h) => 'INSTRUMENT,' + h,
)
const row = (s, v = 2) => 'OPTIDX,' + s + ',06-Jan-2022,17600,CE,' + v + ',123.65,2640500,03-JAN-2022'
const day = '2022-01-03',
  expiry = '2022-01-06'
test('early option replay exposes one close, permits no intraday fills, and ignores zero-volume prices', () => {
  const book = parseReport(
    [...legacy, row('NIFTY'), row('BANKNIFTY'), row('NIFTY', 0).replace('17600', '17650')].join('\n'),
    day,
  )
  assert.equal(book.BANKNIFTY[expiry].lot, 25)
  const d = closeReplay(
    {
      spot: [
        [556, 17500],
        [930, 17635],
      ],
      open: 17400,
    },
    book.NIFTY,
    'NIFTY',
    day,
    expiry,
    0,
  )
  assert.equal(d.lot, 50)
  assert.deepEqual(d.strikes, [17600])
  assert.deepEqual(d.spot, [[930, 17635]])
  assert.equal(d.mode, 'daily')
  assert.throws(() => trade(d, 929, 17600, 'CE', 1))
  assert.equal(trade(d, 930, 17600, 'CE', 1).entry, 123.65)
  assert.equal(snapshot(d, 930).quotes['17600CE'].volume, 100)
  assert.equal(legacyLot('FINNIFTY', '2024-07-23'), 40)
  assert.equal(legacyLot('FINNIFTY', '2024-07-30'), 25)
  assert.throws(() => parseReport([...legacy, row('NIFTY')].join('\n'), '2022-01-04'))
})
test('modern report reads contract size, actual expiry and OI', () => {
  const header =
    'TradDt,TckrSymb,FininstrmActlXpryDt,StrkPric,OptnTp,TtlTradgVol,ClsPric,OpnIntrst,NewBrdLotQty'
  const book = parseReport(
    [
      header,
      ...['NIFTY', 'BANKNIFTY'].map((s) => '2025-01-01,' + s + ',2025-01-30,24000,PE,3,100.5,4000,75'),
    ].join('\n'),
    '2025-01-01',
  )
  assert.deepEqual(book.NIFTY['2025-01-30'].quotes['24000PE'], [100.5, 4000, 225])
})
test('invalid dates, modes, and symbols never reach upstream', async () => {
  await assert.rejects(expiries('NIFTY', '2021-12-31'))
  await assert.rejects(replay('NIFTY', day, expiry, 0, 'invalid'))
  await assert.rejects(replay('NIFTY', day, expiry, -1))
  assert.throws(() => coverage('__proto__', '2022-01'))
  assert.throws(() => coverage('NIFTY', '2022-13'))
  assert.equal(
    windowOf(
      Array.from({ length: 60 }, (_, i) => i + 1),
      34,
    ).strikes.length,
    25,
  )
})
test('imported minutes reject mixed sessions and duplicate bars and defer fill until the bar closes', () => {
  const header = 'symbol,day,expiry,lot,strike,type,time,close,oi,volume'
  const first = 'NIFTY,2022-01-03,2022-01-06,50,17600,CE,09:15,125,300,100'
  const csv = header + '\n' + first
  assert.deepEqual(parseMinuteFile(csv).chain['17600CE'], [[556, 125, 300, 100]])
  assert.throws(() => parseMinuteFile(csv + '\n' + first))
  assert.throws(() => parseMinuteFile(csv + '\n' + first.replace(day, '2022-01-04')))
  assert.throws(() => parseMinuteFile(csv.replace('09:15', '15:30')))
  assert.throws(() => parseMinuteFile(csv.replace('125', 'NaN')))
})
test('rolls split the open lots and cannot partially fill on stale quotes', () => {
  const d = {
    day,
    lot: 50,
    chain: {
      '100CE': [
        [556, 4],
        [557, 6],
      ],
      '110CE': [[557, 3]],
    },
  }
  const legs = [{ ...trade(d, 556, 100, 'CE', 1), lots: 3 }]
  const next = { strike: 110, type: 'CE', side: 1 }
  assert.throws(() => adjust(d, legs, 0, 556, 1, next))
  assert.throws(() => adjust(d, legs, 0, 557, 4, next))
  const changed = adjust(d, legs, 0, 557, 1, next)
  assert.equal(legs[0].lots, 3)
  const rows = positions(d, changed, 557)
  assert.deepEqual(
    rows.map((r) => r.lots),
    [1, 2, 1],
  )
  assert.equal(rows[0].pnl, 100)
  assert.equal(journal(d, rows, 557).length, 4)
  assert.equal(journal(d, positions(d, changed, 556), 556).length, 2)
})
test('forward Greeks agree with finite differences and scenarios respect expiry', () => {
  const price = (f) => black(f, 100, 'CE', 0.2 * 0.15)
  const g = greeks(102, 100, 'CE', 0.2, 0.15)
  assert.ok(Math.abs(g.delta - (price(102.01) - price(101.99)) / 0.02) < 0.0001)
  assert.ok(g.gamma > 0 && g.vega > 0 && g.theta < 0)
  const snap = { spot: 102, forward: 102, rootT: 0.15, quotes: { '100CE': { vol: 0.2 } } }
  const book = portfolio(
    [{ strike: 100, type: 'CE', quantity: 50, entry: 3, pnl: (price(102) - 3) * 50 }],
    snap,
  )
  assert.ok(Math.abs(scenario(book, snap, 0, 0, 0) - book.total) < 1e-6)
  assert.equal(scenario(book, snap, 0, 15, 10), book.expiry(102))
  assert.equal(scenario(book, { ...snap, quotes: {} }, 0, 0, 0), null)
})
