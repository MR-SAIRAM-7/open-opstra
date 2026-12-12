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
import { TradeLog, RollForm } from './Analysis.jsx'
import HistoryPicker from './HistoryPicker.jsx'
import logo from './strata.svg'
import './replay.css'
import Chart from './Chart.jsx'
import Backtest from './Backtest.jsx'
import { Chain, Positions } from './Tables.jsx'
import { snapshot, positions, portfolio, strategy, trade, carry, indices, date, time } from './engine.js'

const initial = { symbol: 'NIFTY', day: '2026-12-04', expiry: '2026-12-08', minute: 720 }
async function request(path, options) {
  const res = await fetch('/api/' + path, { signal: AbortSignal.timeout(120000), ...options })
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
    if (holding && d <= expiry && !data.example) travel(d)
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
            min="2022-01-01"
            max={new Date(Date.now() + 19800000 - 86400000).toISOString().slice(0, 10)}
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
            onChange={(e) => choose({ symbol, day, expiry: e.target.value, mode: data.mode })}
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
        {data.mode === 'daily' ? (
          <div className="dailyTransport">
            <button
              className="play"
              title={playing ? 'Pause' : 'Play daily closes'}
              disabled={day >= expiry}
              onClick={() => setPlaying(!playing)}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <strong>NSE daily close</strong>
            <span>15:30 IST · One step per session</span>
          </div>
        ) : (
          <>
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
              <select
                aria-label="Replay interval"
                value={step}
                onChange={(e) => setStep(+e.target.value)}
              >
                {[1, 5, 10, 15, 30, 60].map((v) => (
                  <option value={v} key={v}>
                    {v} min
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <div className="sessions">
          <button
            className="icon"
            title={'Previous session' + (holding ? ', later trades turn pending' : '')}
            aria-label="Previous session"
            disabled={day <= '2022-01-03'}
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
    request('sessions?summary=1').then(
      (list) => {
        if (active) {
          setSessions(list)
          setHasMore(list.length === 50)
        }
      },
      (e) => {
        if (active) setFailure(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [retry])

  async function moreSaved() {
    try {
      const next = await request('sessions?summary=1&before=' + sessions.at(-1)._id)
      setSessions([...sessions, ...next])
      setHasMore(next.length === 50)
    } catch (e) {
      setFailure(e.message)
    }
  }
  const [hasMore, setHasMore] = useState(false)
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
              <button className="sessionLink" onClick={() => choose({ sessionId: s._id })}>
                <span>
                  <strong>{s.name === sessionName(s, s.minute) ? indices[s.symbol] : s.name}</strong>
                  <small>
                    {s.name !== sessionName(s, s.minute) && indices[s.symbol] + ' · '}
                    {date(s.day)} · {s.mode === 'daily' ? 'NSE close' : time(s.minute) + ' IST'}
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
      {hasMore && sessions?.length > 0 && (
        <button className="btn" onClick={moreSaved}>
          Load older sessions
        </button>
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
  const [undo, setUndo] = useState([])
  const [speed, setSpeed] = useState(1)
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
      if (
        data.day < data.expiry &&
        (data.mode === 'daily' || legs.some((l) => l.exitAt == null || l.exitDay > data.day))
      ) {
        const timer = setTimeout(() => travel(1, true), 1000 / speed)
        return () => clearTimeout(timer)
      } else setPlaying(false)
      return
    }
    const t = setTimeout(() => setMinute((m) => Math.min(end, m + step)), 1000 / speed)
    return () => clearTimeout(t)
  }, [playing, minute, end, step, speed, data])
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
    setBusy('Loading historical prices…')
    try {
      if (query.sessionId) query = await request('sessions/' + query.sessionId)
      const { symbol, day, legs: stored } = query
      const centers = [...(query.centers || [])]
      let mode = query.mode || (stored || example ? 'minute' : 'auto')
      const discover = () =>
        request('expiries?' + new URLSearchParams({ symbol, day, mode })).catch((e) => ({
          list: [],
          warning: e.message,
        }))
      let listPromise = discover()
      let expiry = query.expiry || (await listPromise).list.find((d) => d >= day)
      if (!expiry) throw Error((await listPromise).warning || 'No available expiry for this day.')
      if (mode === 'auto') mode = (await listPromise).mode || 'minute'
      const fetchDay = () => request('replay?' + new URLSearchParams({ symbol, day, expiry, mode }))
      let d
      try {
        d = await fetchDay()
      } catch (e) {
        if (
          query.expiry ||
          query.mode === 'minute' ||
          mode !== 'minute' ||
          symbol === 'SENSEX' ||
          !/No option trades|No Upstox contracts|limit reached|Upstox token|Upstox Plus/i.test(e.message)
        )
          throw e
        mode = 'daily'
        listPromise = discover()
        expiry = (await listPromise).list[0]
        if (!expiry) throw e
        d = await fetchDay()
        setNotice('Minute data unavailable · Showing NSE closes')
      }
      for (const center of centers)
        merge(d, await request('replay?' + new URLSearchParams({ symbol, day, expiry, center, mode })))
      // Open legs from earlier sessions may sit outside today's strike window.
      for (const l of stored || []) {
        const done = l.exitAt != null && (l.exitDay ?? day) < day
        const later = (l.day ?? day) > day
        if (done || later || d.chain[l.strike + l.type]) continue
        merge(
          d,
          await request(
            'replay?' + new URLSearchParams({ symbol, day, expiry, mode, center: l.strike }),
          ),
        )
        centers.push(l.strike)
      }
      if (loadId.current !== id) return
      if (query.carried && data.lot !== d.lot)
        throw Error(
          'The historical lot size changed. Start a new replay to keep the original quantities intact.',
        )
      let sample = []
      if (example && d.mode === 'minute') {
        try {
          sample = strategy(d, 570, 'Iron condor', 25700)
        } catch {
          setNotice('Loaded an empty replay')
        }
      }
      setUndo([])
      setData({ ...d, centers, example })
      setMinute(Math.min(d.spot.at(-1)[0], Math.max(query.minute ?? 0, d.spot[0][0])))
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
    const { symbol, expiry, mode } = data
    setPlaying(false)
    let day = target
    if (typeof target === 'number') {
      setBusy(target > 0 ? 'Finding the next session…' : 'Finding the previous session…')
      try {
        const route = target > 0 ? 'next?' : 'previous?'
        day = (await request(route + new URLSearchParams({ symbol, day: data.day, expiry, mode }))).day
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
    const ok = await load({ symbol, day, expiry, mode, legs: carry(data, legs), carried: true })
    if (!ok) return
    if (resume) setPlaying(true)
    if (!held) return
    const before = legs.filter((l) => (l.day ?? data.day) < day).length,
      after = legs.filter((l) => (l.day ?? data.day) > day).length
    const parts = []
    if (before)
      parts.push((before === 1 ? '1 position' : before + ' positions') + ' carried to ' + date(day))
    if (after) parts.push((after === 1 ? '1 later trade' : after + ' later trades') + ' pending')
    setNotice(parts.join(', ') || 'Moved to ' + date(day))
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
      const { symbol, day, expiry, mode } = data
      const d = { ...data, centers: [...data.centers, center] }
      merge(d, await request('replay?' + new URLSearchParams({ symbol, day, expiry, center, mode })))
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
      if (updated.length > 200) throw Error('This replay supports up to 200 legs.')
      if (data.example) setData({ ...data, example: false })
      setUndo((prev) => [...prev.slice(-19), legs])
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
        body: JSON.stringify({ name, day, expiry, symbol, centers, minute, legs, mode: data.mode }),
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
            <img src={logo} alt="Strata" />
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
                  : 'Historical index data from Upstox and option prices from Upstox or NSE'
              }
            >
              <History />
              {testing
                ? 'Upstox + NSE'
                : data?.mode === 'daily'
                  ? 'NSE closes'
                  : data?.mode === 'local'
                    ? 'Imported minutes'
                    : 'Upstox history'}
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
              <span className="tag">{data?.mode === 'daily' ? 'Daily replay' : 'Minute replay'}</span>
              <div className="spacer" />
              <button className="btn" title="Browse historical sessions" onClick={() => show('history')}>
                <History />
                History
              </button>
              <button
                className="btn"
                disabled={!data}
                onClick={() =>
                  confirmAction(
                    'Reset replay?',
                    'Remove all simulated trades and return to the first minute of this session.',
                    'Reset',
                    () => {
                      setUndo([])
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
                  {...{
                    data,
                    minute,
                    seek,
                    playing,
                    setPlaying,
                    step,
                    setStep,
                    options,
                    choose,
                    travel,
                  }}
                  holding={legs.length > 0}
                />
                <div className="replayTools">
                  <span>
                    {data.mode === 'daily'
                      ? 'NSE close'
                      : data.mode === 'local'
                        ? 'Imported · 1 min'
                        : '1 min candles'}
                  </span>
                  <span>{data.lot} units / lot</span>
                  <span>
                    {Math.round((Date.parse(data.expiry) - Date.parse(data.day)) / 86400000)} DTE
                  </span>
                  <div className="spacer" />
                  <label>
                    Speed{' '}
                    <select
                      aria-label="Playback speed"
                      value={speed}
                      onChange={(e) => setSpeed(+e.target.value)}
                    >
                      {[0.5, 1, 2, 4].map((v) => (
                        <option key={v} value={v}>
                          {v}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={!undo.length}
                    onClick={() => {
                      setPlaying(false)
                      setLegs(undo.at(-1))
                      setUndo(undo.slice(0, -1))
                      dirty.current = true
                    }}
                  >
                    Undo
                  </button>
                  <button
                    disabled={!book.live.length}
                    onClick={() =>
                      edit(() => {
                        if (book.live.some((l) => l.stale))
                          throw Error('Exit all needs a fresh quote for every open leg.')
                        return legs.map((l, i) =>
                          rows[i].pending || rows[i].closed
                            ? l
                            : { ...l, exitAt: minute, exitDay: data.day, exit: rows[i].mark },
                        )
                      })
                    }
                  >
                    Exit all
                  </button>
                </div>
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
                    roll={(i) => show({ title: 'Adjust position', index: i })}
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
                <TradeLog {...{ data, minute, rows, book }} />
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
          title={
            modal.title ||
            { history: 'Replay history', save: 'Save session', help: 'Simulator guide' }[modal]
          }
        >
          {warning}
          {modal.index != null ? (
            <RollForm
              {...{ data, minute, legs }}
              index={modal.index}
              apply={(next) => {
                show(null)
                edit(() => next)
              }}
            />
          ) : modal === 'history' ? (
            <HistoryPicker {...{ data, request, choose }} />
          ) : modal === 'save' ? (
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
                Use History to browse trading days from January 2022. Best available looks for imported
                minutes, then Upstox minutes or NSE closes. Daily replay advances one session per step
                and trades only at the reported close. The displayed index uses its last regular-session
                minute.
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
                past 15:30 with open positions moves on by itself, and picking any date up to expiry
                keeps your positions the same way.
              </p>
              <h3>Read the chart</h3>
              <p>
                Expiry uses intrinsic value. T+0 estimates today's curve at the replay time using a fixed
                IV per leg and an ATM parity forward. IV is annualized, OI is in lakh units and spot
                change is from the open.
              </p>
              <p>
                Upstox and NSE history for private simulation. Gross P&L excludes fees, slippage and
                taxes. No orders are placed.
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
