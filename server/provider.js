import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import {
  archive,
  indices,
  MarketError,
  partition,
  throttle,
  shiftDate,
  today,
  isDate,
} from './archive.js'

const pending = new Map()
export async function shared(key, load) {
  if (pending.has(key)) return pending.get(key)
  if (pending.size > 256) throw new MarketError('Too many history requests. Try again shortly.')
  const task = Promise.resolve().then(load)
  pending.set(key, task)
  try {
    return await task
  } finally {
    pending.delete(key)
  }
}
async function download(url, source, background, headers) {
  for (let i = 0; i < 4; i++) {
    await throttle(source, background)
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(45000),
      redirect: 'error',
    }).catch(() => null)
    if (res && res.status < 500 && res.status !== 429) return res
    await res?.body?.cancel()
    const retry = Number(res?.headers.get('retry-after'))
    if (i === 3 || retry > 120 || (!background && retry > 5))
      throw new MarketError(
        res?.status === 429
          ? 'Request limit reached. Retry later.'
          : source + ' unavailable. Retry later.',
      )
    await wait(Math.max(1000 * 2 ** i, (retry || 0) * 1000) + Math.random() * 500)
  }
}
export async function api(path, params = {}, background = false) {
  const token =
    process.env.UPSTOX_ACCESS_TOKEN?.trim() ||
    (await readFile('../.upstox_token', 'utf8').catch(() => '')).trim()
  if (!token)
    throw new MarketError('Set UPSTOX_ACCESS_TOKEN or update the workspace .upstox_token file.')
  const url = new URL('https://api.upstox.com/' + path)
  url.search = new URLSearchParams(params)
  const res = await download(url, 'upstox', background, {
    Authorization: 'Bearer ' + token,
    Accept: 'application/json',
  })
  const json = await res.json().catch(() => null)
  const code = json?.errors?.[0]?.errorCode
  if (code === 'UDAPI1149')
    throw new MarketError(
      'Expired contracts require Upstox Plus. Select a current expiry or cached session.',
    )
  if (res.status === 401 || code === 'UDAPI100050')
    throw new MarketError(
      'Upstox token expired or invalid. Refresh .upstox_token or UPSTOX_ACCESS_TOKEN.',
    )
  if (!res.ok || !json?.data)
    throw new MarketError('Upstox request failed (' + (code || res.status) + '). Check date and expiry.')
  return json.data
}
export async function series(key, from, to, expired, background) {
  const prefix = expired ? 'v2/expired-instruments/historical-candle/' : 'v3/historical-candle/'
  const path =
    prefix + encodeURIComponent(key) + (expired ? '/1minute/' : '/minutes/1/') + to + '/' + from
  const { candles } = await api(path, {}, background)
  if (!Array.isArray(candles)) throw new MarketError('Invalid candle response.')
  return partition(candles, from, to)
}
export async function spotMonth(symbol, day, background = false) {
  const start = day.slice(0, 7) + '-01'
  const last = shiftDate(shiftDate(start, 32).slice(0, 7) + '-01', -1)
  const end = last < today() ? last : shiftDate(today(), -1)
  if (end < start) return []
  return shared('spot' + symbol + end, async () => {
    const store = archive()
    if (!store.has('month', symbol, end)) {
      const days = await series(indices[symbol], start, end, false, background)
      if (!days.length && end === last)
        throw new MarketError('No index data for ' + symbol + ' ' + start.slice(0, 7))
      const rows = days.map(([d, spot]) => [
        'spot',
        symbol,
        d,
        '',
        { spot, open: spot[0][4] ?? spot[0][1] },
      ])
      if (days.length) store.putMany([...rows, ['month', symbol, end, '', days.length]])
    }
    return store.days('spot', symbol, start, end)
  })
}
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
function iso(s) {
  if (isDate(s)) return s
  const [d, m, y] = s.trim().split('-')
  return [y, String(months.indexOf(m?.toUpperCase()) + 1).padStart(2, '0'), d.padStart(2, '0')].join('-')
}
export function legacyLot(symbol, expiry) {
  if (symbol === 'NIFTY') return expiry < '2024-05' ? 50 : 25
  if (symbol === 'FINNIFTY') return expiry < '2024-07-30' ? 40 : 25
  return expiry < '2023-07' ? 25 : 15
}
export function parseReport(csv, day) {
  const [head, ...lines] = csv.trim().split(/\r?\n/)
  const names = head.trim().split(',')
  const cols = [
    'SYMBOL TckrSymb',
    'EXPIRY_DT FininstrmActlXpryDt',
    'STRIKE_PR StrkPric',
    'OPTION_TYP OptnTp',
    'CONTRACTS TtlTradgVol',
    'CLOSE ClsPric',
    'OPEN_INT OpnIntrst',
    'TIMESTAMP TradDt',
    'NewBrdLotQty',
  ].map((pair) => names.findIndex((n) => pair.split(' ').includes(n)))
  if (cols.slice(0, 8).includes(-1)) throw new MarketError('Unknown NSE report format.')
  const book = {}
  for (const line of lines) {
    if (!/,(NIFTY|BANKNIFTY|FINNIFTY),/.test(line)) continue
    const r = line.split(',')
    const [symbol, exp, k, type, volume, price, oi, stamp, lot] = cols.map((i) => r[i])
    if (!['CE', 'PE'].includes(type) || !(+volume > 0 && +price > 0 && +k > 0)) continue
    if (!['NIFTY', 'FINNIFTY', 'BANKNIFTY'].includes(symbol) || iso(stamp) !== day)
      throw new MarketError('Unexpected NSE report date or symbol.')
    let expiry = iso(exp)
    if (expiry === '2023-06-29') expiry = '2023-06-28'
    if (symbol === 'BANKNIFTY' && expiry === '2025-01-29') expiry = '2025-01-30'
    if (!isDate(expiry) || expiry < day) continue
    const size = +lot || legacyLot(symbol, expiry)
    const item = ((book[symbol] ??= {})[expiry] ??= { lot: size, quotes: {} })
    item.quotes[+k + type] = [+price, +oi, +volume * size]
  }
  if (!book.NIFTY || !book.BANKNIFTY) throw new MarketError('Incomplete NSE report for ' + day)
  return book
}
export async function dailyReport(day, background = false) {
  return shared('nse' + day, async () => {
    const store = archive()
    if (store.has('report', 'NSE', day)) return
    const [y, m, d] = day.split('-'),
      month = months[+m - 1]
    const path =
      day < '2024-07-08'
        ? 'historical/DERIVATIVES/' + y + '/' + month + '/fo' + d + month + y + 'bhav.csv.zip'
        : 'fo/BhavCopy_NSE_FO_0_0_0_' + y + m + d + '_F_0000.csv.zip'
    const res = await download('https://nsearchives.nseindia.com/content/' + path, 'nse', background, {
      'User-Agent': 'Mozilla/5.0',
    })
    if (!res.ok) throw new MarketError('NSE report unavailable for ' + day + ' (' + res.status + ').')
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()), {
      filter: (f) => f.originalSize < 64000000 && /\.csv$/i.test(f.name),
    })
    const book = parseReport(new TextDecoder().decode(Object.values(zip)[0]), day)
    store.putMany([
      ...Object.entries(book).map(([s, b]) => ['daily', s, day, '', b]),
      ['report', 'NSE', day, '', true],
    ])
  })
}
