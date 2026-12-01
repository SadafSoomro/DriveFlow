import './env.js'
import express from 'express'
import mongoose from 'mongoose'
import { fileURLToPath } from 'node:url'
import { publicPhoto } from './controllers/carAssets.js'
import { carRoutes } from './routes/cars.js'
import { vendorPortalRoutes } from './routes/vendorPortal.js'
import { vendorRoutes } from './routes/vendors.js'
import { adminRoutes } from './routes/admin.js'
import { customerRoutes } from './routes/customer.js'
import { releaseStaleReservations, stripeWebhook } from './controllers/bookings.js'
import { User, PendingSignup, Session, Booking, Document, Review } from './models/customer.js'
import { Car } from './models/car.js'
import { InspectionPhoto, RideInspection, VendorDriver, VendorMember, VendorPayout } from './models/vendorOperations.js'
import { CarAsset } from './models/carAsset.js'
import { Vendor } from './models/vendor.js'
import { appOrigin } from './config.js'
import { handle } from './http.js'

const app = express()
const dist = fileURLToPath(new URL('../frontend/dist/', import.meta.url))
const port = process.env.PORT || 3000
const serverless = process.env.VERCEL === '1'
app.disable('x-powered-by')
if (serverless || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
let databaseInitialized = false
let connectionAttempt
async function initializeDatabase() {
  if (!process.env.MONGODB_URI) return
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    await Promise.all([User, PendingSignup, Session, Booking, Document, Review, Car, CarAsset, Vendor, VendorMember, VendorDriver, VendorPayout, RideInspection, InspectionPhoto].map(model => model.init()))
    databaseInitialized = true
    console.log('MongoDB ready.')
  } catch (error) {
    await mongoose.disconnect().catch(() => {})
    console.error('MongoDB startup failed, retrying:', error.name, error.code || '')
    if (!serverless) setTimeout(initializeDatabase, 5000).unref()
  }
}
const databaseAvailable = () => databaseInitialized && mongoose.connection.readyState === 1
const databaseUnavailable = response => response.status(503).json({ error: 'Database is temporarily unavailable. Try again shortly.' })

if (serverless) {
  app.use('/api', handle(async (_request, _response, next) => {
    if (!databaseAvailable() && process.env.MONGODB_URI) {
      connectionAttempt ||= initializeDatabase().finally(() => { connectionAttempt = undefined })
      await connectionAttempt
    }
    next()
  }))
}

app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '512kb' }), (request, response, next) => databaseAvailable() ? next() : databaseUnavailable(response), handle(stripeWebhook))
app.use('/api', (request, response, next) => {
  response.set('Cache-Control', 'no-store')
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
  if (mutation && request.headers.origin && request.headers.origin !== appOrigin) {
    return response.status(403).json({ error: 'Request origin is not permitted.' })
  }
  next()
})
app.use('/api', (request, response, next) =>
  (request.method === 'PUT' && request.path.startsWith('/account/documents/')) ||
    (request.method === 'POST' && (/^\/(?:vendor|admin)\/fleet\/[^/]+\/assets\/[^/]+$/.test(request.path) || /^\/vendor\/inspection-photos\/[^/]+$/.test(request.path)))
    ? next()
    : express.json({ limit: '64kb' })(request, response, next),
)
app.use('/api', (request, response, next) => {
  const publicChat = request.method === 'POST' && request.path === '/assistant/chat' && !request.body?.bookingId
  const ready = databaseAvailable()
  if (!ready && !publicChat) return databaseUnavailable(response)
  if (publicChat) request.catalogAvailable = ready
  next()
})
app.get('/api/car-images/:id', handle(publicPhoto))
app.use('/api/cars', carRoutes)
app.use('/api/vendors', vendorRoutes)
app.use('/api/vendor', vendorPortalRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api', customerRoutes)
app.get('/api/maintenance/reconcile-reservations', handle(async (request, response) => {
  const secret = process.env.CRON_SECRET
  if (!secret || request.get('authorization') !== 'Bearer ' + secret) return response.sendStatus(401)
  await releaseStaleReservations()
  response.sendStatus(204)
}))
app.use('/api', (_request, response) => response.status(404).json({ error: 'Endpoint not found.' }))
if (!serverless) {
  app.use(express.static(dist))
  app.get('*', (_request, response) => response.sendFile('index.html', { root: dist }))
}
app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error)
  const status = error.status >= 400 && error.status < 500 ? error.status : error.status === 503 ? 503 : 500
  if (status === 500) console.error(error.name, error.code || 'UNEXPECTED')
  response.status(status).json({ error: status === 500 ? 'Request could not be completed.' : error.message, ...(status === 409 && error.blockingBookings ? { blockingBookings: error.blockingBookings } : {}) })
})
export default app

if (!serverless) {
  app.listen(port, () => console.log('DriveFlow listening on http://localhost:' + port))
  initializeDatabase()
  let reconciling = false
  setInterval(async () => {
    if (reconciling || !databaseAvailable()) return
    reconciling = true
    try { await releaseStaleReservations() }
    catch (error) { console.error('Stripe reservation reconciliation failed', error.name) }
    finally { reconciling = false }
  }, 120000).unref()
}
