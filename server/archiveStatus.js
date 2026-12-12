import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { indices } from './archive.js'

const db = new DatabaseSync('.data/replay.sqlite', { readOnly: true })
db.exec('PRAGMA busy_timeout=5000; BEGIN')
const count = db.prepare('SELECT count(*) AS n FROM records WHERE kind=? AND symbol=?')
const payloads = db.prepare('SELECT payload FROM records WHERE kind=? AND symbol=?')
const decode = (row) => JSON.parse(gunzipSync(row.payload))
const results = []
for (const symbol of Object.keys(indices)) {
  const n = (kind) => count.get(kind, symbol).n
  let available = 0,
    total = 0
  for (const row of payloads.iterate('instruments', symbol)) total += decode(row).length
  for (const row of payloads.iterate('contract', symbol)) if (decode(row) > 0) available++
  const checked = n('contract')
  results.push({
    symbol,
    indexDays: n('spot'),
    nseCloses: n('daily'),
    importedDays: n('imported'),
    chains: n('instruments'),
    checkedChains: n('complete'),
    total,
    checked,
    withMinutes: available,
    empty: checked - available,
  })
}
db.exec('COMMIT')
db.close()
console.table(results)
const left = results.reduce((v, r) => v + r.total - r.checked, 0)
console.log(left, 'unchecked expired contracts. Counts exclude active expiries and legacy snapshots.')
