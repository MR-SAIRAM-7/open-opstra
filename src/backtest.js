import { intrinsic } from './engine.js'

export const windows = {
  first: 'First trading day',
  week: '5 sessions before expiry',
  eve: '1 session before expiry',
}

const round = (n) => Math.round(n * 100) / 100

// Each row represents an independent monthly expiry. Never substitute a different
// strike or a modelled premium when the requested contract did not trade.
export function backtest(series, config) {
  const { symbol, from, to, entry, lots, cost, legs } = config
  const interval = symbol === 'NIFTY' ? 50 : 100
  let equity = 0,
    peak = 0,
    drawdown = 0,
    wins = 0
  const trades = [],
    skipped = [],
    yearly = {}
  for (const row of series) {
    const { month, expiry, settlement } = row
    if (month < from || month > to) continue
    const bar = row[entry]
    if (!bar || !Number.isFinite(settlement) || !bar.reference || !bar.lot || bar.day >= expiry) {
      skipped.push({ month, reason: 'Incomplete entry or expiry data' })
      continue
    }
    const atm = Math.round(bar.reference / interval) * interval
    const contracts = legs.map(([offset, type, side]) => {
      const strike = atm + offset * interval
      const id = strike + type
      const price = bar.quotes[id]
      const exit = round(intrinsic(settlement, strike, type))
      return { strike, type, side, price, exit, id }
    })
    const missing = contracts.filter((l) => !(l.price > 0))
    if (missing.length) {
      skipped.push({ month, reason: 'No traded close for ' + missing.map((l) => l.id).join(', ') })
      continue
    }
    const qty = bar.lot * lots
    const credit = round(contracts.reduce((n, l) => n - l.side * l.price, 0))
    const gross = round(contracts.reduce((n, l) => n + l.side * (l.exit - l.price) * qty, 0))
    const fees = round(cost * lots * legs.length)
    const pnl = round(gross - fees)
    equity = round(equity + pnl)
    peak = Math.max(peak, equity)
    const decline = round(equity - peak)
    drawdown = Math.min(decline, drawdown)
    if (pnl > 0) wins++
    trades.push({
      day: bar.day,
      expiry,
      month,
      reference: bar.reference,
      atm,
      settlement,
      qty,
      contracts,
      credit,
      gross,
      fees,
      pnl,
      equity,
      decline,
    })
    const year = month.slice(0, 4)
    const y = (yearly[year] ??= { year, trades: 0, wins: 0, pnl: 0, fees: 0 })
    y.trades++
    if (pnl > 0) y.wins++
    y.pnl = round(y.pnl + pnl)
    y.fees = round(y.fees + fees)
  }
  return { trades, skipped, yearly: Object.values(yearly), wins, equity, drawdown }
}

export function exportTrades(result, config) {
  const rows = [
    [
      'Index',
      'Month',
      'Entry',
      'Expiry',
      'Prior close',
      'ATM',
      'Settlement',
      'Units per leg',
      'Legs (entry to expiry)',
      'Credit (points)',
      'Gross INR',
      'Costs INR',
      'Net INR',
      'Cumulative INR',
      'Drawdown INR',
      'Skip reason',
    ],
  ]
  for (const t of result.trades) {
    const contracts = t.contracts
      .map((l) => (l.side === 1 ? 'Buy ' : 'Sell ') + l.id + ' ' + l.price + ' to ' + l.exit)
      .join(' | ')
    rows.push([
      config.symbol,
      t.month,
      t.day,
      t.expiry,
      t.reference,
      t.atm,
      t.settlement,
      t.qty,
      contracts,
      t.credit,
      t.gross,
      t.fees,
      t.pnl,
      t.equity,
      t.decline,
      '',
    ])
  }
  for (const s of result.skipped) rows.push([config.symbol, s.month, ...Array(13).fill(''), s.reason])
  return rows
    .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','))
    .join('\r\n')
}
