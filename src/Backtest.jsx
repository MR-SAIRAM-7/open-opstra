import { useEffect, useState, useMemo, useRef } from 'react'
import { Download, SlidersHorizontal, Plus, X, ChevronDown } from 'lucide-react'
import { indices, date, money, num, presets, tone } from './engine.js'
import { windows, backtest, exportTrades } from './backtest.js'
import './backtest.css'

const monthLabel = (m) => date(m + '-01').slice(3)
function Curve({ trades }) {
  const [mode, setMode] = useState('equity')
  const [hover, setHover] = useState(null)
  const box = useRef()
  const [width, setWidth] = useState(740)
  useEffect(() => {
    const listener = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    listener.observe(box.current)
    return () => listener.disconnect()
  }, [])
  const values = [0, ...trades.map((t) => t[mode])]
  const low = Math.min(...values),
    peak = Math.max(...values)
  const rough = Math.max(peak - low, 1) / 4
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = unit * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => unit * n >= rough)
  const high = Math.ceil(peak / step) * step
  const steps = Math.max(1, Math.ceil(peak / step) - Math.floor(low / step))
  const scale = step * steps
  const color = mode === 'equity' ? 'var(--accent)' : 'var(--red-line)'
  const x = (i) => 62 + (i * (width - 99)) / Math.max(trades.length, 1)
  const y = (n) => 18 + (185 * (high - n)) / scale
  const path = values.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join(' ')
  const marks = Math.max(1, Math.floor((width - 60) / 92))
  const idx =
    hover === null
      ? null
      : Math.max(1, Math.min(trades.length, Math.round(((hover - 62) / (width - 99)) * trades.length)))
  const point = trades[idx - 1]
  return (
    <section className="panel btCurve">
      <div className="chartHead">
        <div className="tabs">
          <button className={mode === 'equity' ? 'on' : ''} onClick={() => setMode('equity')}>
            Cumulative P&L
          </button>
          <button className={mode === 'decline' ? 'on' : ''} onClick={() => setMode('decline')}>
            Drawdown
          </button>
        </div>
      </div>
      <div
        ref={box}
        className="btPlot"
        onPointerMove={(e) => setHover(e.clientX - box.current.getBoundingClientRect().left)}
        onPointerLeave={() => setHover(null)}
      >
        {!trades.length ? (
          <div className="empty">No matching trades</div>
        ) : (
          <svg width="100%" height="244" role="img" aria-label="Realized performance by monthly expiry">
            <defs>
              <linearGradient id="btFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0" stopColor={color} stopOpacity=".23" />
                <stop offset="1" stopColor={color} stopOpacity=".03" />
              </linearGradient>
            </defs>
            {Array.from({ length: steps + 1 }, (_, i) => {
              const n = high - step * i
              return (
                <g key={i}>
                  <path className="grid" d={'M62 ' + y(n) + 'H' + (width - 37)} />
                  <text x="53" y={y(n) + 4} textAnchor="end">
                    {Math.abs(n) >= 1000
                      ? num(n / 1000, n % 1000 ? 1 : 0) + 'k'
                      : num(n, scale < 10 ? 2 : 0)}
                  </text>
                </g>
              )
            })}
            {Array.from({ length: Math.min(marks, trades.length) }, (_, i) => {
              const count = Math.min(marks, trades.length)
              const j =
                count === 1 ? trades.length - 1 : Math.round((i * (trades.length - 1)) / (count - 1))
              return (
                <text key={trades[j].month} x={x(j + 1)} y={228} textAnchor="middle">
                  {monthLabel(trades[j].month)}
                </text>
              )
            })}
            <path fill="url(#btFill)" d={path + ' V' + y(0) + ' H62Z'} />
            <path className="baseline" d={'M62 ' + y(0) + 'H' + (width - 37)} />
            <path stroke={color} strokeWidth={2.3} fill="none" d={path} strokeLinejoin="round" />
            <circle
              cx={x(trades.length)}
              cy={y(values.at(-1))}
              r="4"
              stroke="white"
              strokeWidth="1.5"
              fill={color}
            />
            {point && (
              <g>
                <path d={'M' + x(idx) + ' 18V203'} stroke="#9299ac" strokeDasharray="4 4" />
                <circle cx={x(idx)} cy={y(point[mode])} r="4" fill={color} stroke="white" />
              </g>
            )}
          </svg>
        )}
        {point && (
          <div className="tooltip" style={{ left: Math.max(0, Math.min(width - 160, x(idx) - 77)) }}>
            <b>{date(point.expiry)}</b>
            <div>
              {mode === 'equity' ? 'Total' : 'Drawdown'} <strong>{money(point[mode], 2)}</strong>
            </div>
            <div>
              Trade <strong className={tone(point.pnl)}>{money(point.pnl, 2)}</strong>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function download(result, config) {
  const url = URL.createObjectURL(
    new Blob([exportTrades(result, config)], { type: 'text/csv;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = [config.symbol, config.from, config.to, 'backtest.csv'].join('-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Report({ result, config }) {
  const { trades, yearly, skipped, equity, drawdown, wins } = result
  const count = trades.length
  return (
    <>
      <section className="panel btSummary">
        {[
          ['Net P&L', count ? money(equity, 2, true) : '—', tone(equity)],
          ['Win rate', count ? num((wins / count) * 100, 1) + '%' : '—'],
          ['Max drawdown', count ? money(drawdown, 2) : '—', tone(drawdown)],
          ['Avg. per trade', count ? money(equity / count, 2) : '—'],
          ['Trades', count + ' / ' + (count + skipped.length)],
        ].map(([label, value, color]) => (
          <div key={label}>
            <span>{label}</span>
            <b className={color}>{value}</b>
          </div>
        ))}
      </section>
      {skipped.length > 0 && (
        <details className="btMissing">
          <summary>
            {skipped.length} {skipped.length === 1 ? 'month' : 'months'} excluded due to unavailable
            prices
          </summary>
          {skipped.map((s) => (
            <p key={s.month}>
              {monthLabel(s.month)} · {s.reason}
            </p>
          ))}
        </details>
      )}
      <div className="btPanels">
        <Curve trades={trades} />
        <section className="panel btAnnual">
          <h2>Yearly breakdown</h2>
          <div>
            <table>
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Trades</th>
                  <th>Win rate</th>
                  <th>Net P&L</th>
                </tr>
              </thead>
              <tbody>
                {yearly.toReversed().map((y) => (
                  <tr key={y.year}>
                    <td>{y.year}</td>
                    <td>{y.trades}</td>
                    <td>{num((y.wins / y.trades) * 100, 1)}%</td>
                    <td className={tone(y.pnl)}>{money(y.pnl, 2, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <section className="panel btLog">
        <div className="cardTitle">
          <h2>Trade log</h2>
          <span className="count">{count}</span>
          <div className="spacer" />
          <button className="btn" onClick={() => download(result, config)}>
            <Download />
            Export CSV
          </button>
        </div>
        <div>
          <table>
            <thead>
              <tr>
                <th>Entry</th>
                <th>Expiry</th>
                <th>Contracts</th>
                <th>Units / leg</th>
                <th>Entry credit (pts)</th>
                <th>Expiry close</th>
                <th>Costs</th>
                <th>Net P&L</th>
              </tr>
            </thead>
            <tbody>
              {trades.toReversed().map((t) => (
                <tr key={t.month}>
                  <td>{date(t.day)}</td>
                  <td>{date(t.expiry)}</td>
                  <td>
                    <details>
                      <summary>
                        ATM {num(t.atm, 0)} <ChevronDown size={14} />
                      </summary>
                      <small>Prior close {num(t.reference)}</small>
                      {t.contracts.map((l, i) => (
                        <small key={i}>
                          {l.side === 1 ? 'Buy' : 'Sell'} {l.id} · {num(l.price)} → {num(l.exit)}
                        </small>
                      ))}
                    </details>
                  </td>
                  <td>{t.qty}</td>
                  <td>{num(t.credit)}</td>
                  <td>{num(t.settlement)}</td>
                  <td>{money(t.fees, 2)}</td>
                  <td className={tone(t.pnl)}>{money(t.pnl, 2, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function Workspace({ history }) {
  const first = history.series.NIFTY[0].month,
    last = history.series.NIFTY.at(-1).month
  const [config, setConfig] = useState({
    symbol: 'NIFTY',
    entry: 'week',
    from: first,
    to: last,
    lots: 1,
    cost: 0,
    strategy: 'Iron condor',
    legs: presets['Iron condor'],
  })
  const [custom, setCustom] = useState(false)
  const patch = (fields) => setConfig({ ...config, ...fields })
  const setLegs = (legs) => patch({ strategy: 'Custom', legs })
  const update = (i, field, n) =>
    setLegs(config.legs.map((leg, j) => (j === i ? leg.map((v, k) => (k === field ? n : v)) : leg)))
  const valid =
    config.from >= first &&
    config.from <= config.to &&
    config.to <= last &&
    Number.isInteger(config.lots) &&
    config.lots > 0 &&
    config.lots <= 999 &&
    Number.isFinite(config.cost) &&
    config.cost >= 0 &&
    config.cost <= 100000
  const result = useMemo(
    () => (valid ? backtest(history.series[config.symbol], config) : null),
    [history, config, valid],
  )
  const step = config.symbol === 'NIFTY' ? 50 : 100
  return (
    <>
      <div className="title">
        <h1>Options backtest</h1>
        <span className="tag">Monthly expiry</span>
        <div className="spacer" />
        <span className="btPeriod">
          {monthLabel(first)} – {monthLabel(last)}
        </span>
      </div>
      <section className="panel btSettings">
        <div className="btInputs">
          <label>
            Index
            <select value={config.symbol} onChange={(e) => patch({ symbol: e.target.value })}>
              {Object.keys(history.series).map((s) => (
                <option key={s} value={s}>
                  {indices[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Strategy
            <select
              value={config.strategy}
              onChange={(e) => {
                const strategy = e.target.value
                patch({ strategy, legs: presets[strategy] || config.legs })
                if (strategy === 'Custom') setCustom(true)
              }}
            >
              {[...Object.keys(presets), 'Custom'].map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
          <label>
            Entry at close
            <select value={config.entry} onChange={(e) => patch({ entry: e.target.value })}>
              {Object.entries(windows).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {['from', 'to'].map((k) => (
            <label key={k}>
              {k === 'from' ? 'From' : 'Through'}
              <input
                type="month"
                value={config[k]}
                min={first}
                max={last}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Lots
            <input
              type="number"
              min="1"
              max="999"
              value={config.lots}
              onChange={(e) => patch({ lots: e.target.value === '' ? '' : +e.target.value })}
            />
          </label>
          <label>
            Round trip ₹
            <input
              type="number"
              min="0"
              max="100000"
              aria-label="Round-trip cost per leg per lot in rupees"
              step="any"
              value={config.cost}
              onChange={(e) => patch({ cost: e.target.value === '' ? '' : +e.target.value })}
            />
          </label>
        </div>
        <div className="btRule">
          <button onClick={() => setCustom(!custom)} aria-expanded={custom}>
            <SlidersHorizontal size={15} />
            {custom ? 'Hide' : 'Edit'} legs
          </button>
          <div className="btLegList">
            {config.legs.map(([offset, type, side], i) => (
              <span key={i}>
                <b>{side === 1 ? 'Buy' : 'Sell'}</b> {type} ATM{offset > 0 ? '+' : ''}
                {offset ? offset * step : ''}
              </span>
            ))}
          </div>
          <small>Cost per leg per lot</small>
        </div>
        {custom && (
          <div className="btCustom">
            {config.legs.map(([offset, type, side], i) => (
              <div key={i}>
                <select
                  aria-label={'Side ' + (i + 1)}
                  value={side}
                  onChange={(e) => update(i, 2, +e.target.value)}
                >
                  <option value="1">Buy</option>
                  <option value="-1">Sell</option>
                </select>
                <select
                  aria-label={'Option type ' + (i + 1)}
                  value={type}
                  onChange={(e) => update(i, 1, e.target.value)}
                >
                  <option>CE</option>
                  <option>PE</option>
                </select>
                <select
                  aria-label={'Strike ' + (i + 1)}
                  value={offset}
                  onChange={(e) => update(i, 0, +e.target.value)}
                >
                  {Array.from({ length: 41 }, (_, j) => j - 20).map((n) => (
                    <option key={n} value={n}>
                      ATM{n > 0 ? '+' : ''}
                      {n ? n * step : ''}
                    </option>
                  ))}
                </select>
                <button
                  title="Remove leg"
                  className="icon"
                  disabled={config.legs.length === 1}
                  onClick={() => setLegs(config.legs.filter((_, j) => j !== i))}
                >
                  <X />
                </button>
              </div>
            ))}
            <button
              className="btn"
              disabled={config.legs.length >= 8}
              onClick={() => setLegs([...config.legs, [0, 'CE', 1]])}
            >
              <Plus />
              Add leg
            </button>
          </div>
        )}
      </section>
      {valid ? (
        <Report result={result} config={config} />
      ) : (
        <div className="warning">
          Choose a valid month range, 1–999 whole lots and a cost from ₹0 to ₹1,00,000.
        </div>
      )}
      <div className="btNotes">
        One trade per monthly expiry. Strikes use the previous session’s Upstox index close, rounded to{' '}
        {step} points. Entry uses traded NSE option closes. Exit uses intrinsic value at the expiry-day
        Upstox index close. Costs are a flat round-trip amount per leg per lot and default to zero.
        Drawdown uses realized monthly results. No intraday stops, margin or automatic fees.
      </div>
    </>
  )
}
export default function Backtest() {
  const [history, setHistory] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    fetch('/monthly.json')
      .then((r) => r.json())
      .then(setHistory)
      .catch(() => setError(true))
  }, [])
  return (
    <div className="bt">
      {history ? (
        <Workspace history={history} />
      ) : error ? (
        <div className="warning">
          Backtest data is unavailable. Run npm run history from the simulator folder and reload.
        </div>
      ) : (
        <div className="empty">Loading monthly contracts…</div>
      )}
    </div>
  )
}
