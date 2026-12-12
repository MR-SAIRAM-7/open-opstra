import { useState } from 'react'
import { Download } from 'lucide-react'
import { date, time, tone, money, num, scenario, journal, adjust } from './engine.js'

const fields = ['delta', 'gamma', 'theta', 'vega']
export function Greeks({ book, snap }) {
  const data = book.live.map((leg) => {
    const id = leg.strike + leg.type,
      q = snap.quotes[id]
    return {
      id,
      qty: leg.quantity,
      vol: q?.vol,
      values: fields.map((k) => (q?.[k] == null ? null : q[k] * leg.quantity)),
    }
  })
  const total = fields.map((_, i) =>
    data.some((r) => r.values[i] == null) ? null : data.reduce((v, r) => v + r.values[i], 0),
  )
  const cells = (values) =>
    values.map((v, i) => (
      <td className={tone(v)} key={i}>
        {num(v, i === 1 ? 4 : 2)}
      </td>
    ))
  return (
    <div className="analytics">
      <table>
        <thead>
          <tr>
            {['Contract', 'Qty', 'IV %', 'Delta', 'Gamma', 'Theta', 'Vega'].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r, i) => (
            <tr key={i}>
              <td>{r.id}</td>
              <td>{r.qty}</td>
              <td>{r.vol ? num(r.vol * 100) : '—'}</td>
              {cells(r.values)}
            </tr>
          ))}
          <tr>
            <td>Net</td>
            <td />
            <td />
            {cells(total)}
          </tr>
        </tbody>
      </table>
      <p>
        Signed exposure at the inferred forward. Theta per calendar day, vega per IV point. A dash means
        IV is unavailable.
      </p>
    </div>
  )
}

export function Scenario({ book, snap }) {
  const [move, setMove] = useState(0),
    [iv, setIv] = useState(0),
    [days, setDays] = useState(0)
  const max = Math.ceil(snap.rootT ** 2 * 365 - 1e-8)
  const horizon = Math.min(days, max)
  const value = scenario(book, snap, move, iv, horizon)
  const sliders = [
    ['Spot', move, setMove, -10, 10, 0.25, '%'],
    ['IV', iv, setIv, -20, 20, 0.5, ' pt'],
    ['Days', horizon, setDays, 0, max, 1, ''],
  ]
  return (
    <div className="analytics">
      <div className="scenario">
        {sliders.map(([name, value, set, min, max, step, unit]) => (
          <label key={name}>
            {name} {value > 0 && name !== 'Days' ? '+' : ''}
            {value}
            {unit}
            <input
              aria-label={name + ' shift'}
              type="range"
              min={min}
              max={max}
              step={step}
              value={value}
              disabled={max === 0}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
        ))}
        <button
          onClick={() => {
            setIv(0)
            setMove(0)
            setDays(0)
          }}
        >
          Reset
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Spot</th>
            <th>Estimate</th>
            <th>vs current</th>
            <th>At expiry</th>
          </tr>
        </thead>
        <tbody>
          {[-2, -1, 0, 1, 2].map((offset) => {
            const level = snap.spot * (1 + (move + offset) / 100)
            const estimate = scenario(book, snap, move + offset, iv, horizon)
            return (
              <tr className={offset === 0 ? 'focusRow' : ''} key={offset}>
                <td>{num(level)}</td>
                <td className={tone(estimate)}>{money(estimate)}</td>
                <td>{estimate == null ? '—' : money(estimate - book.total, 0, true)}</td>
                <td>{money(book.expiry(level))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>
        {value == null
          ? 'A leg has no implied volatility. Only expiry payoff is available.'
          : 'Highlighted row uses your inputs. Other rows shift spot by ±1 and ±2 percentage points. Estimates use the current forward ratio.'}
      </p>
    </div>
  )
}

export function TradeLog({ data, rows, minute, book }) {
  const fills = journal(data, rows, minute)
  if (!fills.length) return null
  const cash = fills.reduce((s, f) => s - f.price * f.quantity, 0)
  function download() {
    const csv = [
      [
        'Index',
        'Expiry',
        'Date',
        'Time IST',
        'Action',
        'Contract',
        'Quantity',
        'Price',
        'Cash flow',
        'Realized P&L',
      ],
      ...fills.map((f) => [
        data.symbol,
        data.expiry,
        f.day,
        time(f.at),
        f.action,
        f.contract,
        f.quantity,
        f.price,
        (-f.quantity * f.price).toFixed(2),
        f.pnl?.toFixed(2),
      ]),
    ]
      .map((r) => r.join(','))
      .join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = data.symbol + '-' + data.day + '-trades.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  return (
    <section className="panel journal">
      <div className="journalHead">
        <h2>Trade log</h2>
        <span>{fills.length} fills</span>
        <div className="spacer" />
        <button onClick={download}>
          <Download size={15} /> Export CSV
        </button>
      </div>
      <div className="riskLine">
        <span>
          Net cash flow <strong>{money(cash, 2, true)}</strong>
        </span>
        <span>
          Realized <strong>{money(book.realized, 2, true)}</strong>
        </span>
        <span>
          Open P&amp;L <strong>{money(book.total - book.realized, 2, true)}</strong>
        </span>
      </div>
      <div className="journalScroll">
        <table>
          <thead>
            <tr>
              {[
                'Date & time · IST',
                'Contract',
                'Action',
                'Lots',
                'Quantity',
                'Price',
                'Cash flow',
                'Realized P&L',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fills.map((f, i) => (
              <tr key={i}>
                <td>
                  {date(f.day)} · {time(f.at)}
                </td>
                <td>{f.contract}</td>
                <td>
                  {f.action} · <b className={tone(f.quantity)}>{f.quantity > 0 ? 'Buy' : 'Sell'}</b>
                </td>
                <td>{f.lots}</td>
                <td>{f.quantity}</td>
                <td>{num(f.price)}</td>
                <td>{money(-f.quantity * f.price, 2, true)}</td>
                <td className={tone(f.pnl)}>{money(f.pnl, 2, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function RollForm({ legs, index, data, minute, apply }) {
  const leg = legs[index]
  const [strike, setStrike] = useState('')
  const [lots, setLots] = useState(1)
  const [error, setError] = useState('')
  function submit(e) {
    e.preventDefault()
    try {
      const next = adjust(
        data,
        legs,
        index,
        minute,
        lots,
        strike ? { ...leg, strike: Number(strike) } : null,
      )
      if (next.length > 200) throw Error('Reduce the number of legs before splitting a trade.')
      apply(next)
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <>
      <p>
        {leg.side > 0 ? 'Long' : 'Short'} {leg.strike} {leg.type} · {leg.lots} lots · {date(data.day)},{' '}
        {time(minute)} IST
      </p>
      <form className="rollForm" onSubmit={submit}>
        <label>
          Lots to close
          <input
            aria-label="Lots to close"
            required
            type="number"
            min={1}
            max={leg.lots}
            value={lots || ''}
            onChange={(e) => setLots(+e.target.value)}
          />
        </label>
        <label>
          Replacement
          <select
            aria-label="Replacement strike"
            value={strike}
            onChange={(e) => setStrike(e.target.value)}
          >
            <option value="">Exit only</option>
            {data.strikes
              .filter((k) => k !== leg.strike)
              .map((k) => (
                <option key={k} value={k}>
                  {k} {leg.type}
                </option>
              ))}
          </select>
        </label>
        <button className="btn primary">{strike ? 'Roll position' : 'Exit lots'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
