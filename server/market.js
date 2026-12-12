import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import {
  archive,
  earliest,
  indices,
  isDate,
  MarketError,
  partition,
  shiftDate,
  today,
} from './archive.js'
import { dailyReport, shared, spotMonth } from './provider.js'
import { catalogue, contracts, contractId, optionBars } from './optionArchive.js'
export { api } from './provider.js'
export { indices, isDate, MarketError, shiftDate, today } from './archive.js'

export function bars(candles, day) {
  return partition(candles, day, day)[0]?.[1].map((c) => c.slice(0, 3)) || []
}
function validate(symbol, day, mode = 'auto') {
  if (
    typeof symbol !== 'string' ||
    !Object.hasOwn(indices, symbol) ||
    !isDate(day) ||
    day < earliest ||
    day >= today() ||
    !['auto', 'minute', 'daily', 'local'].includes(mode)
  )
    throw new MarketError('Choose a completed trading day from January 2022 onwards.')
}
async function indexSession(symbol, day) {
  const a = archive()
  if (!a.has('spot', symbol, day)) await spotMonth(symbol, day)
  return a.get('spot', symbol, day)
}
async function dailyBook(symbol, day) {
  if (symbol === 'SENSEX')
    throw new MarketError(
      'SENSEX requires Upstox option minutes. The NSE archive only covers NSE indices.',
    )
  await dailyReport(day)
  const book = archive().get('daily', symbol, day)
  if (!book) throw new MarketError('No NSE option trades for this index on ' + day + '.')
  return book
}
export async function expiries(symbol, day, mode = 'auto') {
  if (day === undefined) {
    if (typeof symbol !== 'string' || !Object.hasOwn(indices, symbol))
      throw new MarketError('Invalid symbol.')
    return catalogue(symbol)
  }
  validate(symbol, day, mode)
  if (!(await indexSession(symbol, day)))
    throw new MarketError('No session on ' + day + '. Select a trading day in History.')
  if (mode === 'auto' || mode === 'local') {
    const list = archive().get('imported', symbol, day)
    if (list?.length) return { list, mode: 'local' }
    if (mode === 'local') throw new MarketError('No imported option chain for this session.')
  }
  let result
  if (mode !== 'daily') {
    try {
      result = await catalogue(symbol)
    } catch (e) {
      if (mode === 'minute' || symbol === 'SENSEX') throw e
    }
    if (result) {
      const list = result.list.filter((d) => d >= day)
      if (list.length && (day >= result.list[0] || list[0] <= shiftDate(day, 7) || mode === 'minute')) {
        if (list[0] > shiftDate(day, 100))
          throw new MarketError('No nearby Upstox expiries. First listed expiry is ' + list[0] + '.')
        return { ...result, list, mode: 'minute' }
      }
      if (mode === 'minute' || symbol === 'SENSEX')
        throw new MarketError(
          'No nearby Upstox expiries. First listed expiry is ' + result.list[0] + '.',
        )
    }
  }
  const daily = await dailyBook(symbol, day)
  return { list: Object.keys(daily).sort(), mode: 'daily' }
}
export async function adjacentSession(symbol, day, expiry, step, mode = 'auto') {
  validate(symbol, day, mode)
  if (!isDate(expiry) || day > expiry || ![1, -1].includes(step))
    throw new MarketError('Invalid session boundary.')
  for (let i = 1; i <= 15; i++) {
    const d = shiftDate(day, i * step)
    if (d < earliest || d > expiry || d >= today()) break
    if (await indexSession(symbol, d)) return d
  }
  return null
}
export function windowOf(strikes, target) {
  const best = strikes.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a))
  const pos = strikes.indexOf(best)
  const selected = strikes.slice(Math.max(0, pos - 12), pos + 13)
  return { strikes: selected, lower: selected[0] > strikes[0], upper: selected.at(-1) < strikes.at(-1) }
}
export function closeReplay(index, book, symbol, day, expiry, center) {
  const series = book[expiry]
  if (!series) throw new MarketError('No traded NSE contracts for this expiry on ' + day + '.')
  const strikes = [...new Set(Object.keys(series.quotes).map((k) => parseInt(k)))].sort((a, b) => a - b)
  const close = index.spot.at(-1)[1]
  const window = windowOf(strikes, center || close),
    chain = {}
  for (const strike of window.strikes)
    for (const type of ['CE', 'PE']) {
      const key = strike + type,
        q = series.quotes[key]
      if (q) chain[key] = [[930, ...q]]
    }
  return {
    symbol,
    day,
    expiry,
    mode: 'daily',
    lot: series.lot,
    spot: [[930, close]],
    indexSeries: index.spot,
    open: index.open,
    ...window,
    chain,
  }
}
export async function replay(symbol, day, expiry, center = 0, mode = 'auto') {
  validate(symbol, day, mode)
  if (!isDate(expiry) || day > expiry || !Number.isInteger(center) || center < 0 || center > 1000000)
    throw new MarketError('Choose a valid strike and expiry on or after the replay day.')
  if (mode === 'auto') mode = (await expiries(symbol, day)).mode
  return shared([symbol, day, expiry, center, mode].join('-'), async () => {
    if (mode === 'minute') {
      // Preserve snapshots from earlier installations, including offline sessions.
      try {
        const file = '.data/market/session-' + [symbol, day, expiry, center].join('-') + '.json.gz'
        return { ...JSON.parse(gunzipSync(await readFile(file))), mode }
      } catch (e) {
        if (e.code !== 'ENOENT' && !(e instanceof SyntaxError) && !e.code?.startsWith('Z_')) throw e
      }
    }
    const index = await indexSession(symbol, day)
    if (!index) throw new MarketError('No completed trading session for ' + day + '.')
    if (mode === 'local') {
      const file = archive().get('local', symbol, day, expiry)
      if (!file)
        throw new MarketError('Import the matching option minutes for ' + day + ' before continuing.')
      const strikes = [...new Set(Object.keys(file.chain).map((k) => parseInt(k)))].sort((a, b) => a - b)
      const window = windowOf(strikes, center || index.open)
      const chain = Object.fromEntries(
        Object.entries(file.chain).filter(([k]) => window.strikes.includes(parseInt(k))),
      )
      return { ...index, symbol, day, expiry, mode, lot: file.lot, ...window, chain }
    }
    if (mode === 'daily')
      return closeReplay(index, await dailyBook(symbol, day), symbol, day, expiry, center)
    const rows = await contracts(symbol, expiry)
    const strikes = [...new Set(rows.map((c) => c.strike_price))].sort((a, b) => a - b)
    const window = windowOf(strikes, center || index.open)
    const queue = rows.filter((c) => window.strikes.includes(c.strike_price))
    const chain = {}
    async function worker() {
      while (queue.length) {
        const c = queue.pop()
        try {
          chain[contractId(c)] = await optionBars(symbol, c, day)
        } catch (e) {
          queue.length = 0
          throw e
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
    if (!Object.values(chain).some((b) => b.length))
      throw new MarketError(
        'No option trades for that day and expiry. Try a nearer expiry or daily closes.',
      )
    return { ...index, symbol, day, expiry, mode, lot: rows[0].lot_size, ...window, chain }
  })
}

export function coverage(symbol, month) {
  if (
    typeof symbol !== 'string' ||
    !Object.hasOwn(indices, symbol) ||
    typeof month !== 'string' ||
    !isDate(month + '-01') ||
    month < earliest.slice(0, 7) ||
    month > today().slice(0, 7)
  )
    throw new MarketError('Invalid archive month or index.')
  const a = archive(),
    start = month + '-01',
    end = month + '-31'
  const first =
    a.days('instruments', symbol)[0] ||
    a.get('past', symbol, a.days('past', symbol).at(-1) || today())?.[0]
  return {
    today: today(),
    earliest,
    first,
    spot: a.stats('spot', symbol),
    daily: a.stats('daily', symbol),
    contracts: a.stats('contract', symbol).count,
    complete: a.stats('complete', symbol).count,
    chains: a.stats('instruments', symbol).count,
    indexed: a.days('month', symbol, start, end).length > 0,
    days: a.days('spot', symbol, start, end),
    closes: a.days('daily', symbol, start, end),
    imports: a.days('imported', symbol, start, end),
  }
}
