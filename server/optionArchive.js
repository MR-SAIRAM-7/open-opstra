import { archive, indices, earliest, MarketError, today, isDate } from './archive.js'
import { api, series, shared } from './provider.js'

export async function catalogue(symbol, background = false) {
  const a = archive(),
    stamp = today(),
    instrument_key = indices[symbol]
  const results = await Promise.allSettled(
    ['past', 'active'].map((kind) =>
      shared(kind + symbol + stamp, async () => {
        if (a.has(kind, symbol, stamp)) return a.get(kind, symbol, stamp)
        const raw = await api(
          kind === 'past' ? 'v2/expired-instruments/expiries' : 'v2/option/contract',
          { instrument_key },
          background,
        )
        const list = [...new Set(raw.map((r) => (kind === 'past' ? r : r.expiry)).filter(isDate))].sort()
        if (!list.length) throw new MarketError('No ' + kind + ' expiries returned for ' + symbol)
        a.put(kind, symbol, stamp, list)
        if (kind === 'active')
          for (const d of list)
            a.put(
              'current',
              symbol,
              d,
              raw.filter((c) => c.expiry === d),
              stamp,
            )
        return list
      }),
    ),
  )
  // Retain old discovery snapshots as the provider's rolling window moves.
  const list = new Set(a.days('instruments', symbol))
  const recent = a.days('active', symbol).at(-1)
  if (recent) for (const d of a.get('active', symbol, recent)) if (d >= stamp) list.add(d)
  for (const d of a.days('past', symbol)) for (const date of a.get('past', symbol, d)) list.add(date)
  for (const result of results) for (const d of result.value || []) list.add(d)
  if (!list.size || (background && results[0].reason))
    throw results[0].reason || new MarketError('No expiries available.')
  return { list: [...list].sort(), warning: results.find((r) => r.reason)?.reason.message }
}
export function contracts(symbol, expiry, background = false) {
  const a = archive(),
    expired = expiry < today()
  const kind = expired ? 'instruments' : 'current',
    version = expired ? '' : today()
  return shared(kind + symbol + expiry, async () => {
    const rows =
      a.get(kind, symbol, expiry, version) ??
      (await api(
        (expired ? 'v2/expired-instruments/' : 'v2/') + 'option/contract',
        { instrument_key: indices[symbol], expiry_date: expiry },
        background,
      ))
    const valid = rows.filter(
      (c) =>
        c.expiry === expiry &&
        ['CE', 'PE'].includes(c.instrument_type) &&
        c.strike_price > 0 &&
        c.lot_size > 0 &&
        c.instrument_key,
    )
    if (!valid.length)
      throw new MarketError(
        'No Upstox contracts for this expiry. Try a different expiry or daily closes.',
      )
    if (!a.has(kind, symbol, expiry, version)) a.put(kind, symbol, expiry, valid, version)
    return valid
  })
}
export const contractId = (c) => c.strike_price + c.instrument_type
export function optionBars(symbol, c, day, background = false) {
  const a = archive(),
    expiry = c.expiry,
    expired = expiry < today()
  const id = contractId(c),
    key = expiry + ':' + id
  const from = expired ? earliest : day.slice(0, 7) + '-01'
  const end = expired ? expiry : day
  return shared('candles' + symbol + key + end, async () => {
    if (a.has('contract', symbol, expiry, id) || (!background && a.has('option', symbol, day, key)))
      return
    const days = await series(c.instrument_key, from, end, expired, background)
    const rows = days.map(([d, bars]) => ['option', symbol, d, key, bars])
    if (expired) rows.push(['contract', symbol, expiry, id, days.length])
    a.putMany(rows)
  }).then(() => (background ? undefined : a.get('option', symbol, day, key) || []))
}
export async function optionArchive({ symbols, from, to, batch }) {
  const a = archive(),
    work = []
  for (const symbol of symbols) {
    const { list } = await catalogue(symbol, true)
    for (const expiry of list)
      if (expiry >= from && expiry <= to && !a.has('complete', symbol, expiry))
        work.push([symbol, expiry])
  }
  work.sort((a, b) => a[1].localeCompare(b[1]))
  console.log('Outstanding expired chains', work.length)
  // Discover the full inventory before downloading large candle responses.
  await batch(work, ([s, e]) => contracts(s, e, true), 'Option catalogues')
  for (const [symbol, expiry] of work) {
    const rows = a.get('instruments', symbol, expiry)
    if (!rows) continue
    const missing = rows.filter((c) => !a.has('contract', symbol, expiry, contractId(c)))
    await batch(missing, (c) => optionBars(symbol, c, expiry, true), symbol + ' ' + expiry, 3)
    if (rows.every((c) => a.has('contract', symbol, expiry, contractId(c))))
      a.put('complete', symbol, expiry, rows.length)
  }
}
