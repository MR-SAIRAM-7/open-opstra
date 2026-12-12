import 'dotenv/config'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import { api, indices, today } from './market.js'

const dir = '.data/history'
const symbols = ['NIFTY', 'BANKNIFTY']
const end = new Date(Date.parse(today()) - 86400000).toISOString().slice(0, 10)
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
await mkdir(dir, { recursive: true })
async function cache(key, load) {
  const path = dir + '/' + key + '.gz'
  try {
    return JSON.parse(gunzipSync(await readFile(path)))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const value = await load()
  await writeFile(path + '.tmp', gzipSync(JSON.stringify(value)))
  await rename(path + '.tmp', path)
  return value
}
function iso(d) {
  if (d[4] === '-') return d
  const [day, m, y] = d.split('-')
  return [y, String(months.indexOf(m.toUpperCase()) + 1).padStart(2, '0'), day.padStart(2, '0')].join(
    '-',
  )
}
// Legacy bhavcopies omit the lot field. Old open interest on long-dated
// options may still contain odd quantities after lot revisions.
function legacyLot(s, expiry) {
  if (s === 'NIFTY') return expiry < '2021-07' ? 75 : expiry < '2024-05' ? 50 : 25
  return expiry < '2016-07'
    ? 30
    : expiry < '2018-11'
      ? 40
      : expiry < '2020-07'
        ? 20
        : expiry < '2023-07'
          ? 25
          : 15
}
function parse(csv, day) {
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  const names = header.trim().split(',')
  const col = (a, b) => names.indexOf(names.includes(a) ? a : b)
  const symbol = col('SYMBOL', 'TckrSymb'),
    expiry = col('EXPIRY_DT', 'FininstrmActlXpryDt'),
    strike = col('STRIKE_PR', 'StrkPric'),
    type = col('OPTION_TYP', 'OptnTp'),
    volume = col('CONTRACTS', 'TtlTradgVol'),
    price = col('CLOSE', 'ClsPric'),
    lot = names.indexOf('NewBrdLotQty'),
    kind = col('INSTRUMENT', 'FinInstrmTp'),
    stamp = col('TIMESTAMP', 'TradDt')
  if ([symbol, expiry, strike, type, volume, price, kind, stamp].includes(-1)) throw Error(header)
  const book = {}
  for (const s of symbols) {
    const rows = lines.filter((line) => line.includes(',' + s + ',')).map((line) => line.split(','))
    const future = rows.find(
      (r) => ['IDF', 'FUTIDX'].includes(r[kind]) && iso(r[expiry]).slice(0, 7) === day.slice(0, 7),
    )
    if (!future) continue
    if (iso(future[stamp]) !== day) throw Error('Unexpected trading day')
    const exp = iso(future[expiry])
    const series = rows.filter((r) => ['CE', 'PE'].includes(r[type]) && iso(r[expiry]) === exp)
    const size = lot >= 0 ? +series[0]?.[lot] : legacyLot(s, exp)
    const quotes = {}
    for (const row of series) {
      if (+row[volume] > 0 && +row[price] > 0) quotes[Number(row[strike]) + row[type]] = +row[price]
    }
    if (size >= 5 && size <= 200 && Object.keys(quotes).length)
      book[s] = { expiry: exp, lot: size, quotes }
  }
  if (!Object.keys(book).length) throw Error('Empty series')
  return book
}
let next = 0
async function archive(day) {
  return cache('fo-' + day, async () => {
    const [y, m, d] = day.split('-')
    const month = months[+m - 1]
    const path =
      day < '2024-07-08'
        ? 'historical/DERIVATIVES/' + y + '/' + month + '/fo' + d + month + y + 'bhav.csv.zip'
        : 'fo/BhavCopy_NSE_FO_0_0_0_' + y + m + d + '_F_0000.csv.zip'
    const start = Math.max(next, Date.now())
    next = start + 480
    await wait(Math.max(0, start - Date.now()))
    const response = await fetch('https://nsearchives.nseindia.com/content/' + path, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(25000),
    })
    if (!response.ok) throw Error('NSE ' + response.status)
    const zip = unzipSync(new Uint8Array(await response.arrayBuffer()))
    return parse(new TextDecoder().decode(Object.values(zip)[0]), day)
  })
}
const index = {}
for (const s of symbols) {
  index[s] = await cache(s + end, async () => {
    const data = {}
    for (const [first, last] of [
      ['2015-12-01', '2024-12-31'],
      ['2025-01-01', end],
    ]) {
      const path =
        'v3/historical-candle/' + encodeURIComponent(indices[s]) + '/days/1/' + last + '/' + first
      for (const row of (await api(path)).candles) data[row[0].slice(0, 10)] = row[4]
    }
    return data
  })
}
const tradingDays = Object.keys(index.NIFTY).sort()
const periods = [...new Set(tradingDays.filter((d) => d >= '2016-01-01').map((d) => d.slice(0, 7)))]
const firstDays = periods.map((p) => tradingDays.find((d) => d.startsWith(p)))
const reports = {}
async function collect(days) {
  const queue = [...new Set(days)].filter((d) => d && !reports[d])
  let count = 0
  async function worker() {
    while (queue.length) {
      const d = queue.shift()
      try {
        reports[d] = await archive(d)
      } catch (e) {
        console.warn(d, e.message)
      }
      if (++count % 30 === 0) console.log('Loaded', count, 'remaining', queue.length)
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
}
await collect(firstDays)
// NSE CMPT57291 (June 2023 holiday) and FAOP65336 (January 2025 realignment).
function actualExpiry(symbol, original) {
  if (original === '2023-06-29') return '2023-06-28'
  if (symbol === 'BANKNIFTY' && original === '2025-01-29') return '2025-01-30'
  return original
}
function schedule(symbol) {
  return firstDays.map((day) => {
    const expiry = actualExpiry(symbol, reports[day]?.[symbol]?.expiry)
    if (!expiry) return { day, missing: true }
    const idx = tradingDays.indexOf(expiry)
    if (idx < 0) return { day, expiry }
    return { day, expiry, first: day, week: tradingDays[idx - 5], eve: tradingDays[idx - 1] }
  })
}
const calendar = Object.fromEntries(symbols.map((s) => [s, schedule(s)]))
await collect(
  Object.values(calendar)
    .flat()
    .flatMap((r) => [r.week, r.eve]),
)
const output = { end, series: {} }
for (const s of symbols) {
  output.series[s] = calendar[s]
    .filter((r) => !r.expiry || r.expiry <= end)
    .map((row) => {
      const result = { month: row.day.slice(0, 7), expiry: row.expiry, settlement: index[s][row.expiry] }
      for (const k of ['first', 'week', 'eve']) {
        const day = row[k],
          batch = reports[day]?.[s]
        const previous = tradingDays[tradingDays.indexOf(day) - 1]
        if (!batch || actualExpiry(s, batch.expiry) !== row.expiry || !index[s][previous]) {
          console.warn('Missing', s, k, row.day, day, row.expiry)
          continue
        }
        result[k] = {
          day,
          reference: index[s][previous],
          lot: day < '2024-07-08' ? legacyLot(s, row.expiry) : batch.lot,
          quotes: batch.quotes,
        }
      }
      return result
    })
  const rows = output.series[s]
  console.log(
    s,
    rows.length,
    'months',
    rows.filter((r) => r.first && r.week && r.eve && r.settlement).length,
    'complete',
  )
  console.log(
    'Lot changes',
    rows.filter((r, i) => r.first?.lot !== rows[i - 1]?.first?.lot).map((r) => [r.month, r.first?.lot]),
  )
}
await writeFile(dir + '/summary.json', JSON.stringify(output))
if (
  Object.values(output.series).some(
    (rows) => rows.length < 120 || rows.some((r) => !r.first || !r.week || !r.eve || !r.settlement),
  )
) {
  throw Error(
    'Missing observations. Previous published history preserved. Rerun to retry missing dates.',
  )
}
await mkdir('src/public', { recursive: true })
await writeFile('src/public/monthly.json', JSON.stringify(output))
