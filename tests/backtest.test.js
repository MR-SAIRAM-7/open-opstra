import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { backtest, exportTrades, windows } from '../src/backtest.js'
import { presets } from '../src/engine.js'

const settings = {
  symbol: 'NIFTY',
  entry: 'week',
  from: '2016-01',
  to: '2026-11',
  lots: 2,
  cost: 10,
  legs: presets['Short straddle'],
}
const sample = (month, settlement, lot = 75) => ({
  month,
  expiry: month + '-27',
  settlement,
  week: { day: month + '-20', reference: 8017, lot, quotes: { '8000CE': 29.25, '8000PE': 20.75 } },
})
test('prior close determines ATM, lot size follows each expiry, and costs apply per leg per lot', () => {
  const report = backtest([sample('2016-01', 8100), sample('2021-11', 7990, 50)], settings)
  assert.equal(report.trades[0].atm, 8000)
  assert.equal(report.trades[0].qty, 150)
  assert.equal(report.trades[0].gross, -7500)
  assert.equal(report.trades[0].fees, 40)
  assert.equal(report.drawdown, -7540)
  assert.equal(report.trades[1].pnl, 3960)
  assert.equal(report.equity, -3580)
  assert.equal(report.wins, 1)
  assert.equal(report.yearly.length, 2)
})
test('months outside the requested range are excluded, unavailable legs skip a trade with a reason', () => {
  const partial = sample('2016-03', 8050)
  delete partial.week.quotes['8000PE']
  const report = backtest([sample('2016-01', 8010), partial, sample('2016-04', 8000)], {
    ...settings,
    from: '2016-03',
    to: '2016-03',
  })
  assert.equal(report.trades.length, 0)
  assert.equal(report.skipped.length, 1)
  assert.match(exportTrades(report, settings), /8000PE/)
})
const file = 'src/public/monthly.json'
test(
  'published history covers consecutive monthly expiries for at least ten years',
  { skip: !existsSync(file) },
  () => {
    const { series } = JSON.parse(readFileSync(file, 'utf8'))
    for (const symbol of ['NIFTY', 'BANKNIFTY']) {
      const rows = series[symbol]
      assert.ok(rows.length >= 120)
      for (const [i, r] of rows.entries()) {
        assert.equal(r.month, new Date(Date.UTC(2016, i, 1)).toISOString().slice(0, 7))
        assert.ok(r.settlement > 0 && r.expiry.startsWith(r.month))
        assert.ok(r.first.day < r.week.day && r.week.day < r.eve.day && r.eve.day < r.expiry)
        assert.equal(r.first.lot, r.eve.lot)
        assert.equal(r.week.lot, r.eve.lot)
      }
      for (const entry of Object.keys(windows)) {
        for (const legs of Object.values(presets)) {
          const report = backtest(rows, { ...settings, symbol, entry, legs, to: rows.at(-1).month })
          assert.equal(report.skipped.length + report.trades.length, rows.length)
          assert.ok(report.trades.length >= 120)
          assert.ok(Number.isFinite(report.equity))
        }
      }
    }
  },
)
