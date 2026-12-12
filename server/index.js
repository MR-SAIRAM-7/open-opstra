import 'dotenv/config'
import express from 'express'
import mongoose from 'mongoose'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { MarketError, indices, isDate, today, expiries, replay, nextSession } from './market.js'

const app = express()
const production = process.argv.includes('--production')
const port = Number(process.env.PORT || 5173)
app.disable('x-powered-by')
app.use((req, res, next) => {
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) ||
    (req.headers.origin && new URL(req.headers.origin).host !== req.get('host'))
  )
    return res.sendStatus(403)
  next()
})
app.use(express.json({ limit: '48kb' }))

let local
async function connect() {
  let uri = process.env.MONGODB_URI
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server-core')
    const dbPath = path.resolve('.data/mongo')
    await mkdir(dbPath, { recursive: true })
    local = await MongoMemoryServer.create({
      binary: { version: '8.0.17' },
      // Journal recovery and preallocation can take longer than the 10 s default on Windows.
      instance: { dbPath, storageEngine: 'wiredTiger', ip: '127.0.0.1', launchTimeout: 60000 },
    })
    uri = local.getUri('strata')
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  console.log('Session storage connected to MongoDB')
}
connect().catch(() => console.warn('MongoDB unavailable. Set MONGODB_URI and restart to enable saving.'))
const leg = new mongoose.Schema({
  strike: { type: Number, min: 1, required: true },
  type: { type: String, enum: ['CE', 'PE'], required: true },
  side: { type: Number, enum: [-1, 1], required: true },
  lots: { type: Number, min: 1, max: 999, required: true, validate: Number.isInteger },
  at: { type: Number, required: true, min: 556, max: 930 },
  entry: { type: Number, min: 0, required: true },
  exitAt: Number,
  exit: Number,
  day: { type: String, validate: isDate },
  exitDay: { type: String, validate: isDate },
  close: { type: Number, min: 0 },
})
const Session = mongoose.model(
  'Session',
  new mongoose.Schema(
    {
      name: { type: String, trim: true, required: true, maxLength: 80 },
      symbol: { type: String, required: true, enum: Object.keys(indices) },
      day: { type: String, required: true, validate: isDate },
      expiry: { type: String, required: true, validate: isDate },
      minute: { type: Number, min: 556, max: 930, required: true, validate: Number.isInteger },
      centers: [Number],
      legs: [leg],
    },
    { timestamps: true },
  ),
)

app.get('/api/expiries', async (req, res) => {
  const { symbol } = req.query
  if (!Object.hasOwn(indices, symbol)) return res.sendStatus(400)
  res.json(await expiries(symbol))
})
app.get('/api/replay', async (req, res) => {
  const { symbol, day, expiry, center } = req.query
  res.json(await replay(symbol, day, expiry, Number(center || 0)))
})
app.get('/api/next', async (req, res) => {
  const { symbol, day, expiry } = req.query
  res.json({ day: await nextSession(symbol, day, expiry) })
})
app.get('/api/status', (req, res) =>
  res.json({ today: today(), mongo: mongoose.connection.readyState === 1 }),
)
app.use('/api/sessions', (req, res, next) => {
  if (mongoose.connection.readyState !== 1)
    return res.status(503).json({
      error: 'MongoDB is not connected. Wait for startup or set MONGODB_URI and restart the server.',
    })
  next()
})
app.get('/api/sessions', async (req, res) => res.json(await Session.find().sort('-createdAt').lean()))
app.post('/api/sessions', async (req, res) => {
  const { name, symbol, day, expiry, minute, centers, legs } = req.body
  if (
    !Array.isArray(legs) ||
    !Array.isArray(centers) ||
    !centers.every(Number.isInteger) ||
    day > expiry
  )
    return res.sendStatus(400)
  res.status(201).json(await Session.create({ name, symbol, day, expiry, minute, centers, legs }))
})
app.delete('/api/sessions/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(400)
  await Session.deleteOne({ _id: req.params.id })
  res.sendStatus(204)
})
app.use('/api', (req, res) =>
  res.status(404).json({ error: 'Unknown API route. Restart the server after updating the app.' }),
)
app.use('/api', (error, req, res, next) => {
  if (error instanceof MarketError) return res.status(422).json({ error: error.message })
  if (error instanceof mongoose.Error.ValidationError)
    return res.status(400).json({ error: 'Invalid session details.' })
  console.error(error.name)
  res.status(500).json({ error: 'Server request failed. Check the local server and try again.' })
})
const server = app.listen(port, '127.0.0.1', () => console.log('Strata • http://localhost:' + port))
if (production) {
  app.use(express.static('dist'))
  app.get(['/savedsessions', '/backtest'], (req, res) => res.sendFile(path.resolve('dist/index.html')))
} else {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true, hmr: { server } } })
  app.use(vite.middlewares)
}
async function stop() {
  await mongoose.disconnect()
  if (local) await local.stop({ doCleanup: false })
  process.exit()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
