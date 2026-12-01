import { Router, raw } from 'express'
import { rateLimit } from 'express-rate-limit'
import { requireUser } from '../controllers/auth.js'
import * as assets from '../controllers/carAssets.js'
import { uploadVehiclePhoto } from '../middleware/vehicleImages.js'
import * as admin from '../controllers/admin.js'
import { advanceRide, decideReschedule, cancelBooking } from '../controllers/bookings.js'
import { fail, handle } from '../http.js'

export const adminRoutes = Router()
adminRoutes.use(handle(requireUser))
adminRoutes.use((request, _response, next) => request.user.isAdmin ? next() : next(Object.assign(new Error('Administrator access is required.'), { status: 403 })))
adminRoutes.get('/exports/:section', handle(admin.exportRecords))
adminRoutes.get('/overview', handle(admin.overview))
adminRoutes.get('/options', handle(admin.options))
adminRoutes.get('/records/:section', handle(admin.records))

const writes = rateLimit({ windowMs: 60000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many admin requests. Try again shortly.' } })
const save = callback => handle(async (request, response) => {
  try { await callback(request, response) }
  catch (error) {
    if (error.code === 11000) fail(409, 'This identifier is already in use.')
    throw error
  }
})
adminRoutes.post('/fleet', writes, save(admin.saveCar))
adminRoutes.put('/fleet/:id', writes, save(admin.saveCar))
adminRoutes.delete('/fleet/:id', writes, handle(admin.deleteCar))
const publicPhotos = handle(admin.scopeCarPhotos)
adminRoutes.get('/fleet/:id/assets', publicPhotos, handle(assets.listAssets))
adminRoutes.post('/fleet/:id/assets/:type', writes, publicPhotos, raw({type:'application/octet-stream',limit:'3mb'}), handle(uploadVehiclePhoto), handle(assets.uploadAsset))
adminRoutes.delete('/fleet/:id/assets/:assetId', writes, publicPhotos, handle(assets.removeAsset))
adminRoutes.post('/vendors', writes, save(admin.saveVendor))
adminRoutes.put('/vendors/:id', writes, save(admin.saveVendor))
adminRoutes.delete('/vendors/:id', writes, handle(admin.deleteVendor))
adminRoutes.patch('/records/:section/:id', writes, handle(admin.changeRecord))
const actions = { stage: advanceRide, reschedule: decideReschedule, cancel: cancelBooking }
adminRoutes.post('/bookings/:id/:action', writes, handle(async (request, response) => {
  const { action, id } = request.params
  if (!Object.hasOwn(actions, action)) fail(404, 'Booking action not found.')
  request.adminBookingOperation = true
  await admin.logAdmin(request, 'Booking request: ' + action, id)
  await actions[action](request, response)
}))

