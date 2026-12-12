import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Database } from 'lucide-react'
import { date, indices, num } from './engine.js'

const isoMonth = (d) => d.toISOString().slice(0, 7)
const monthShift = (s, n) => {
  const d = new Date(s + '-01')
  d.setUTCMonth(d.getUTCMonth() + n)
  return isoMonth(d)
}
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
const months =
  'January February March April May June July August September October November December'.split(' ')
export default function HistoryPicker({ data, request, choose }) {
  const [symbol, setSymbol] = useState(data?.symbol || 'NIFTY')
  const [month, setMonth] = useState(data?.day.slice(0, 7) || '2022-01')
  const [mode, setMode] = useState('auto')
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const last = today.slice(0, 7)
  useEffect(() => {
    let live = true
    setInfo(null)
    setError('')
    function refresh() {
      request('coverage?' + new URLSearchParams({ symbol, month })).then(
        (v) => {
          if (live) {
            setInfo(v)
            setError('')
          }
        },
        (e) => {
          if (live) setError(e.message)
        },
      )
    }
    refresh()
    const id = setInterval(refresh, 15000)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [symbol, month])
  const first = new Date(month + '-01')
  const count = new Date(Date.parse(monthShift(month, 1) + '-01') - 86400000).getUTCDate()
  return (
    <div className="archivePicker">
      <div className="pickerRow">
        <select
          aria-label="History index"
          value={symbol}
          onChange={(e) => {
            setSymbol(e.target.value)
            setMode('auto')
          }}
        >
          {Object.entries(indices).map(([s, label]) => (
            <option key={s} value={s}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Option data" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="auto">Best available</option>
          <option value="minute">Upstox · 1 min</option>
          <option value="local">Imported · 1 min</option>
          {symbol !== 'SENSEX' && <option value="daily">NSE · daily close</option>}
        </select>
      </div>
      <div className="monthNav">
        <button
          className="icon"
          title="Previous month"
          disabled={month === '2022-01'}
          onClick={() => setMonth(monthShift(month, -1))}
        >
          <ChevronLeft />
        </button>
        <select
          aria-label="Month"
          value={month.slice(5)}
          onChange={(e) => setMonth(month.slice(0, 5) + e.target.value)}
        >
          {months.map((m, i) => {
            const v = String(i + 1).padStart(2, '0')
            return (
              <option key={m} value={v} disabled={month.slice(0, 5) + v > last}>
                {m}
              </option>
            )
          })}
        </select>
        <select
          aria-label="Year"
          value={month.slice(0, 4)}
          onChange={(e) => {
            const v = e.target.value + month.slice(4)
            setMonth(v > last ? last : v)
          }}
        >
          {Array.from({ length: Number(last.slice(0, 4)) - 2021 }, (_, i) => (
            <option key={i}>{2022 + i}</option>
          ))}
        </select>
        <button
          className="icon"
          title="Next month"
          disabled={month >= last}
          onClick={() => setMonth(monthShift(month, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="calendar">
        {'Mo Tu We Th Fr Sa Su'.split(' ').map((d) => (
          <small key={d}>{d}</small>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = month + '-' + String(i + 1).padStart(2, '0')
          const closed = day >= today || (info?.indexed && !info.days.includes(day))
          const current = day === data?.day && symbol === data?.symbol
          return (
            <button
              key={day}
              style={!i ? { gridColumnStart: ((first.getUTCDay() + 6) % 7) + 1 } : undefined}
              className={[current ? 'current' : '', info?.closes.includes(day) && 'cached']
                .filter(Boolean)
                .join(' ')}
              disabled={closed || !info || (mode === 'local' && !info.imports?.includes(day))}
              onClick={() => choose({ symbol, day, mode })}
              aria-label={date(day)}
              title={
                closed
                  ? 'No completed session'
                  : info?.closes.includes(day)
                    ? 'NSE close cached'
                    : 'Load session'
              }
            >
              {i + 1}
            </button>
          )
        })}
      </div>
      <div className="pickerRow quick">
        <button onClick={() => setMonth('2022-01')}>Jan 2022</button>
        <button onClick={() => setMonth(last)}>Latest month</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!info && !error && <p role="status">Checking local coverage…</p>}
      {info && (
        <div className="coverage">
          <strong>
            <Database size={14} /> Local archive
          </strong>
          <p>
            {num(info.spot.count, 0)} index sessions
            {symbol !== 'SENSEX' && ' · ' + num(info.daily.count, 0) + ' NSE closes (green dots)'}
          </p>
          <p>
            {num(info.contracts, 0)} contracts checked · {info.complete} of {info.chains} expired chains
            checked
          </p>
          <p>
            {info.first ? 'First listed Upstox expiry ' + date(info.first) + '. ' : ''}
            {symbol === 'SENSEX'
              ? 'SENSEX has no NSE fallback.'
              : 'Earlier dates use traded NSE option closes. Missing dates can load on demand.'}
          </p>
        </div>
      )}
    </div>
  )
}
