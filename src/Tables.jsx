import { useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  LocateFixed,
  Minus,
  Plus,
  Trash2,
  LogOut,
  ArrowLeftRight,
  Layers,
  SlidersHorizontal,
} from 'lucide-react'
import { num, money, tone, presets, time, date } from './engine.js'

function Side({ type, strike, snap, add, maxOI, metric }) {
  const q = snap.quotes[strike + type]
  const fresh = q?.at === snap.minute && q?.price > 0
  const actions = (
    <div className="actions">
      {[1, -1].map((side) => (
        <button
          key={side}
          disabled={!fresh}
          title={(side === 1 ? 'Buy ' : 'Sell ') + strike + ' ' + type}
          aria-label={(side === 1 ? 'Buy ' : 'Sell ') + strike + ' ' + type}
          onClick={() => add(strike, type, side)}
          className={side === 1 ? 'buy' : 'sell'}
        >
          {side === 1 ? 'B' : 'S'}
        </button>
      ))}
    </div>
  )
  const sensitivity = metric === 'greeks' || metric === 'risk'
  const oi = sensitivity ? (
    <span>{metric === 'greeks' ? num(q?.delta, 3) : num(q?.theta)}</span>
  ) : metric === 'volume' ? (
    <span>{q?.volume == null ? '—' : num(q.volume / 1e5, 2)}</span>
  ) : (
    <div className="oi">
      <i style={{ width: (100 * (q?.oi || 0)) / maxOI + '%' }} />
      {q?.oi == null ? '—' : num(q.oi / 1e5)}
    </div>
  )
  const iv = sensitivity ? (
    <span className="iv">{metric === 'greeks' ? num(q?.gamma, 4) : num(q?.vega)}</span>
  ) : (
    <span className="iv">{q?.vol ? num(q.vol * 100, 1) : '—'}</span>
  )
  const ltp = (
    <strong
      className={fresh ? '' : 'stale'}
      title={!fresh && q?.at ? 'Last trade at ' + time(q.at) : undefined}
    >
      {num(q?.price)}
    </strong>
  )
  return (
    <div className={'side ' + type + ' ' + metric}>
      {type === 'CE' ? (
        <>
          {actions}
          {oi}
          {iv}
          {ltp}
        </>
      ) : (
        <>
          {ltp}
          {iv}
          {oi}
          {actions}
        </>
      )}
    </div>
  )
}

export function Chain({ data, snap, add, more }) {
  const [metric, setMetric] = useState('bars')
  const scroller = useRef()
  const previous = useRef()
  function locate() {
    const el = scroller.current
    const row = el.querySelector('.atm')
    if (row) el.scrollTop = row.offsetTop - (el.clientHeight - row.offsetHeight) / 2
  }
  useLayoutEffect(() => {
    const el = scroller.current
    const old = previous.current
    if (
      !old ||
      data.centers.length !== old.centers.length + 1 ||
      data.symbol !== old.symbol ||
      data.day !== old.day ||
      data.expiry !== old.expiry
    )
      locate()
    else if (data.strikes[0] < old.strikes[0]) {
      const prev = el.querySelector('[data-strike="' + old.strikes[0] + '"]')
      el.scrollTop = Math.max(0, prev.offsetTop - el.clientHeight / 2)
    } else {
      const prev = el.querySelector('[data-strike="' + old.strikes.at(-1) + '"]')
      el.scrollTop = prev.offsetTop - el.clientHeight / 2
    }
    previous.current = data
  }, [data])
  useLayoutEffect(() => {
    const el = scroller.current
    let width = el.clientWidth
    const r = new ResizeObserver(() => {
      if (width !== el.clientWidth) {
        width = el.clientWidth
        locate()
      }
    })
    r.observe(el)
    return () => r.disconnect()
  }, [])
  const maxOI = Math.max(1, ...Object.values(snap.quotes).map((q) => q.oi || 0))
  const diff = snap.spot - data.open
  const [one, two] = {
    greeks: ['Delta', 'Gamma'],
    risk: ['Theta', 'Vega'],
    volume: ['Vol (L)', 'IV %'],
  }[metric] || ['OI (L)', 'IV %']
  const label = data.mode === 'daily' ? 'Close' : 'LTP'
  const oi = (type) =>
    Object.entries(snap.quotes).reduce((n, [id, q]) => n + (id.endsWith(type) ? q.oi || 0 : 0), 0)
  const calls = oi('CE'),
    puts = oi('PE')
  return (
    <section className="panel chain">
      <div className="cardTitle">
        <h2>Option chain</h2>
        <div className="spot" title="Spot and change since session open">
          {num(snap.spot)}{' '}
          <span className={tone(diff)}>
            {diff > 0 ? '+' : ''}
            {num((diff / data.open) * 100)}% <small>since open</small>
          </span>
        </div>
        <div className="spacer" />
        <button className="icon" title="Center on ATM" onClick={locate}>
          <LocateFixed />
        </button>
        <label className="icon select" title="Chain display">
          <SlidersHorizontal />
          <select aria-label="Chain display" value={metric} onChange={(e) => setMetric(e.target.value)}>
            <option value="bars">Show OI bars</option>
            <option value="plain">Numbers only</option>
            <option value="greeks">Delta &amp; gamma</option>
            <option value="risk">Theta &amp; vega</option>
            <option value="volume">Volume &amp; IV</option>
          </select>
        </label>
      </div>
      <div className="chainBody">
        <div className="groupHead">
          <b>Calls</b>
          <b>Puts</b>
        </div>
        <div className="columns row">
          <div className="side CE">
            <span />
            <span>{one}</span>
            <span>{two}</span>
            <span>{label}</span>
          </div>
          <b>Strike</b>
          <div className="side PE">
            <span>{label}</span>
            <span>{two}</span>
            <span>{one}</span>
            <span />
          </div>
        </div>
        <div className="scroller" ref={scroller}>
          {data.lower && (
            <button className="more" onClick={() => more(data.strikes[0])}>
              Load lower strikes
            </button>
          )}
          {data.strikes.map((strike) => {
            const props = { strike, snap, add, maxOI, metric }
            return (
              <div
                key={strike}
                data-strike={strike}
                className={'row quote ' + (strike === snap.atm ? 'atm' : '')}
              >
                <Side type="CE" {...props} />
                <b className="strike" title={strike === snap.atm ? 'At the money' : undefined}>
                  {strike === snap.atm && <span className="atmMark" aria-label="At the money" />}
                  {num(strike, 0)}
                </b>
                <Side type="PE" {...props} />
              </div>
            )
          })}
          {data.upper && (
            <button className="more" onClick={() => more(data.strikes.at(-1))}>
              Load higher strikes
            </button>
          )}
        </div>
        <div className="riskLine" title="Open interest for the displayed strikes only">
          <span>
            Call OI <strong>{num(calls / 1e5)} L</strong>
          </span>
          <span>
            Put OI <strong>{num(puts / 1e5)} L</strong>
          </span>
          <span>
            Window PCR <strong>{calls ? num(puts / calls) : '—'}</strong>
          </span>
        </div>
      </div>
    </section>
  )
}
const short = (d) => date(d).slice(0, 6)
function legNote(l, today) {
  if (l.closed)
    return 'Exit ' + (l.exitDay && l.exitDay !== today ? short(l.exitDay) + ' ' : '') + time(l.exitAt)
  if (l.pending) return 'At ' + (l.day && l.day !== today ? short(l.day) + ' ' : '') + time(l.at)
  if (l.carried) return 'From ' + short(l.day)
}
export function Positions({ rows, day, lot, change, close, remove, preset, clear, roll }) {
  return (
    <section className="panel positions">
      <div className="cardTitle">
        <h2>Positions</h2>
        <b className="count">{rows.filter((l) => !l.pending && !l.closed).length}</b>
        <span className="subtle">Lot size {lot}</span>
        <div className="spacer" />
        <label className="select preset">
          <Layers size={15} />
          Add strategy
          <ChevronDown size={14} />
          <select aria-label="Add strategy" value="" onChange={(e) => preset(e.target.value)}>
            <option value="" disabled>
              Add strategy
            </option>
            {Object.keys(presets).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <button title="Clear positions" disabled={!rows.length} className="icon" onClick={clear}>
          <Trash2 />
        </button>
      </div>
      <div className="legs">
        <div className="position columns">
          <span>Contract</span>
          <span>Lots</span>
          <span>Entry</span>
          <span>LTP / Exit</span>
          <span>P&L</span>
          <span />
        </div>
        {!rows.length && <div className="empty">Choose B to buy or S to sell, or add a strategy</div>}
        {rows.map((l) => (
          <div className={'position ' + (l.pending ? 'pending' : '')} key={l.i}>
            <div className="contract">
              <b className={l.side === 1 ? 'buy' : 'sell'}>{l.side === 1 ? 'B' : 'S'}</b>
              <strong>
                {num(l.strike, 0)} {l.type}
              </strong>
              {legNote(l, day) && <small>{legNote(l, day)}</small>}
            </div>
            <div className="lots">
              <button
                title="Decrease lots"
                disabled={l.lots <= 1 || l.closed}
                onClick={() => change(l.i, -1)}
              >
                <Minus />
              </button>
              {l.lots}
              <button
                title="Increase lots"
                disabled={l.lots >= 999 || l.closed}
                onClick={() => change(l.i, 1)}
              >
                <Plus />
              </button>
            </div>
            <span title={'Entered ' + (l.carried ? date(l.day) + ' ' : '') + time(l.at)}>
              {l.pending ? '—' : num(l.entry)}
            </span>
            <span data-label={l.closed ? 'Exit' : 'LTP'} className={l.stale ? 'stale' : ''}>
              {l.pending ? '—' : num(l.mark)}
            </span>
            <strong className={tone(l.pnl)}>{l.pending ? '—' : money(l.pnl, 2, true)}</strong>
            <div className="positionActions">
              {!l.closed && !l.pending && (
                <button
                  className="icon"
                  title="Partial exit or roll"
                  disabled={l.stale}
                  onClick={() => roll(l.i)}
                >
                  <ArrowLeftRight />
                </button>
              )}
              {!l.closed && (
                <button
                  className="icon"
                  disabled={l.pending || l.stale}
                  title="Exit at current price"
                  onClick={() => close(l.i)}
                >
                  <LogOut />
                </button>
              )}
              <button className="icon" title="Remove leg from simulation" onClick={() => remove(l.i)}>
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
