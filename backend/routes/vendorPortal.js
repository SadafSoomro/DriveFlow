import * as calls from '../controllers/bookingCalls.js'
﻿import { Router, raw } from 'express'
import { rateLimit } from 'express-rate-limit'
import { handle } from '../http.js'
import { requireUser } from '../controllers/auth.js'
import { uploadVehiclePhoto } from '../middleware/vehicleImages.js'
import * as assets from '../controllers/carAssets.js'
import { vendorPermission } from '../controllers/vendorPermissions.js'
import * as collaboration from '../controllers/rideCollaboration.js'
import * as ops from '../controllers/vendorOperations.js'
import * as portal from '../controllers/vendorPortal.js'

export const vendorPortalRoutes = Router()
vendorPortalRoutes.use(handle(requireUser), handle(portal.requireVendor))
const writes = rateLimit({ windowMs: 60000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false })
const role = required => (request, _response, next) => {
  try { vendorPermission(request.user, required); next() } catch (error) { next(error) }
}
const owner = role()
const dispatch = role('dispatcher')
const fleetRole = role('fleet')
vendorPortalRoutes.get('/drivers', dispatch, handle(ops.drivers))
vendorPortalRoutes.post('/drivers', dispatch, writes, handle(ops.saveDriver))
vendorPortalRoutes.put('/drivers/:id', dispatch, writes, handle(ops.saveDriver))
vendorPortalRoutes.get('/team', owner, handle(ops.team))
vendorPortalRoutes.post('/team', owner, writes, handle(ops.saveMember))
vendorPortalRoutes.delete('/team/:id', owner, writes, handle(ops.removeMember))
vendorPortalRoutes.get('/alerts', dispatch, handle(ops.alerts))
vendorPortalRoutes.get('/payouts', owner, handle(ops.payouts))
vendorPortalRoutes.post('/payouts', owner, writes, handle(ops.requestPayout))
vendorPortalRoutes.get('/bookings/:id', dispatch, handle(ops.bookingDetail))
vendorPortalRoutes.post('/bookings/:id/decline', dispatch, writes, handle(ops.decline))
vendorPortalRoutes.get('/bookings/:id/replacement', dispatch, handle(ops.replacementOptions))
vendorPortalRoutes.put('/bookings/:id/replacement', dispatch, writes, handle(collaboration.proposeReplacement))
vendorPortalRoutes.post('/bookings/:id/replacement/withdraw', dispatch, writes, handle(collaboration.withdrawReplacement))
vendorPortalRoutes.put('/bookings/:id/special-request', dispatch, writes, handle(collaboration.specialRequestDecision))
vendorPortalRoutes.put('/bookings/:id/pickup', dispatch, writes, handle(collaboration.pickupUpdate))
vendorPortalRoutes.put('/bookings/:id/trip-change', dispatch, writes, handle(collaboration.quoteTrip))
vendorPortalRoutes.post('/bookings/:id/extras/paid', dispatch, writes, handle(collaboration.recordExtrasPaid))
vendorPortalRoutes.get('/complaints', dispatch, handle(collaboration.complaints))
vendorPortalRoutes.put('/complaints/:id', dispatch, writes, handle(collaboration.replyComplaint))
vendorPortalRoutes.get('/bookings/:id/call', dispatch, handle(calls.readCall))
vendorPortalRoutes.post('/bookings/:id/call', dispatch, writes, handle(calls.writeCall))
vendorPortalRoutes.get('/bookings/:id/messages', dispatch, handle(ops.messages))
vendorPortalRoutes.post('/bookings/:id/messages', dispatch, writes, handle(ops.sendMessage))
vendorPortalRoutes.get('/bookings/:id/inspections', dispatch, handle(ops.inspections))
vendorPortalRoutes.put('/bookings/:id/inspections/:phase', dispatch, writes, handle(ops.saveInspection))
vendorPortalRoutes.post('/inspection-photos/:inspectionId', dispatch, writes, raw({type:'application/octet-stream',limit:'3mb'}), handle(ops.uploadInspectionPhoto))
vendorPortalRoutes.get('/inspection-photos/:inspectionId/:photoId', dispatch, handle(ops.inspectionPhoto))
vendorPortalRoutes.get('/reviews', dispatch, handle(portal.reviews))
vendorPortalRoutes.get('/overview', handle(portal.overview))
vendorPortalRoutes.get('/revenue', owner, handle(portal.revenue))
vendorPortalRoutes.get('/fleet/:id/insights', fleetRole, handle(portal.carInsights))
vendorPortalRoutes.post('/fleet/:id/maintenance', writes, fleetRole, handle(portal.addMaintenance))
vendorPortalRoutes.delete('/fleet/:id/maintenance/:entryId', writes, fleetRole, handle(portal.deleteMaintenance))
vendorPortalRoutes.get('/fleet', fleetRole, handle(portal.fleet))
vendorPortalRoutes.post('/fleet', writes, fleetRole, handle(portal.saveCar))
vendorPortalRoutes.put('/fleet/:id', writes, fleetRole, handle(portal.saveCar))
vendorPortalRoutes.patch('/fleet/:id', writes, fleetRole, handle(portal.setCarVisibility))
vendorPortalRoutes.delete('/fleet/:id', writes, fleetRole, handle(portal.deleteCar))
vendorPortalRoutes.get('/fleet/:id/assets', fleetRole, handle(assets.listAssets))
vendorPortalRoutes.post('/fleet/:id/assets/:type', writes, raw({ type: 'application/octet-stream', limit: '3mb' }), fleetRole, handle(uploadVehiclePhoto), handle(assets.uploadAsset))
vendorPortalRoutes.get('/fleet/:id/registration/:assetId', fleetRole, handle(assets.downloadRegistration))
vendorPortalRoutes.delete('/fleet/:id/assets/:assetId', writes, fleetRole, handle(assets.removeAsset))
vendorPortalRoutes.get('/availability', fleetRole, handle(portal.findSchedule))
vendorPortalRoutes.post('/availability/:id', writes, fleetRole, handle(portal.blockCar))
vendorPortalRoutes.delete('/availability/:id/:blockId', writes, fleetRole, handle(portal.unblockCar))
vendorPortalRoutes.put('/profile', writes, owner, handle(portal.saveProfile))
vendorPortalRoutes.get('/history', owner, handle(portal.history))
vendorPortalRoutes.get('/inquiries', dispatch, handle(portal.inquiries))
vendorPortalRoutes.patch('/inquiries/:id', writes, dispatch, handle(portal.updateInquiry))


vendorPortalRoutes.get('/exports/:section', owner, handle(ops.exportRecords))
