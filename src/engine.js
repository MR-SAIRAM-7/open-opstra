export const indices = {
  NIFTY: 'NIFTY 50',
  BANKNIFTY: 'BANKNIFTY',
  SENSEX: 'SENSEX',
  FINNIFTY: 'FINNIFTY',
}
export const num = (x, d = 2) =>
  x == null
    ? '—'
    : x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−')
export const money = (x, d = 0, sign = false) =>
  !Number.isFinite(x)
    ? x == null || Number.isNaN(x)
      ? '—'
      : 'Unlimited'
    : (Math.abs(x) < 0.5 * 10 ** -d ? '' : x < 0 ? '−' : sign ? '+' : '') + '₹' + num(Math.abs(x), d)
export const tone = (x) => (x > 0 ? 'green' : x < 0 ? 'red' : '')
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export const date = (d) => {
  const [y, m, day] = d.split('-')
  return [day, months[m - 1], y].join(' ')
}
export const time = (m) => [Math.floor(m / 60), m % 60].map((i) => ('0' + i).slice(-2)).join(':')
export function last(series = [], minute) {
  let l = 0,
    r = series.length
  while (l < r) {
    const mid = (l + r) >> 1
    if (series[mid][0] <= minute) l = mid + 1
    else r = mid
  }
  return series[l - 1]
}
export const nearest = (strikes, spot) =>
  strikes.reduce((a, b) => (Math.abs(b - spot) < Math.abs(a - spot) ? b : a))
export const presets = {
  'Long call': [[0, 'CE', 1]],
  'Long put': [[0, 'PE', 1]],
  'Short call': [[0, 'CE', -1]],
  'Short put': [[0, 'PE', -1]],
  'Bull put spread': [
    [0, 'PE', -1],
    [-3, 'PE', 1],
  ],
  'Bear call spread': [
    [0, 'CE', -1],
    [3, 'CE', 1],
  ],
  'Synthetic long': [
    [0, 'CE', 1],
    [0, 'PE', -1],
  ],
  'Synthetic short': [
    [0, 'CE', -1],
    [0, 'PE', 1],
  ],
  'Call butterfly': [
    [-3, 'CE', 1],
    [0, 'CE', -1],
    [0, 'CE', -1],
    [3, 'CE', 1],
  ],
  'Put butterfly': [
    [-3, 'PE', 1],
    [0, 'PE', -1],
    [0, 'PE', -1],
    [3, 'PE', 1],
  ],
  'Call ratio spread': [
    [0, 'CE', 1],
    [3, 'CE', -1],
    [3, 'CE', -1],
  ],
  'Put ratio spread': [
    [0, 'PE', 1],
    [-3, 'PE', -1],
    [-3, 'PE', -1],
  ],
  'Iron condor': [
    [-2, 'PE', -1],
    [-5, 'PE', 1],
    [2, 'CE', -1],
    [5, 'CE', 1],
  ],
  'Iron butterfly': [
    [0, 'PE', -1],
    [-4, 'PE', 1],
    [0, 'CE', -1],
    [4, 'CE', 1],
  ],
  'Short straddle': [
    [0, 'CE', -1],
    [0, 'PE', -1],
  ],
  'Long straddle': [
    [0, 'CE', 1],
    [0, 'PE', 1],
  ],
  'Short strangle': [
    [-2, 'PE', -1],
    [2, 'CE', -1],
  ],
  'Long strangle': [
    [-2, 'PE', 1],
    [2, 'CE', 1],
  ],
  'Bull call spread': [
    [0, 'CE', 1],
    [3, 'CE', -1],
  ],
  'Bear put spread': [
    [0, 'PE', 1],
    [-3, 'PE', -1],
  ],
}
export function trade(data, at, strike, type, side) {
  const quote = last(data.chain[strike + type], at)
  if (!quote || quote[0] !== at || quote[1] <= 0)
    throw Error('No fresh price at this minute. Choose a different time or strike.')
  return { day: data.day, at, strike, type, side, lots: 1, entry: quote[1] }
}
export function strategy(data, at, key, center) {
  const { strikes } = data
  const atm = strikes.indexOf(center ?? nearest(strikes, last(data.spot, at)[1]))
  return presets[key].map(([offset, type, side]) => trade(data, at, strikes[atm + offset], type, side))
}

// Undiscounted Black model. Infer the forward from near-ATM put-call parity.
function cdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const p =
    0.39894228 *
    Math.exp((-x * x) / 2) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x >= 0 ? 1 - p : p
}
export const intrinsic = (s, k, type) => Math.max(0, (type === 'CE' ? 1 : -1) * (s - k))
export function black(f, k, type, volTime) {
  if (!volTime || f <= 0) return intrinsic(f, k, type)
  const d = Math.log(f / k) / volTime + volTime / 2
  const call = f * cdf(d) - k * cdf(d - volTime)
  return type === 'CE' ? call : call - f + k
}
export function implied(f, k, type, premium, rootT) {
  if (!rootT || premium == null || premium <= intrinsic(f, k, type)) return null
  let lo = 0,
    hi = 6
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2
    if (black(f, k, type, mid * rootT) > premium) hi = mid
    else lo = mid
  }
  return hi < 6 ? hi : null
}
export function snapshot(data, minute) {
  const spot = last(data.spot, minute)[1]
  const { strikes, chain } = data
  const atm = nearest(strikes, spot)
  const c = last(chain[atm + 'CE'], minute),
    p = last(chain[atm + 'PE'], minute)
  const forward = c && p ? atm + c[1] - p[1] : spot
  const rootT = Math.sqrt(
    ((Date.parse(data.expiry) - Date.parse(data.day)) / 86400000 + (930 - minute) / 1440) / 365,
  )
  const quotes = {}
  for (const [id, series] of Object.entries(chain)) {
    const [at, price, oi, volume] = last(series, minute) || []
    const vol = implied(forward, parseInt(id), id.slice(-2), price, rootT)
    quotes[id] = {
      at,
      price,
      oi,
      vol,
      volume,
      ...greeks(forward, parseInt(id), id.slice(-2), vol, rootT),
    }
  }
  return { spot, atm, minute, quotes, forward, rootT }
}

// The last traded price a leg recorded on the latest session before `day`.
function priorClose(leg, day) {
  let best
  for (const [d, price] of Object.entries(leg.closes || {}))
    if (d < day && !(best?.[0] > d)) best = [d, price]
  return best ? best[1] : leg.close
}

// Legs remember the session they were entered and exited on. A leg from an
// earlier session is open from the first minute of the replay day, and one
// from a later session stays pending.
export function positions(data, legs, minute) {
  return legs.map((l, i) => {
    const entered = l.day ?? data.day,
      exited = l.exitDay ?? data.day
    const carried = entered < data.day
    const closed = l.exitAt != null && (exited < data.day || (exited === data.day && l.exitAt <= minute))
    const pending = entered > data.day || (entered === data.day && l.at > minute)
    const bar = last(data.chain[l.strike + l.type], minute)
    const mark = closed ? l.exit : (bar?.[1] ?? (carried ? priorClose(l, data.day) : undefined))
    const quantity = data.lot * l.side * l.lots
    return {
      ...l,
      i,
      carried,
      closed,
      pending,
      quantity,
      mark,
      stale: !closed && bar?.[0] !== minute,
      pnl: pending ? 0 : (mark - l.entry) * quantity,
    }
  })
}

// Prepare every leg to leave the replay day for another session. Each leg is
// stamped with the day it was entered (and exited) and remembers this day's
// last traded price, which values it before its first trade on a later day.
export function carry(data, legs) {
  return legs.map((l) => {
    const leg = { ...l, day: l.day ?? data.day }
    if (l.exitAt != null) leg.exitDay = l.exitDay ?? data.day
    const close =
      leg.day <= data.day && (!leg.exitDay || leg.exitDay >= data.day)
        ? last(data.chain[l.strike + l.type], Infinity)?.[1]
        : undefined
    if (close != null) leg.closes = { ...l.closes, [data.day]: close }
    return leg
  })
}

export function portfolio(rows, snap) {
  const { spot, quotes, rootT, forward } = snap
  const live = rows.filter((l) => !l.pending && !l.closed)
  const total = rows.reduce((n, l) => n + l.pnl, 0)
  const realized = rows.reduce((n, l) => n + (l.closed ? l.pnl : 0), 0)
  const expiry = (s) =>
    live.reduce((v, l) => v + l.quantity * (intrinsic(s, l.strike, l.type) - l.entry), realized)
  const model = (s) =>
    live.reduce((v, l) => {
      const vol = quotes[l.strike + l.type]?.vol
      return v + l.quantity * (black((forward * s) / spot, l.strike, l.type, vol * rootT) - l.entry)
    }, realized)
  const current = (s) => model(s) - model(spot) + total
  // Piecewise linear expiry payoff changes slope only at the strikes.
  const points = [...new Set([0, ...live.map((l) => l.strike)])].sort((a, b) => a - b)
  const values = points.map(expiry)
  const slope = live.reduce((n, l) => n + (l.type === 'CE' ? l.quantity : 0), 0)
  const max = slope > 0 ? Infinity : Math.max(...values)
  const min = slope < 0 ? -Infinity : Math.min(...values)
  const roots = []
  for (let i = 1; i < points.length; i++) {
    const a = values[i - 1],
      b = values[i]
    if (a * b < 0) roots.push(points[i - 1] + ((points[i] - points[i - 1]) * a) / (a - b))
    if (Math.abs(b) < 1e-6) roots.push(points[i])
  }
  if (slope * values.at(-1) < 0) roots.push(points.at(-1) - values.at(-1) / slope)
  return { live, total, realized, max, min, roots, expiry, current }
}

// Undiscounted Black sensitivities with respect to the inferred forward.
export function greeks(f, k, type, vol, t) {
  if (!(f > 0 && vol > 0 && t > 0)) return {}
  const x = vol * t,
    d = Math.log(f / k) / x + x / 2
  const density = Math.exp((-d * d) / 2) / Math.sqrt(2 * Math.PI)
  return {
    delta: cdf(d) - (type === 'PE' ? 1 : 0),
    gamma: density / (f * x),
    theta: (-f * density * vol) / (2 * t * 365),
    vega: (f * density * t) / 100,
  }
}

export function scenario(book, snap, move, points, days) {
  const spot = snap.spot * (1 + move / 100)
  const t = Math.sqrt(Math.max(0, snap.rootT ** 2 - days / 365))
  if (!t) return book.expiry(spot)
  let pnl = book.realized
  for (const leg of book.live) {
    const vol = snap.quotes[leg.strike + leg.type]?.vol
    if (!vol) return null
    const value = black(
      (snap.forward * spot) / snap.spot,
      leg.strike,
      leg.type,
      Math.max(0, vol + points / 100) * t,
    )
    pnl += leg.quantity * (value - leg.entry)
  }
  return !move && !points && !days ? book.total : pnl
}

export function adjust(data, legs, i, minute, lots, replacement) {
  const row = positions(data, legs, minute)[i]
  if (
    !row ||
    row.closed ||
    row.pending ||
    row.stale ||
    !Number.isInteger(lots) ||
    lots < 1 ||
    lots > row.lots
  )
    throw Error('Choose open lots with a fresh quote.')
  const leg = legs[i]
  const pieces = [{ ...leg, lots, exitAt: minute, exitDay: data.day, exit: row.mark }]
  if (lots < leg.lots) pieces.push({ ...leg, lots: leg.lots - lots })
  if (replacement)
    pieces.push({ ...trade(data, minute, replacement.strike, replacement.type, replacement.side), lots })
  return [...legs.slice(0, i), ...pieces, ...legs.slice(i + 1)]
}

export function journal(data, rows, minute) {
  const fills = []
  for (const row of rows) {
    if (row.pending) continue
    const common = { contract: row.strike + ' ' + row.type, lots: row.lots }
    fills.push({
      ...common,
      day: row.day || data.day,
      at: row.at,
      action: 'Entry',
      quantity: row.quantity,
      price: row.entry,
    })
    if (row.closed)
      fills.push({
        ...common,
        day: row.exitDay || data.day,
        at: row.exitAt,
        action: 'Exit',
        quantity: -row.quantity,
        price: row.exit,
        pnl: row.pnl,
      })
  }
  return fills
    .filter((f) => f.day < data.day || (f.day === data.day && f.at <= minute))
    .sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at)
}
