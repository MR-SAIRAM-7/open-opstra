import { useLayoutEffect, useState, useRef } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { Greeks, Scenario } from './Analysis.jsx'
import { money, num, time, tone, positions, date } from './engine.js'

function nice(value) {
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => unit * v >= value) * unit
}
const positive = 'var(--green-line)',
  negative = 'var(--red-line)',
  accent = 'var(--accent)',
  model = 'var(--secondary)'
export default function Chart({ data, legs, snap, book, expanded, setExpanded }) {
  const { spot, minute } = snap
  const { expiry, current, live, total, roots, max, min } = book
  const [tab, setTab] = useState('Payoff')
  const index = tab === 'Index',
    history = tab === 'P&L' || index,
    analysis = tab === 'Greeks' || tab === 'What if'
  const daily = history && !index && data.mode === 'daily'
  const sessions = daily
    ? [...new Set([...legs.flatMap((l) => Object.keys(l.closes || {})), data.day])]
        .filter((d) => d <= data.day)
        .sort()
    : []
  const series = index ? data.indexSeries || data.spot : data.spot
  const clock = (v) => (daily ? (sessions[v] ? date(sessions[v]).slice(0, 6) : '') : time(v))
  const [hover, setHover] = useState(null)
  const [showModel, setModel] = useState(true)
  const ref = useRef()
  const [[w, h], resize] = useState([640, 230])
  useLayoutEffect(() => {
    const obs = new ResizeObserver(([e]) => resize([e.contentRect.width, e.contentRect.height]))
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [])
  const left = 60,
    right = w - 24,
    top = 28,
    bottom = h - 28
  const center = snap.atm
  const half = Math.max(
    (data.strikes[1] - data.strikes[0] || 50) * 8,
    ...live.map((l) => Math.abs(l.strike - center) * 1.45),
  )
  const step = nice(half / 3)
  const start = daily ? 0 : history ? series[0][0] : Math.max(0, center - 3 * step)
  const end = daily
    ? Math.max(1, sessions.length - 1)
    : history
      ? Math.max(minute, start + 1)
      : center + 3 * step
  const x = (v) => left + ((v - start) / (end - start)) * (right - left)
  const count = Math.min(w < 360 ? 3 : w < 510 ? 4 : 6, end - start)
  const ticks = Array.from({ length: count + 1 }, (_, i) =>
    Math.round(start + ((end - start) * i) / count),
  )
  const xs = daily
    ? sessions.map((_, i) => i)
    : history
      ? series.filter((b) => b[0] <= minute).map((b) => b[0])
      : [
          ...new Set([
            ...Array.from({ length: 161 }, (_, i) => start + ((end - start) * i) / 160),
            ...live.map((l) => l.strike),
            ...roots.filter((v) => v >= start && v <= end),
            spot,
          ]),
        ].sort((a, b) => a - b)
  const points = index
    ? series.filter((r) => r[0] <= minute).map((r) => r.slice(0, 2))
    : xs.map((v) => {
        if (!history) return [v, expiry(v), current(v)]
        const day = daily ? sessions[v] : data.day
        const d =
          day === data.day
            ? data
            : {
                ...data,
                day,
                chain: Object.fromEntries(
                  legs
                    .filter((l) => l.closes?.[day] != null)
                    .map((l) => [l.strike + l.type, [[930, l.closes[day]]]]),
                ),
              }
        return [v, positions(d, legs, daily ? 930 : v).reduce((n, l) => n + l.pnl, 0)]
      })
  const vals = points.flatMap((p) => p.slice(1, history || !showModel ? 2 : 3))
  const hi = index ? Math.max(...vals) + 1 : Math.max(0, ...vals),
    lo = index ? Math.min(...vals) - 1 : Math.min(0, ...vals)
  const dy = nice(Math.max(hi - lo, 10) / 4.5)
  const ymax = (Math.ceil(hi / dy) || 1) * dy,
    ymin = (Math.floor(lo / dy) || -1) * dy
  const y = (v) => bottom - ((bottom - top) * (v - ymin)) / (ymax - ymin)
  const zero = index ? y(series[0][1]) : y(0)
  const yt = Array.from({ length: Math.round((ymax - ymin) / dy) + 1 }, (_, i) => ymin + i * dy)
  const line = (col) =>
    points.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(2) + ' ' + y(p[col]).toFixed(2)).join(' ')
  const anchor = history ? minute : spot
  const val =
    hover == null
      ? null
      : points.reduce((a, b) => (Math.abs(x(b[0]) - hover) < Math.abs(x(a[0]) - hover) ? b : a))
  const active = index || positions(data, legs, minute).some((l) => !l.pending)
  return (
    <section className={'panel chart ' + (expanded ? 'expanded' : '')}>
      <div className="chartHead">
        <div className="tabs">
          {['Payoff', 'P&L', 'Index', 'Greeks', 'What if'].map((k) => (
            <button
              key={k}
              className={tab === k ? 'on' : ''}
              onClick={() => {
                setTab(k)
                setHover(null)
              }}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="legend">
          {analysis ? null : history ? (
            <span>
              <i />
              {index ? 'Spot' : daily ? 'Closes' : 'P&L'}
            </span>
          ) : (
            <>
              <span>
                <i />
                At expiry
              </span>
              <button
                title="Toggle model estimate"
                aria-pressed={showModel}
                className={!showModel ? 'off' : ''}
                onClick={() => setModel(!showModel)}
              >
                <i />
                T+0
              </button>
            </>
          )}
        </div>
        <button
          className="icon"
          title={expanded ? 'Collapse chart' : 'Expand chart'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div
        className="plot"
        ref={ref}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => setHover(e.clientX - ref.current.getBoundingClientRect().left)}
      >
        {analysis ? (
          live.length ? (
            tab === 'Greeks' ? (
              <Greeks {...{ snap, book }} />
            ) : (
              <Scenario {...{ snap, book }} />
            )
          ) : (
            <div className="empty">
              Add an open position to see {tab === 'Greeks' ? 'Greeks' : 'scenarios'}
            </div>
          )
        ) : !active ? (
          <div className="empty">Add a position to see its payoff</div>
        ) : (
          <svg
            width={w}
            height={h}
            role="img"
            aria-label={
              index
                ? 'Index prices through current time'
                : history
                  ? 'P&L over time'
                  : 'Expiry and theoretical payoff by index price'
            }
          >
            <defs>
              {['gain', 'loss'].map((id, i) => (
                <clipPath key={id} id={id + 'Clip'}>
                  <rect x="0" width={w} y={i ? zero : 0} height={i ? h - zero : zero} />
                </clipPath>
              ))}
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <path d={`M${x(t)} ${top}V${bottom}`} className="grid" />
                <text x={x(t)} y={bottom + 20} textAnchor="middle">
                  {history ? clock(t) : num(t, 0)}
                </text>
              </g>
            ))}
            {yt.map((t) => (
              <g key={t}>
                <path d={`M${left} ${y(t)}H${right}`} className={t ? 'grid' : 'baseline'} />
                <text x={left - 10} y={y(t) + 4} textAnchor="end">
                  {Math.abs(t) >= 100000 ? num(t / 1000, 0) + 'k' : num(t, 0)}
                </text>
              </g>
            ))}
            {['gain', 'loss'].map((id, i) => (
              <g key={id} clipPath={`url(#${id}Clip)`}>
                <path
                  fill={i ? negative : positive}
                  fillOpacity=".1"
                  d={line(1) + `L${x(xs.at(-1))} ${zero}H${left}Z`}
                />
                <path
                  fill="none"
                  stroke={i ? negative : positive}
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d={line(1)}
                />
              </g>
            ))}
            {history && (
              <circle cx={x(points.at(-1)[0])} cy={y(points.at(-1)[1])} r="3.5" fill={accent} />
            )}
            {!history && showModel && (
              <path stroke={model} strokeWidth="1.5" strokeDasharray="4 4" fill="none" d={line(2)} />
            )}
            {!history &&
              roots
                .filter((r) => r >= start && r <= end)
                .map((v) => (
                  <circle key={v} cx={x(v)} cy={zero} r="3.5" stroke="white" fill="#526078" />
                ))}
            {!history && (
              <g>
                <path stroke={accent} d={`M${x(anchor)} ${top - 4}V${bottom}`} />
                <text x={x(anchor)} y="16" textAnchor="middle" className="spotLabel">
                  Spot {num(spot)}
                </text>
                {showModel && (
                  <circle
                    cx={x(anchor)}
                    cy={y(total)}
                    r="4"
                    stroke="white"
                    strokeWidth="1.5"
                    fill={accent}
                  />
                )}
              </g>
            )}
            {val && (
              <g>
                <path d={`M${x(val[0])} ${top}V${bottom}`} stroke="#79849a" />
                <circle
                  cx={x(val[0])}
                  cy={y(val[1])}
                  r="4"
                  fill={val[1] >= 0 ? positive : negative}
                  stroke="white"
                />
              </g>
            )}
          </svg>
        )}
        {val && active && !analysis && (
          <div
            className="tooltip"
            style={{ left: Math.max(0, Math.min(w - 160, x(val[0]) + (x(val[0]) > w / 2 ? -172 : 12))) }}
          >
            <b>{history ? clock(val[0]) + (daily ? '' : ' IST') : num(val[0])}</b>
            <div>
              {index ? 'Index' : history ? 'P&L' : 'Expiry'}{' '}
              <strong className={tone(val[1])}>{index ? num(val[1]) : money(val[1], 2)}</strong>
            </div>
            {!history && showModel && (
              <div>
                T+0 <strong>{money(val[2], 2)}</strong>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="metrics">
        <div>
          <span>Current P&L</span>
          <b className={tone(total)}>{money(total, 2, true)}</b>
        </div>
        <div>
          <span>Max profit</span>
          <b className="green">{legs.length && active ? money(Math.max(max, 0), 2) : '—'}</b>
        </div>
        <div>
          <span>Max loss</span>
          <b className="red">{legs.length && active ? money(Math.min(min, 0), 2) : '—'}</b>
        </div>
        <div>
          <span>Breakevens</span>
          <b title={roots.map((r) => num(r)).join(', ')}>
            {roots.length ? roots.map((r) => num(r, 0)).join(' / ') : '—'}
          </b>
        </div>
      </div>
    </section>
  )
}
