import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'

export const earliest = '2022-01-01'
export const shiftDate = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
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
export const indices = {
  NIFTY: 'NSE_INDEX|Nifty 50',
  BANKNIFTY: 'NSE_INDEX|Nifty Bank',
  SENSEX: 'BSE_INDEX|SENSEX',
  FINNIFTY: 'NSE_INDEX|Nifty Fin Service',
}

export function openArchive(file) {
  const db = new DatabaseSync(file)
  db.exec(
    'PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS records(kind TEXT, symbol TEXT, day TEXT, code TEXT, payload BLOB NOT NULL, PRIMARY KEY(kind,symbol,day,code)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS requests(source TEXT, t INTEGER); CREATE INDEX IF NOT EXISTS recent ON requests(source,t)',
  )
  const write = db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?)')
  const read = db.prepare('SELECT payload FROM records WHERE kind=? AND symbol=? AND day=? AND code=?')
  const exists = db.prepare('SELECT 1 FROM records WHERE kind=? AND symbol=? AND day=? AND code=?')
  const dates = db.prepare(
    'SELECT day FROM records WHERE kind=? AND symbol=? AND day BETWEEN ? AND ? AND code=? ORDER BY day',
  )
  const range = db.prepare(
    'SELECT min(day) AS first,max(day) AS last,count(*) AS count FROM records WHERE kind=? AND symbol=?',
  )
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      db.exec('COMMIT')
      return v
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function putMany(rows) {
    // Never hold the writer lock during compression or network I/O.
    const encoded = rows.map(([kind, symbol, day, code, data]) => [
      kind,
      symbol,
      day,
      code,
      gzipSync(JSON.stringify(data), { level: 2 }),
    ])
    transaction(() => {
      for (const row of encoded) write.run(...row)
    })
  }
  return {
    putMany,
    put: (kind, symbol, day, data, code = '') => putMany([[kind, symbol, day, code, data]]),
    get(kind, symbol, day, code = '') {
      const row = read.get(kind, symbol, day, code)
      return row && JSON.parse(gunzipSync(row.payload))
    },
    has: (kind, symbol, day, code = '') => !!exists.get(kind, symbol, day, code),
    days: (kind, symbol, from = earliest, to = today(), code = '') =>
      dates.all(kind, symbol, from, to, code).map((r) => r.day),
    stats: (kind, symbol) => range.get(kind, symbol),
    reserve(source, background, now = Date.now()) {
      return transaction(() => {
        db.prepare('DELETE FROM requests WHERE source=? AND t<=?').run(source, now - 1800000)
        const recent = db
          .prepare('SELECT t FROM requests WHERE source=? ORDER BY t DESC LIMIT ?')
          .all(source, source === 'nse' ? 1 : 2000)
        const limits =
          source === 'nse'
            ? [[1, 650]]
            : [
                [1, 140],
                [background ? 1750 : 1950, 1800000],
                [background ? 380 : 470, 60000],
              ]
        const delay = Math.max(
          0,
          ...limits.map(([n, ms]) => (recent[n - 1] ? recent[n - 1].t + ms - now : 0)),
        )
        if (!delay) db.prepare('INSERT INTO requests VALUES (?,?)').run(source, now)
        return delay
      })
    },
    close: () => db.close(),
  }
}
let store
export function archive() {
  if (!store) {
    mkdirSync('.data', { recursive: true })
    store = openArchive('.data/replay.sqlite')
  }
  return store
}
export async function throttle(source, background = false) {
  let delay
  while ((delay = archive().reserve(source, background))) {
    if (delay > 10000 && !background)
      throw new MarketError(
        'History request limit reached. Retry in ' +
          Math.ceil(delay / 60000) +
          ' min or choose cached data.',
      )
    await wait(Math.min(delay, 30000) + Math.floor(Math.random() * 25))
  }
}
export function partition(candles, from, to) {
  const days = new Map()
  for (const c of candles) {
    const day = c[0]?.slice(0, 10),
      clock = c[0]?.slice(11, 16)
    if (!isDate(day) || !Number.isFinite(c[4]) || c[4] < 0 || !/^\d\d:\d\d$/.test(clock))
      throw new MarketError('Malformed candle from Upstox.')
    if (day < from || day > to || clock < '09:15' || clock >= '15:30') continue
    const minute = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) + 1
    if (!days.has(day)) days.set(day, new Map())
    days.get(day).set(minute, [minute, c[4], c[6], c[5], c[1], c[2], c[3]])
  }
  return [...days].map(([day, map]) => [day, [...map.values()].sort((a, b) => a[0] - b[0])])
}
