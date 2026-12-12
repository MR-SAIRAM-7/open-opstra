import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { archive, earliest, indices, isDate, today } from './archive.js'

// A file is one complete chain for one regular session. Commit it in a single write.
export function parseMinuteFile(csv) {
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  if (header !== 'symbol,day,expiry,lot,strike,type,time,close,oi,volume' || !lines.length)
    throw Error('Expected symbol,day,expiry,lot,strike,type,time,close,oi,volume and at least one row.')
  let identity, result
  for (const [i, line] of lines.entries()) {
    const fields = line.split(',')
    const [symbol, day, expiry, lot, strike, type, time, price, oi, volume] = fields
    const id = fields.slice(0, 4).join(',')
    const error = () => Error('Invalid or mixed contract data at line ' + (i + 2))
    if (
      fields.length !== 10 ||
      !Object.hasOwn(indices, symbol) ||
      !isDate(day) ||
      day < earliest ||
      day >= today() ||
      !isDate(expiry) ||
      day > expiry ||
      !Number.isInteger(+lot) ||
      +lot < 1 ||
      +lot > 10000 ||
      !Number.isInteger(+strike) ||
      +strike < 1 ||
      +strike > 1000000 ||
      !['CE', 'PE'].includes(type) ||
      !/^\d\d:[0-5]\d$/.test(time) ||
      time < '09:15' ||
      time >= '15:30' ||
      !Number.isFinite(+price) ||
      +price <= 0 ||
      [oi, volume].some((v) => v !== '' && (!Number.isSafeInteger(+v) || +v < 0)) ||
      (identity && id !== identity)
    )
      throw error()
    identity = id
    result ??= { symbol, day, expiry, lot: +lot, chain: {} }
    const series = (result.chain[+strike + type] ??= [])
    const minute = +time.slice(0, 2) * 60 + Number(time.slice(3)) + 1
    series.push([minute, +price, oi === '' ? null : +oi, volume === '' ? null : +volume])
  }
  for (const bars of Object.values(result.chain)) {
    bars.sort((a, b) => a[0] - b[0])
    if (bars.some((b, i) => b[0] === bars[i - 1]?.[0])) throw Error('Duplicate contract minute.')
  }
  return result
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('Pass one or more CSV paths.')
  for (const file of process.argv.slice(2)) {
    if ((await stat(file)).size > 32 * 1024 ** 2)
      throw Error('Minute files are limited to 32 MiB per session.')
    const row = parseMinuteFile(await readFile(file, 'utf8'))
    const a = archive(),
      { day, expiry, symbol } = row
    const book = a.get('imported', symbol, day) || []
    if (book.includes(expiry)) throw Error('This local chain already exists. Existing data preserved.')
    a.putMany([
      ['local', symbol, day, expiry, row],
      ['imported', symbol, day, '', [...book, expiry].sort()],
    ])
    console.log(symbol, day, expiry, Object.keys(row.chain).length, 'contracts')
  }
}
