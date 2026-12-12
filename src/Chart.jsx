import { useLayoutEffect, useState, useRef } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { money, num, time, tone, positions } from './engine.js'

function nice(value) {
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => unit * v >= value) * unit
}
const positive = 'var(--green-line)',
  negative = 'var(--red-line)',
  purple = 'var(--accent)'
export default function Chart({ data, legs, snap, book, expanded, setExpanded }) {
  const { spot, minute } = snap
  const { expiry, current, live, total, roots, max, min } = book
  const [history, setHistory] = useState(false)
  const [hover, setHover] = useState(null)
  const [showModel, setModel] = useState(true)
  const ref = useRef()
  const [[w, h], resize] = useState([640, 230])
  useLayoutEffect(() => {
    const obs = new ResizeObserver(([e]) => resize([e.contentRect.width, e.contentRect.height]))
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [])
  const left = 61,
    right = w - 23,
    top = 29,
    bottom = h - 29
  const center = snap.atm
  const half = Math.max(
    (data.strikes[1] - data.strikes[0] || 50) * 8,
    ...live.map((l) => Math.abs(l.strike - center) * 1.45),
  )
  const step = nice(half / 3)
  const start = history ? data.spot[0][0] : Math.max(0, center - 3 * step)
  const end = history ? Math.max(minute, start + 1) : center + 3 * step
  const x = (v) => left + ((v - start) / (end - start)) * (right - left)
  const count = Math.min(w < 360 ? 3 : w < 510 ? 4 : 6, end - start)
  const ticks = Array.from({ length: count + 1 }, (_, i) =>
    Math.round(start + ((end - start) * i) / count),
  )
  const xs = history
    ? data.spot.filter((b) => b[0] <= minute).map((b) => b[0])
    : [
        ...new Set([
          ...Array.from({ length: 161 }, (_, i) => start + ((end - start) * i) / 160),
          ...live.map((l) => l.strike),
          ...roots.filter((v) => v >= start && v <= end),
          spot,
        ]),
      ].sort((a, b) => a - b)
  const points = xs.map((v) =>
    history ? [v, positions(data, legs, v).reduce((n, l) => n + l.pnl, 0)] : [v, expiry(v), current(v)],
  )
  const vals = points.flatMap((p) => p.slice(1, history || !showModel ? 2 : 3))
  const hi = Math.max(0, ...vals),
    lo = Math.min(0, ...vals)
  const dy = nice(Math.max(hi - lo, 10) / 4.5)
  const ymax = (Math.ceil(hi / dy) || 1) * dy,
    ymin = (Math.floor(lo / dy) || -1) * dy
  const y = (v) => bottom - ((bottom - top) * (v - ymin)) / (ymax - ymin)
  const zero = y(0)
  const yt = Array.from({ length: Math.round((ymax - ymin) / dy) + 1 }, (_, i) => ymin + i * dy)
  const line = (col) =>
    points.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(2) + ' ' + y(p[col]).toFixed(2)).join(' ')
  const anchor = history ? minute : spot
  const val =
    hover == null
      ? null
      : points.reduce((a, b) => (Math.abs(x(b[0]) - hover) < Math.abs(x(a[0]) - hover) ? b : a))
  const active = legs.some((l) => l.at <= minute)
  return (
    <section className={'panel chart ' + (expanded ? 'expanded' : '')}>
      <div className="chartHead">
        <div className="tabs">
          <button className={!history ? 'on' : ''} onClick={() => setHistory(false)}>
            Payoff
          </button>
          <button className={history ? 'on' : ''} onClick={() => setHistory(true)}>
            P&L timeline
          </button>
        </div>
        <div className="legend">
          {history ? (
            <span>
              <i />
              P&L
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
        {!active ? (
          <div className="empty">Add a position to see its payoff</div>
        ) : (
          <svg
            width={w}
            height={h}
            role="img"
            aria-label={history ? 'P&L over time' : 'Expiry and theoretical payoff by index price'}
          >
            <defs>
              {['gain', 'loss'].map((id, i) => (
                <g key={id}>
                  <linearGradient id={id} x1="0%" y1={i ? '100%' : '0%'} x2="0%" y2={i ? '0%' : '100%'}>
                    <stop offset="0%" stopColor={i ? negative : positive} stopOpacity=".24" />
                    <stop offset="100%" stopColor={i ? negative : positive} stopOpacity=".035" />
                  </linearGradient>
                  <clipPath id={id + 'Clip'}>
                    <rect x="0" width={w} y={i ? zero : 0} height={i ? h - zero : zero} />
                  </clipPath>
                </g>
              ))}
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <path d={`M${x(t)} ${top}V${bottom}`} className="grid" />
                <text x={x(t)} y={bottom + 20} textAnchor="middle">
                  {history ? time(t) : num(t, 0)}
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
                <path fill={`url(#${id})`} d={line(1) + `L${x(xs.at(-1))} ${zero}H${left}Z`} />
                <path
                  fill="none"
                  stroke={i ? negative : positive}
                  strokeLinejoin="round"
                  strokeWidth="2.4"
                  d={line(1)}
                />
              </g>
            ))}
            {!history && showModel && (
              <path stroke={purple} strokeWidth="2.1" strokeDasharray="5 4" fill="none" d={line(2)} />
            )}
            {!history &&
              roots
                .filter((r) => r >= start && r <= end)
                .map((v) => (
                  <circle key={v} cx={x(v)} cy={zero} r="3.4" stroke="white" fill="#526078" />
                ))}
            {!history && (
              <g>
                <path
                  stroke={purple}
                  strokeOpacity=".72"
                  strokeDasharray="3 4"
                  d={`M${x(anchor)} 24V${bottom}`}
                />

                <rect x={x(anchor) - 62} y={0} width="124" height="24" fill="var(--tint)" rx="6" />
                <circle cx={x(anchor) - 49} cy="12" r="4" fill={purple} />
                <text
                  x={x(anchor) + 6}
                  y="16"
                  textAnchor="middle"
                  style={{ fill: purple, fontWeight: 600 }}
                >
                  Spot {num(spot)}
                </text>
                {showModel && (
                  <circle
                    cx={x(anchor)}
                    cy={y(total)}
                    r="4"
                    stroke="white"
                    strokeWidth="1.5"
                    fill={purple}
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
        {val && active && (
          <div
            className="tooltip"
            style={{ left: Math.max(0, Math.min(w - 160, x(val[0]) + (x(val[0]) > w / 2 ? -172 : 12))) }}
          >
            <b>{history ? time(val[0]) + ' IST' : num(val[0])}</b>
            <div>
              {history ? 'P&L' : 'Expiry'} <strong className={tone(val[1])}>{money(val[1], 2)}</strong>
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
          <b className="green">{active ? money(Math.max(max, 0), 2) : '—'}</b>
        </div>
        <div>
          <span>Max loss</span>
          <b className="red">{active ? money(Math.min(min, 0), 2) : '—'}</b>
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
