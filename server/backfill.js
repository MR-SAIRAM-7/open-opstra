import 'dotenv/config'
import { statfs } from 'node:fs/promises'
import { archive, earliest, indices, isDate, today, shiftDate } from './archive.js'
import { spotMonth, dailyReport } from './provider.js'

const [mode = 'all', from = earliest, to = shiftDate(today(), -1), only] = process.argv.slice(2)
if (
  !['all', 'base', 'options'].includes(mode) ||
  !isDate(from) ||
  !isDate(to) ||
  from < earliest ||
  from > to ||
  to >= today() ||
  (only && !Object.hasOwn(indices, only))
)
  throw Error('Usage: npm run archive -- [base|options|all] [YYYY-MM-DD] [YYYY-MM-DD] [SYMBOL]')
const store = archive()
const symbols = only ? [only] : Object.keys(indices)
let failed = 0
async function checkDisk() {
  const { bavail, bsize } = await statfs('.data')
  if (bavail * bsize < 5 * 1024 ** 3) throw Error('Less than 5 GiB free. Stopping archive import.')
}
async function batch(items, work, stage, concurrency = 3) {
  let i = 0,
    done = 0,
    stopped = false
  async function worker() {
    while (!stopped && i < items.length) {
      const item = items[i++]
      try {
        if (i % 20 === 1) await checkDisk()
        await work(item)
      } catch (e) {
        if (/token|Plus|GiB|SQLITE|limit reached/i.test(e.message)) {
          stopped = true
          throw e
        }
        failed++
        console.warn(stage, item, e.message)
      }
      if (++done % 25 === 0 || done === items.length)
        console.log(stage, done, '/', items.length, 'errors', failed)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
}
const months = []
for (let d = from.slice(0, 7) + '-01'; d <= to; d = shiftDate(d, 32).slice(0, 7) + '-01') months.push(d)
async function base() {
  const tasks = months.flatMap((month) => symbols.map((s) => [s, month]))
  const reports = async () => {
    if (only === 'SENSEX') return
    const days = store
      .days('spot', only || 'NIFTY', from, to)
      .filter((d) => !store.has('report', 'NSE', d))
    await batch(days, (d) => dailyReport(d, true), 'NSE')
  }
  await batch(tasks.slice(0, symbols.length), ([s, d]) => spotMonth(s, d, true), 'Opening month')
  await Promise.all([
    reports(),
    batch(tasks.slice(symbols.length), ([s, d]) => spotMonth(s, d, true), 'Index months'),
  ])
  await reports()
}
if (mode !== 'options') await base()
if (mode !== 'base') {
  const { optionArchive } = await import('./optionArchive.js')
  await optionArchive({ symbols, from, to, batch })
}
for (const s of symbols)
  console.log(s, store.stats('spot', s), store.stats('daily', s), store.stats('contract', s))
if (failed) process.exitCode = 1
