import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ChartNoAxesCombined,
  FolderOpen,
  CircleHelp,
  RotateCcw,
  Bookmark,
  ChevronDown,
  ArrowRight,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Clock3,
  X,
  Trash2,
  LoaderCircle,
  History,
  Check,
  CalendarArrowLeft,
  CalendarArrowRight,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './style.css'
import Chart from './Chart.jsx'
import Backtest from './Backtest.jsx'
import { Chain, Positions } from './Tables.jsx'
import { snapshot, positions, portfolio, strategy, trade, carry, indices, date, time } from './engine.js'

const initial = { symbol: 'NIFTY', day: '2026-12-04', expiry: '2026-12-08', minute: 720 }
async function request(path, options) {
  const res = await fetch('/api/' + path, options)
  if (res.status === 204) return
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('The local server is out of date. Restart npm run dev and try again.')
  const json = await res.json()
  if (!res.ok) throw Error(json.error || 'Could not complete request.')
  return json
}

function ReplayControls(props) {
  const { data, minute, seek, playing, setPlaying, step, setStep, options, choose, holding, travel } =
    props
  const { symbol, day, expiry, spot } = data
  const first = spot[0][0],
    end = spot.at(-1)[0]
  function applyDate(e) {
    const d = e.target.value
    if (!d || d === day) return
    if (holding && d <= expiry) travel(d)
    else choose({ symbol, day: d })
  }
  function applyTime(e) {
    const clock = e.target.value
    if (clock) {
      const [h, m] = clock.split(':').map(Number)
      seek(60 * h + m)
    }
  }
  return (
    <div className="panel controls">
      <div className="fields">
        <label className="field select underlying">
          <small>Index</small>
          <span>{indices[symbol]}</span>
          <ChevronDown />
          <select
            aria-label="Underlying"
            value={symbol}
            onChange={(e) => choose({ symbol: e.target.value, day })}
          >
            {Object.entries(indices).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field select date">
          <small>Replay date</small>
          <span>{date(day)}</span>
          <ChevronDown />
          <input
            type="date"
            aria-label="Replay date"
            value={day}
            onChange={applyDate}
            onFocus={() => setPlaying(false)}
            onClick={(e) => e.target.showPicker?.()}
          />
        </label>
        <label className="field select expiry">
          <small>Expiry</small>
          <span>{date(expiry)}</span>
          <ChevronDown />
          <select
            aria-label="Expiry"
            value={expiry}
            onChange={(e) => choose({ symbol, day, expiry: e.target.value })}
          >
            {Array.from(new Set([...options.filter((d) => d >= day), expiry]))
              .sort()
              .map((d) => (
                <option key={d} value={d}>
                  {date(d)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="transport">
        <div className="playback">
          <button
            className="icon"
            title={'Back ' + step + ' min'}
            disabled={minute === first}
            onClick={() => seek(minute - step)}
          >
            <SkipBack />
          </button>
          <button
            className="play"
            title={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (minute >= end) seek(first)
              setPlaying(!playing)
            }}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button
            className="icon"
            title={'Forward ' + step + ' min'}
            disabled={minute === end}
            onClick={() => seek(minute + step)}
          >
            <SkipForward />
          </button>
        </div>
        <label className="clock select">
          <Clock3 size={16} />
          {time(minute)}
          <input
            type="time"
            aria-label="Replay time"
            min={time(first)}
            max={time(end)}
            value={time(minute)}
            onFocus={() => setPlaying(false)}
            onClick={(e) => e.target.showPicker?.()}
            onChange={applyTime}
          />
        </label>
        <div className="timeline">
          <input
            type="range"
            min={first}
            max={end}
            value={minute}
            aria-label="Replay minute"
            style={{ '--progress': (100 * (minute - first)) / (end - first) + '%' }}
            onChange={(e) => seek(+e.target.value)}
          />
          <div>
            <span>{time(first)}</span>
            <span>{time(end)}</span>
          </div>
        </div>
        <label className="step select">
          {step} min
          <ChevronDown size={14} />
          <select aria-label="Replay interval" value={step} onChange={(e) => setStep(+e.target.value)}>
            {[1, 5, 10, 15, 30, 60].map((v) => (
              <option value={v} key={v}>
                {v} min
              </option>
            ))}
          </select>
        </label>
        <div className="sessions">
          <button
            className="icon"
            title={'Previous session' + (holding ? ', later trades turn pending' : '')}
            aria-label="Previous session"
            onClick={() => travel(-1)}
          >
            <CalendarArrowLeft />
          </button>
          <button
            className={'icon' + (minute >= end && day < expiry ? ' ready' : '')}
            title={
              day < expiry
                ? 'Next session' + (holding ? ', positions carry over' : '')
                : 'This is the expiry session'
            }
            aria-label="Next session"
            disabled={day >= expiry}
            onClick={() => travel(1)}
          >
            <CalendarArrowRight />
          </button>
        </div>
      </div>
    </div>
  )
}

function Dialog({ close, title, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogInner">
        <div className="dialogHead">
          <h2>{title}</h2>
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

const savedPath = '/savedsessions'
const sessionName = (data, minute) => [data.symbol, date(data.day), time(minute)].join(' · ')
const currentPath = () => location.pathname.replace(/\/$/, '') || '/'

function SavedSessions({ choose, confirmAction, back }) {
  const [sessions, setSessions] = useState(null)
  const [failure, setFailure] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setFailure('')
    request('sessions').then(
      (list) => {
        if (active) setSessions(list)
      },
      (e) => {
        if (active) setFailure(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [retry])

  function remove(session) {
    confirmAction('Delete session?', session.name, 'Delete', async () => {
      try {
        await request('sessions/' + session._id, { method: 'DELETE' })
        setSessions((list) => list.filter((s) => s._id !== session._id))
      } catch (e) {
        setFailure(e.message)
      }
    })
  }

  return (
    <>
      <div className="title">
        <h1>Saved sessions</h1>
        {sessions && <span className="count">{sessions.length}</span>}
      </div>
      {failure && (
        <div className="warning" role="alert">
          {failure}
          <button className="btn" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {!failure && !sessions && <div className="panel empty">Loading sessions…</div>}
      {sessions?.length === 0 && (
        <section className="panel libraryEmpty">
          <FolderOpen size={32} />
          <h2>No saved sessions yet</h2>
          <p>Save a session in the simulator to revisit your positions and replay time</p>
          <button className="btn primary" onClick={back}>
            Open simulator <ArrowRight />
          </button>
        </section>
      )}
      {sessions?.length > 0 && (
        <section className="panel library" aria-label="Saved replays">
          {sessions.map((s) => (
            <div key={s._id}>
              <button className="sessionLink" onClick={() => choose(s)}>
                <span>
                  <strong>{s.name === sessionName(s, s.minute) ? indices[s.symbol] : s.name}</strong>
                  <small>
                    {s.name !== sessionName(s, s.minute) && indices[s.symbol] + ' · '}
                    {date(s.day)} · {time(s.minute)} IST
                  </small>
                </span>
                <small>
                  Expiry {date(s.expiry)} · {s.legs.length} {s.legs.length === 1 ? 'leg' : 'legs'}
                </small>
                <span className="resume">
                  Resume <ArrowRight size={16} />
                </span>
              </button>
              <button
                className="icon"
                title="Delete session"
                aria-label={'Delete ' + s.name}
                onClick={() => remove(s)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  )
}

function App() {
  const [data, setData] = useState(null),
    [options, setOptions] = useState([])
  const [minute, setMinute] = useState(initial.minute),
    [step, setStep] = useState(5)
  const [playing, setPlaying] = useState(false),
    [expanded, setExpanded] = useState(false)
  const [legs, setLegs] = useState([]),
    [busy, setBusy] = useState('')
  const [modal, setModal] = useState(null),
    [page, setPage] = useState(currentPath)
  const savedPage = page === savedPath
  const testing = page === '/backtest'
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [name, setName] = useState(''),
    [saving, setSaving] = useState(false)
  const dirty = useRef(false)
  const loadId = useRef(0)
  const end = data?.spot.at(-1)[0]
  function seek(t) {
    setPlaying(false)
    setMinute(Math.max(data.spot[0][0], Math.min(end, t)))
  }
  useEffect(() => {
    if (!playing) return
    if (minute >= end) {
      if (legs.some((l) => l.exitAt == null) && data.day < data.expiry) travel(1, true)
      else setPlaying(false)
      return
    }
    const t = setTimeout(() => setMinute((m) => Math.min(end, m + step)), 1000)
    return () => clearTimeout(t)
  }, [playing, minute, end, step])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 2800)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const esc = (e) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', esc)
    window.addEventListener('popstate', syncPage)
    return () => {
      window.removeEventListener('keydown', esc)
      window.removeEventListener('popstate', syncPage)
    }
  }, [])
  useEffect(() => {
    document.title =
      (testing ? 'Options Backtest' : savedPage ? 'Saved Sessions' : 'Options Simulator') + ' · Strata'
    if (!testing && !savedPage && !data) load(initial, true)
  }, [page])
  function syncPage() {
    show(null)
    setExpanded(false)
    setPage(currentPath())
    window.scrollTo(0, 0)
  }
  function navigate(path) {
    if (location.pathname === path) return
    history.pushState(null, '', path)
    syncPage()
  }
  function follow(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate(e.currentTarget.pathname)
  }
  function show(id) {
    setPlaying(false)
    setError('')
    setModal(id)
  }
  function confirmAction(title, body, button, action) {
    show({ title, body, button, action })
  }
  function choose(query) {
    if (dirty.current)
      confirmAction(
        'Switch replay?',
        'This will replace your unsaved positions. Save the current session first if you want to keep them.',
        'Switch',
        () => load(query),
      )
    else load(query)
  }
  async function load(query, example = false) {
    const id = ++loadId.current
    show(null)
    setBusy('Loading Upstox candles…')
    try {
      const { symbol, day, legs: stored } = query
      const centers = [...(query.centers || [])]
      const listPromise = request('expiries?symbol=' + symbol).catch((e) => ({
        list: [],
        warning: e.message,
      }))
      const expiry = query.expiry || (await listPromise).list.find((d) => d >= day)
      if (!expiry) throw Error((await listPromise).warning || 'No available expiry for this day.')
      const d = await request('replay?' + new URLSearchParams({ symbol, day, expiry }))
      for (const center of centers)
        merge(d, await request('replay?' + new URLSearchParams({ symbol, day, expiry, center })))
      // Open legs from earlier sessions may sit outside today's strike window.
      for (const l of stored || []) {
        const done = l.exitAt != null && (l.exitDay ?? day) < day
        const later = (l.day ?? day) > day
        if (done || later || d.chain[l.strike + l.type]) continue
        merge(d, await request('replay?' + new URLSearchParams({ symbol, day, expiry, center: l.strike })))
        centers.push(l.strike)
      }
      if (loadId.current !== id) return
      const sample = example ? strategy(d, 570, 'Iron condor', 25700) : []
      setData({ ...d, centers })
      setMinute(query.minute ?? d.spot[0][0])
      setLegs(stored || sample)
      if (savedPage && currentPath() === savedPath) navigate('/')
      setOptions([])
      dirty.current = Boolean(query.carried && stored?.length)
      listPromise.then((r) => {
        if (id === loadId.current) {
          setOptions(r.list)
          if (r.warning) setError(r.warning + ' Cached sessions still work.')
        }
      })
      return true
    } catch (e) {
      if (id === loadId.current) setError(e.message)
    } finally {
      if (id === loadId.current) setBusy('')
    }
  }
  // Load another session of the same expiry and keep every leg. `target` is a
  // date, or 1 / -1 for the next or previous session. Legs from earlier days
  // stay open or realized; legs from later days are pending until their entry.
  async function travel(target, resume = false) {
    const { symbol, expiry } = data
    setPlaying(false)
    let day = target
    if (typeof target === 'number') {
      setBusy(target > 0 ? 'Finding the next session…' : 'Finding the previous session…')
      try {
        const route = target > 0 ? 'next?' : 'previous?'
        day = (await request(route + new URLSearchParams({ symbol, day: data.day, expiry }))).day
      } catch (e) {
        setError(e.message)
      }
      setBusy('')
      if (!day) {
        if (day === null)
          setNotice(target > 0 ? 'No later completed session before expiry' : 'No earlier session found')
        return
      }
    }
    const held = legs.length
    const ok = await load({ symbol, day, expiry, legs: carry(data, legs), carried: true })
    if (!ok || !held) return
    const before = legs.filter((l) => (l.day ?? data.day) < day).length,
      after = legs.filter((l) => (l.day ?? data.day) > day).length
    const parts = []
    if (before) parts.push((before === 1 ? '1 position' : before + ' positions') + ' carried to ' + date(day))
    if (after) parts.push((after === 1 ? '1 later trade' : after + ' later trades') + ' pending')
    setNotice(parts.join(', ') || 'Moved to ' + date(day))
    if (resume) setPlaying(true)
  }
  function merge(d, extra) {
    if (extra.strikes[0] < d.strikes[0]) d.lower = extra.lower
    if (extra.strikes.at(-1) > d.strikes.at(-1)) d.upper = extra.upper
    d.strikes = [...new Set([...d.strikes, ...extra.strikes])].sort((a, b) => a - b)
    d.chain = { ...d.chain, ...extra.chain }
  }
  async function more(center) {
    show(null)
    setBusy('Loading more strikes…')
    try {
      const { symbol, day, expiry } = data
      const d = { ...data, centers: [...data.centers, center] }
      merge(d, await request('replay?' + new URLSearchParams({ symbol, day, expiry, center })))
      setData(d)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  function edit(fn) {
    setPlaying(false)
    setError('')
    try {
      const updated = fn()
      setLegs(updated)
      dirty.current = true
    } catch (e) {
      setError(e.message)
    }
  }
  async function save(e) {
    e.preventDefault()
    setSaving(true)
    const { symbol, day, expiry, centers } = data
    try {
      await request('sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, day, expiry, symbol, centers, minute, legs }),
      })
      dirty.current = false
      show(null)
      setNotice('Session saved')
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }
  const snap = data && snapshot(data, minute),
    rows = data && positions(data, legs, minute)
  const book = data && portfolio(rows, snap)
  const warning = error && (
    <div className="warning">
      {error}
      <button className="icon" onClick={() => setError('')}>
        <X />
      </button>
    </div>
  )
  return (
    <>
      <header>
        <nav className="wrap nav" aria-label="Main">
          <div className="brand">
            <img src="/strata.svg" alt="Strata" />
            <span aria-hidden="true">Strata</span>
          </div>
          <a href="/" aria-current={!savedPage && !testing ? 'page' : undefined} onClick={follow}>
            <Activity />
            Simulator
          </a>
          <a href="/backtest" aria-current={testing ? 'page' : undefined} onClick={follow}>
            <ChartNoAxesCombined />
            Backtest
          </a>
          <a href={savedPath} aria-current={savedPage ? 'page' : undefined} onClick={follow}>
            <FolderOpen />
            Saved sessions
          </a>
          <div className="spacer" />
          <div className="navEnd">
            <span
              className="source"
              title={
                testing
                  ? 'NSE option closes and Upstox daily index prices'
                  : 'Historical candles from Upstox'
              }
            >
              <History />
              {testing ? 'Upstox + NSE' : 'Upstox history'}
            </span>
            <button className="icon help" title="Simulator help" onClick={() => show('help')}>
              <CircleHelp />
            </button>
          </div>
        </nav>
      </header>
      <main className="wrap">
        {testing ? (
          <Backtest />
        ) : savedPage ? (
          <>
            {!modal && warning}
            <SavedSessions choose={choose} confirmAction={confirmAction} back={() => navigate('/')} />
          </>
        ) : (
          <>
            <div className="title">
              <h1>Options simulator</h1>
              <span className="tag">Historical replay</span>
              <div className="spacer" />
              <button
                className="btn"
                disabled={!data}
                onClick={() =>
                  confirmAction(
                    'Reset replay?',
                    'Remove all simulated trades and return to the first minute of this session.',
                    'Reset',
                    () => {
                      setLegs([])
                      dirty.current = false
                      seek(0)
                    },
                  )
                }
              >
                <RotateCcw />
                Reset
              </button>
              <button
                className="btn primary"
                disabled={!data}
                onClick={() => {
                  setName(sessionName(data, minute))
                  show('save')
                }}
              >
                <Bookmark />
                <span>
                  Save<span className="saveSuffix"> session</span>
                </span>
              </button>
            </div>
            {!modal && warning}
            {data && (
              <>
                <ReplayControls
                  {...{ data, minute, seek, playing, setPlaying, step, setStep, options, choose, travel }}
                  holding={legs.length > 0}
                />
                <div className="workspace">
                  <Chain
                    {...{ data, snap, more }}
                    add={(k, t, s) => edit(() => [...legs, trade(data, minute, k, t, s)])}
                  />
                  <Chart {...{ snap, data, legs, book, expanded, setExpanded }} />
                  <Positions
                    rows={rows}
                    day={data.day}
                    lot={data.lot}
                    change={(i, delta) =>
                      edit(() => legs.map((l, j) => (j === i ? { ...l, lots: l.lots + delta } : l)))
                    }
                    close={(i) =>
                      edit(() =>
                        legs.map((l, j) =>
                          j === i ? { ...l, exitAt: minute, exitDay: data.day, exit: rows[i].mark } : l,
                        ),
                      )
                    }
                    remove={(i) => edit(() => legs.filter((_, j) => i !== j))}
                    clear={() =>
                      confirmAction(
                        'Clear positions?',
                        'Remove all trades, including exited legs, from this simulation.',
                        'Clear all',
                        () => edit(() => []),
                      )
                    }
                    preset={(key) => edit(() => [...legs, ...strategy(data, minute, key)])}
                  />
                </div>
              </>
            )}
            {!data && !busy && (
              <button className="btn" onClick={() => load(initial, true)}>
                Retry
              </button>
            )}
          </>
        )}
      </main>
      {busy && (
        <div className="busy">
          <span>
            <LoaderCircle />
            {busy}
          </span>
        </div>
      )}
      {notice && (
        <div className="toast">
          <Check size={18} />
          {notice}
        </div>
      )}
      {modal && (
        <Dialog
          close={() => show(null)}
          title={modal.title || { save: 'Save session', help: 'Simulator guide' }[modal]}
        >
          {warning}
          {modal === 'save' ? (
            <form onSubmit={save}>
              <label>
                Session name
                <input
                  autoFocus
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button className="btn primary" disabled={!name.trim() || saving}>
                Save session
              </button>
            </form>
          ) : modal === 'help' ? (
            <div className="guide">
              <h3>Replay a trading day</h3>
              <p>
                The opening example is a NIFTY iron condor entered at 09:30 IST. Reset for a clean start.
                Pick a completed day and expiry, then play or drag the timeline. Each step advances once
                a second.
              </p>
              <h3>Simulate trades</h3>
              <p>
                B buys and S sells one lot at the latest completed one-minute close. Dimmed prices carry
                forward the last trade. Exits lock in P&L. Lot changes and removal edit the original
                trade. Rewinding before entry makes a leg pending.
              </p>
              <h3>Carry positions overnight</h3>
              <p>
                The calendar buttons load the previous or next session of the same expiry. Going forward,
                open legs keep their entry and are valued at the new day's prices, and exited legs stay
                realized. Going back, trades from later days wait as pending until their entry. Playing
                past 15:30 with open positions moves on by itself, and picking any date up to expiry keeps
                your positions the same way.
              </p>
              <h3>Read the chart</h3>
              <p>
                Expiry uses intrinsic value. T+0 estimates today's curve at the replay time using a fixed
                IV per leg and an ATM parity forward. IV is annualized, OI is in lakh units and spot
                change is from the open.
              </p>
              <p>
                Historical Upstox data only. Gross P&L excludes fees, slippage and taxes. No orders are
                placed.
              </p>
            </div>
          ) : (
            <>
              <p>{modal.body}</p>
              <div className="dialogActions">
                <button className="btn" onClick={() => show(null)}>
                  Cancel
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    show(null)
                    modal.action()
                  }}
                >
                  {modal.button}
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
