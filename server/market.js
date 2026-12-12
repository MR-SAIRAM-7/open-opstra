import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'

export const indices = {
  NIFTY: 'NSE_INDEX|Nifty 50',
  BANKNIFTY: 'NSE_INDEX|Nifty Bank',
  SENSEX: 'BSE_INDEX|SENSEX',
  FINNIFTY: 'NSE_INDEX|Nifty Fin Service',
}
export const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10)
export function isDate(s) {
  return (
    typeof s === 'string' &&
    /^20\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s)
  )
}

export class MarketError extends Error {}
class NoSession extends MarketError {}
const pending = new Map()
const dir = '.data/market'
async function cached(key, load) {
  if (pending.has(key)) return pending.get(key)
  const task = (async () => {
    const path = dir + '/' + key + '.json.gz'
    try {
      return JSON.parse(gunzipSync(await readFile(path)))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    const data = await load()
    await mkdir(dir, { recursive: true })
    await writeFile(path + '.tmp', gzipSync(JSON.stringify(data)))
    await rename(path + '.tmp', path)
    return data
  })()
  pending.set(key, task)
  try {
    return await task
  } finally {
    pending.delete(key)
  }
}

let nextCall = 0
export async function api(path, params = {}) {
  const token =
    process.env.UPSTOX_ACCESS_TOKEN?.trim() ||
    (await readFile('../.upstox_token', 'utf8').catch(() => '')).trim()
  if (!token)
    throw new MarketError(
      'Set UPSTOX_ACCESS_TOKEN in simulator/.env or update the workspace .upstox_token file.',
    )
  const url = new URL('https://api.upstox.com/' + path)
  url.search = new URLSearchParams(params)
  const start = Math.max(nextCall, Date.now())
  nextCall = start + 130
  await wait(start - Date.now())
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  }).catch(() => null)
  if (!res) throw new MarketError('Upstox is unreachable. Check your connection and retry.')
  const json = await res.json().catch(() => null)
  const code = json?.errors?.[0]?.errorCode
  if (code === 'UDAPI1149')
    throw new MarketError(
      'Expired contracts require Upstox Plus. Select a current expiry or a cached session.',
    )
  if (res.status === 401 || code === 'UDAPI100050')
    throw new MarketError(
      'Upstox token expired or invalid. Refresh .upstox_token or UPSTOX_ACCESS_TOKEN to load new data.',
    )
  if (res.status === 429) throw new MarketError('Upstox rate limit reached. Please retry later.')
  if (!res.ok || !json?.data)
    throw new MarketError(
      'Upstox request failed (' + (code || res.status) + '). Check the date and expiry.',
    )
  return json.data
}

export async function expiries(symbol) {
  const instrument_key = indices[symbol]
  const date = today()
  const results = await Promise.allSettled([
    cached('past-' + symbol + date, () => api('v2/expired-instruments/expiries', { instrument_key })),
    cached('active-' + symbol + date, async () => [
      ...new Set((await api('v2/option/contract', { instrument_key })).map((c) => c.expiry)),
    ]),
  ])
  const list = [...new Set(results.flatMap((r) => r.value || []))].sort()
  if (!list.length) throw results[0].reason || new MarketError('No expiries found.')
  return { list, warning: results.find((r) => r.reason)?.reason.message }
}

// Upstox timestamps label the beginning of each one-minute bar. Expose it at the close.
export function bars(candles, day) {
  return candles
    .filter((c) => c[0].startsWith(day) && c[0].slice(11, 16) >= '09:15' && c[0].slice(11, 16) < '15:30')
    .map((c) => [Number(c[0].slice(11, 13)) * 60 + Number(c[0].slice(14, 16)) + 1, c[4], c[6]])
    .sort((a, b) => a[0] - b[0])
}
async function candles(key, day, expired = false) {
  const id = encodeURIComponent(key)
  const path = expired
    ? 'v2/expired-instruments/historical-candle/' + id + '/1minute/'
    : 'v3/historical-candle/' + id + '/minutes/1/'
  return (await api(path + day + '/' + day)).candles
}

function session(symbol, day) {
  return cached('index-' + symbol + day, async () => {
    const raw = await candles(indices[symbol], day)
    const spot = bars(raw, day)
    if (!spot.length)
      throw new NoSession(
        'No index candles. Choose a trading day other than a weekend or exchange holiday.',
      )
    const open = raw.find((c) => c[0].slice(11, 16) === '09:15')?.[1] ?? spot[0][1]
    return { spot, open }
  })
}

export const shiftDate = (d, n) =>
  new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
const holidays = new Set()
// The nearest completed session before (step -1) or after (step 1) `day`, never past the
// expiry, looking at most ten calendar days away. Null when there is none.
export async function adjacentSession(symbol, day, expiry, step) {
  if (
    !Object.hasOwn(indices, symbol) ||
    !isDate(day) ||
    !isDate(expiry) ||
    day > expiry ||
    (step !== 1 && step !== -1)
  )
    throw new MarketError('Choose a completed trading day on or before the selected expiry.')
  for (let i = 1; i <= 10; i++) {
    const d = shiftDate(day, i * step)
    if (d > expiry || d >= today()) break
    if (holidays.has(symbol + d)) continue
    try {
      await session(symbol, d)
      return d
    } catch (e) {
      if (!(e instanceof NoSession)) throw e
      holidays.add(symbol + d)
    }
  }
  return null
}

export async function replay(symbol, day, expiry, center = 0) {
  if (
    !Object.hasOwn(indices, symbol) ||
    !isDate(day) ||
    !isDate(expiry) ||
    day >= today() ||
    day > expiry ||
    !Number.isInteger(center) ||
    center < 0 ||
    center > 1000000
  )
    throw new MarketError('Choose a completed trading day on or before the selected expiry.')
  return cached(['session', symbol, day, expiry, center].join('-'), async () => {
    const instrument_key = indices[symbol]
    const index = await session(symbol, day)
    const expired = expiry < today()
    const rows = await cached('instruments-' + symbol + expiry + '-' + expired, async () => {
      const prefix = expired ? 'v2/expired-instruments/' : 'v2/'
      const all = await api(prefix + 'option/contract', { instrument_key, expiry_date: expiry })
      const rows = all.filter((c) => c.expiry === expiry)
      if (!rows.length) throw new MarketError('No contracts for this expiry. Select another expiry.')
      return rows
    })
    const strikes = [...new Set(rows.map((c) => c.strike_price))].sort((a, b) => a - b)
    const target = center || index.open
    const atm = strikes.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a))
    const pos = strikes.indexOf(atm)
    const selected = strikes.slice(Math.max(0, pos - 12), pos + 13)
    const queue = rows.filter((c) => selected.includes(c.strike_price))
    const chain = {}
    async function worker() {
      while (queue.length) {
        const c = queue.pop()
        const id = c.strike_price + c.instrument_type
        try {
          chain[id] = await cached([symbol, day, expiry, id].join('-'), async () =>
            bars(await candles(c.instrument_key, day, expired), day),
          )
        } catch (e) {
          queue.length = 0
          throw e
        }
      }
    }
    await Promise.all(Array.from({ length: 7 }, worker))
    if (!Object.values(chain).some((b) => b.length))
      throw new MarketError('No option trades for that day and expiry. Try a nearer expiry.')
    return {
      ...index,
      symbol,
      day,
      expiry,
      lot: rows[0].lot_size,
      strikes: selected,
      chain,
      lower: selected[0] > strikes[0],
      upper: selected.at(-1) < strikes.at(-1),
    }
  })
}
