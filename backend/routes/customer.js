import express from 'express'
import { rateLimit } from 'express-rate-limit'
import * as account from '../controllers/account.js'
import { rewards } from '../controllers/rewards.js'
import * as collaboration from '../controllers/rideCollaboration.js'
import * as calls from '../controllers/bookingCalls.js'
import * as vendorOps from '../controllers/vendorOperations.js'
import * as assistant from '../controllers/assistant.js'
import * as auth from '../controllers/auth.js'
import * as bookings from '../controllers/bookings.js'
import * as customer from '../controllers/customer.js'
import { resendVerification, verifyEmail } from '../controllers/emailVerification.js'
import { fail, handle } from '../http.js'

const router = express.Router()
const protectedRoute = handle(auth.requireUser)
const customerCheckout = handle((request, _response, next) => {
  if (auth.vendorAccess(request.user)) fail(403, 'Please log in as a user to book a ride.')
  next()
})
const limit = max => rateLimit({ windowMs: 600000, limit: max, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests. Please try later.' } })
const authLimit = limit(30)
router.get('/auth/session', handle(auth.session))
router.post('/auth/signup', authLimit, handle(auth.signup))
router.post('/auth/login', authLimit, handle(auth.login))
router.post('/auth/forgot-password', limit(10), handle(auth.forgotPassword))
router.post('/auth/reset-password', authLimit, handle(auth.resetPassword))
router.post('/auth/verify-email', authLimit, handle(verifyEmail))
router.post('/auth/resend-code', authLimit, handle(resendVerification))
router.post('/auth/logout', handle(auth.logout))
router.get('/auth/google', authLimit, handle(auth.googleStart))
router.get('/auth/google/callback', authLimit, handle(auth.googleCallback))
router.patch('/account/password', authLimit, protectedRoute, handle(auth.updatePassword))
router.patch('/account/profile', protectedRoute, handle(customer.updateProfile))
router.put('/account/favorites/:id', protectedRoute, handle(customer.saveFavorite))
router.get('/account/documents', protectedRoute, handle(customer.listDocuments))
router.put('/account/documents/:kind', protectedRoute, limit(30), express.json({ limit: '4300kb' }), handle(account.accountWrite(customer.uploadDocument)))
router.delete('/account', authLimit, protectedRoute, handle(account.deleteAccount))
router.delete('/account/documents/:kind', protectedRoute, handle(account.accountWrite(account.removeDocument)))
router.get('/account/rewards', protectedRoute, handle(rewards))
router.get('/account/refunds', protectedRoute, handle(account.refundHistory))
router.get('/account/issues', protectedRoute, handle(account.issues))
router.get('/bookings/:id/invoice', protectedRoute, handle(account.downloadInvoice))
router.post('/bookings/:id/issues', protectedRoute, limit(10), handle(account.accountWrite(account.reportIssue)))
router.post('/assistant/travel', limit(20), handle(assistant.travelAdvice))
router.post('/assistant/chat', limit(20), handle(async (request, response) => {
  if (request.body?.bookingId) await auth.readUser(request)
  await assistant.chat(request, response)
}))
router.get('/assistant/recommendations', protectedRoute, handle(assistant.recommendationHistory))
router.get('/capabilities', handle(customer.capabilities))
router.get('/bookings', protectedRoute, handle(bookings.listBookings))
router.get('/vendor-bookings', protectedRoute, handle(bookings.listVendorBookings))
router.post('/vendor-bookings/:id/confirm', protectedRoute, limit(30), handle(bookings.confirmVendorBooking))
router.post('/vendor-bookings/:id/ride-stage', protectedRoute, limit(30), handle(bookings.advanceRide))
router.post('/vendor-bookings/:id/reschedule', protectedRoute, limit(20), handle(bookings.decideReschedule))
router.post('/bookings/checkout', protectedRoute, customerCheckout, limit(20), handle(account.accountWrite(bookings.beginCheckout)))
router.post('/bookings/:id/replacement/decision', protectedRoute, limit(20), handle(collaboration.decideReplacement))
router.post('/bookings/:id/trip-change', protectedRoute, limit(20), handle(collaboration.requestTripChange))
router.post('/bookings/:id/quotes/:kind', protectedRoute, limit(20), handle(collaboration.decideQuote))
router.get('/bookings/:id/call', protectedRoute, handle(calls.readCall))
router.post('/bookings/:id/call', protectedRoute, limit(40), handle(calls.writeCall))
router.get('/bookings/:id/messages', protectedRoute, handle(vendorOps.messages))
router.post('/bookings/:id/messages', protectedRoute, limit(25), handle(vendorOps.sendMessage))
router.get('/bookings/:id', protectedRoute, handle(bookings.getBooking))
router.post('/bookings/:id/checkout', protectedRoute, customerCheckout, limit(20), handle(account.accountWrite(bookings.resumeCheckout)))
router.post('/bookings/:id/cancel', protectedRoute, limit(20), handle(account.accountWrite(bookings.cancelBooking)))
router.post('/bookings/:id/reschedule', protectedRoute, limit(10), handle(bookings.requestReschedule))
router.post('/bookings/:id/extension', protectedRoute, limit(10), handle(account.accountWrite(customer.requestExtension)))
router.get('/reviews', handle(customer.listReviews))
router.get('/account/reviews', protectedRoute, handle(customer.myReviews))
router.put('/account/reviews/:id', protectedRoute, handle(account.accountWrite(customer.saveReview)))
router.post('/contact', limit(10), handle(customer.contact))

export { router as customerRoutes }
