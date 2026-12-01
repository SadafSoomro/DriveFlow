import Stripe from 'stripe'
import { isValidObjectId } from 'mongoose'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { Booking, Document } from '../models/customer.js'
import { Car } from '../models/car.js'
import { Vendor } from '../models/vendor.js'
import { appOrigin, documentKey, stripeReady, stripeWebhookReady, stripeEmbeddedReady } from '../config.js'
import { fail } from '../http.js'
import { reserveDriverSlot } from './vendorDrivers.js'
import { vendorPermission } from './vendorPermissions.js'
import { vendorAccess } from './auth.js'
import { cities } from '../../shared/data.js'
import { applyTripDiscount, rentalAreas, rentalDays, rentalLocation, rentalTimestamp, tripFare } from '../../shared/rental.js'
import { rewardAccount } from './rewards.js'

const stripe = stripeReady ? new Stripe(process.env.STRIPE_SECRET_KEY) : null
export const requiredDocuments = ['cnic-front', 'cnic-back']
const currency = 'pkr'
const rideStages = ['confirmed', 'en_route', 'arrived', 'otp_verified', 'in_progress', 'completed', 'settled']
const rescheduleNotice = 30 * 60000

function canReschedule(booking, now = Date.now()) {
  return ['Awaiting vendor', 'Confirmed'].includes(booking.status) && (!booking.rideStage || booking.rideStage === 'confirmed') && rentalTimestamp(booking.start, booking.startTime) - now >= rescheduleNotice
}

function rideCode(booking) {
  return String(createHmac('sha256', documentKey).update('ride-start:' + booking._id).digest().readUInt32BE() % 1000000).padStart(6, '0')
}

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Select valid rental dates.')
  const result = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(+result) || result.toISOString().slice(0, 10) !== value) fail(400, 'Select valid rental dates.')
  return result
}

function rentalStatus(booking) {
  if (booking.status !== 'Confirmed') return booking.status
  if (booking.rideStage) {
    if (['completed', 'settled'].includes(booking.rideStage)) return 'Completed'
    return ['en_route', 'arrived', 'otp_verified', 'in_progress'].includes(booking.rideStage) ? 'Active' : 'Confirmed'
  }
  const now = Date.now()
  if (rentalTimestamp(booking.end, booking.endTime || '10:00') <= now) return 'Completed'
  return rentalTimestamp(booking.start, booking.startTime || '10:00') <= now ? 'Active' : 'Confirmed'
}

function checkoutAbandoned(booking, now = Date.now()) {
  const deadline = booking.checkoutExpiresAt?.getTime() ?? (booking.createdAt?.getTime() + 3600000)
  return !booking.stripeSession && !booking.paymentIntent && !booking.paidAt && deadline <= now
}

function confirmedCancellationAllowed(booking, now = Date.now()) {
  if (booking.rideStage && booking.rideStage !== 'confirmed') return false
  const pickup = rentalTimestamp(booking.start, booking.startTime || '10:00')
  const end = rentalTimestamp(booking.end, booking.endTime || '10:00')
  return pickup > now || (booking.rideStage === 'confirmed' && end <= now)
}

function canCancelBooking(booking) {
  const onArrival = booking.paymentMethod === 'arrival'
  if (booking.status === 'Payment pending') return onArrival || checkoutAbandoned(booking) || Boolean(stripe && booking.stripeSession)
  if (!onArrival && !stripe) return false
  if (booking.status === 'Awaiting vendor') return true
  return booking.status === 'Confirmed' && confirmedCancellationAllowed(booking)
}

export function publicBooking(booking, { customer = false } = {}) {
  const paymentMethod = booking.paymentMethod || 'card'
  const paymentStatus = booking.status === 'Canceled' ? 'Canceled' : booking.paidAt ? 'Paid' : 'Payment pending'
  const progress = rentalStatus(booking)
  const timelineStep = booking.ratedAt ? 10 : booking.rideStage ? rideStages.indexOf(booking.rideStage) + 3 : progress === 'Completed' ? 8 : progress === 'Active' ? 7 : booking.status === 'Confirmed' ? 3 : booking.status === 'Awaiting vendor' ? 2 : 1
  return {
    id: String(booking._id), car: booking.car, pickup: booking.pickup, dropoff: booking.dropoff,
    pickupArea: booking.pickupArea, dropoffArea: booking.dropoffArea,
    start: booking.start, end: booking.end, startTime: booking.startTime, endTime: booking.endTime, mode: booking.mode, driverCharge: booking.driverCharge,
    days: booking.days, fee: booking.fee, amount: booking.amount,
    status: rentalStatus(booking), bookingStatus: booking.status, paymentStatus, paidAt: booking.paidAt, vendorConfirmedAt: booking.vendorConfirmedAt,
    fare: booking.fare, coupon: booking.coupon, driver: booking.status === 'Confirmed' ? booking.driver : undefined,
    paymentMethod,
    replacement: booking.replacement, specialDecision: booking.specialDecision, pickupUpdate: booking.pickupUpdate, tripChange: booking.tripChange,
    approvedChanges: booking.approvedChanges, changePaymentAt: booking.changePaymentAt,
    specialRequests: booking.specialRequests, rideStage: booking.rideStage, timelineStep, ratedAt: booking.ratedAt,
    reschedule: booking.reschedule?.status ? booking.reschedule : undefined,
    canReschedule: canReschedule(booking) && booking.reschedule?.status !== 'requested',
    pickupCode: customer && booking.status === 'Confirmed' && booking.rideStage === 'arrived' && documentKey ? rideCode(booking) : undefined,
    canCancel: canCancelBooking(booking),
    lastVendorMessageAt: booking.messages?.findLast(item => ['vendor','system'].includes(item.sender))?.at,
    cancellationReason: booking.cancellationReason, refundStatus: booking.refundStatus, refundAmount: booking.refundAmount,
    canRetryRefund: stripeReady && booking.status === 'Canceled' && booking.refundStatus === 'requested' && !booking.refundId,
  }
}

async function cancel(booking) {
  const canceled = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'Payment pending' }, { $set: { status: 'Canceled', canceledAt: new Date() } }, { new: true },
  )
  if (canceled || booking.status === 'Canceled') {
    await Car.updateOne({ id: booking.car.id }, { $pull: { reservations: { booking: booking._id } } })
  }
}

async function applyStripeSession(session) {
  if (session.livemode === true) return
  const id = session.metadata?.bookingId
  if (!isValidObjectId(id)) return
  const booking = await Booking.findById(id)
  if (!booking || booking.paymentMethod === 'arrival' || session.client_reference_id !== String(booking._id) ||
      session.currency !== currency || session.amount_total !== booking.amount * 100 ||
      (booking.stripeSession && booking.stripeSession !== session.id)) return
  if (session.payment_status === 'paid' && session.status === 'complete') {
    await Booking.updateOne({ _id: booking._id, status: 'Payment pending' }, {
      $set: { stripeSession: session.id, status: 'Awaiting vendor', paidAt: new Date(), paymentIntent: session.payment_intent },
    })
  } else if (session.status === 'expired') {
    await cancel(booking)
  }
}

export async function releaseStaleReservations(carId) {
  const filter = carId ? { 'car.id': carId } : {}
  if (!stripe) filter.stripeSession = null
  const stale = await Booking.find({ ...filter, status: 'Payment pending', checkoutExpiresAt: { $lte: new Date() } })
    .sort({ checkoutExpiresAt: 1 }).limit(50)
    .select('car status stripeSession')
  for (const booking of stale) {
    if (booking.stripeSession) await applyStripeSession(await stripe.checkout.sessions.retrieve(booking.stripeSession))
    else await cancel(booking)
  }
  if (!carId && stripe) {
    const pendingRefunds = await Booking.find({ status: 'Canceled', refundStatus: 'requested', refundId: null }).limit(30)
    for (const booking of pendingRefunds) await refundCancellation(booking)
  }
}

function checkoutDetails(session) {
  if (session.ui_mode === 'embedded_page' || session.ui_mode === 'embedded') {
    if (!stripeEmbeddedReady || !session.client_secret) fail(503, 'Card checkout is unavailable.')
    return { clientSecret: session.client_secret, publishableKey: process.env.STRIPE_PUBLISHABLE_KEY }
  }
  return { url: session.url }
}

async function checkoutSession(booking, user) {
  if (booking.status !== 'Payment pending') fail(409, 'This booking is no longer awaiting payment.')
  if (booking.stripeSession) {
    const session = await stripe.checkout.sessions.retrieve(booking.stripeSession)
    if (session.status !== 'open') {
      await applyStripeSession(session)
      fail(409, 'This Stripe checkout has already closed. Check your booking history.')
    }
    return checkoutDetails(session)
  }
  if (booking.checkoutExpiresAt.getTime() < Date.now() + 31 * 60000) {
    fail(409, 'This checkout expired. Start a new booking.')
  }
  const id = String(booking._id)
  const returnUrl = appOrigin + '/booking-result/' + id
  const presentation = booking.checkoutPresentation === 'embedded'
    ? { ui_mode: 'embedded_page', return_url: returnUrl, redirect_on_completion: 'always' }
    : { success_url: returnUrl, cancel_url: returnUrl }
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    adaptive_pricing: { enabled: false },
    allowed_payment_method_types: ['card'],
    customer_email: user.email,
    line_items: [{
      quantity: 1,
      price_data: { currency, unit_amount: booking.amount * 100, product_data: {
        name: booking.car.name + ' · ' + (booking.pickup === booking.dropoff ? 'Within City' : 'City to City'),
        description: rentalLocation(booking.pickup, booking.pickupArea) + ' to ' + rentalLocation(booking.dropoff, booking.dropoffArea) + ' · Service fee included',
      } },
    }],
    metadata: { bookingId: id },
    client_reference_id: id,
    expires_at: Math.floor(booking.checkoutExpiresAt.getTime() / 1000),
    ...presentation,
  }, { idempotencyKey: 'driveflow-booking-' + id })
  await Booking.updateOne({ _id: booking._id, status: 'Payment pending' }, { $set: { stripeSession: session.id } })
  return checkoutDetails(session)
}

export async function beginCheckout(request, response) {
  const { paymentMethod = 'card', checkoutPresentation = 'hosted' } = request.body
  if (!['card', 'arrival'].includes(paymentMethod)) fail(400, 'Choose a valid payment method.')
  if (paymentMethod === 'card' && !stripeReady) fail(503, 'Card payment is unavailable. You can pay on arrival.')
  if (!['hosted', 'embedded'].includes(checkoutPresentation)) fail(400, 'Invalid checkout presentation.')
  if (paymentMethod === 'card' && checkoutPresentation === 'embedded' && !stripeEmbeddedReady) fail(503, 'Card checkout is unavailable. You can pay on arrival.')
  const { carId, pickup, dropoff, pickupArea, dropoffArea, start, end, startTime, endTime, mode, requestId } = request.body
  const specialRequests = request.body.specialRequests ?? ''
  if (typeof specialRequests !== 'string' || specialRequests.trim().length > 500) fail(400, 'Special requests must be 500 characters or fewer.')
  const couponInput = request.body.coupon ?? ''
  if (typeof couponInput !== 'string' || couponInput.length > 20) fail(400, 'Enter a valid coupon code.')
  const couponCode = couponInput.trim().toUpperCase()
  if (typeof carId !== 'string' || !cities.includes(pickup) || !cities.includes(dropoff) ||
      typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestId)) fail(400, 'Enter valid rental details.')
  if (!rentalAreas[pickup]?.includes(pickupArea) || !rentalAreas[dropoff]?.includes(dropoffArea)) fail(400, 'Select valid pickup and drop-off areas.')
  if (pickup === dropoff && pickupArea === dropoffArea) fail(400, 'Choose a different drop-off area for a within-city trip.')
  date(start)
  date(end)
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (typeof startTime !== 'string' || typeof endTime !== 'string' || !timePattern.test(startTime) || !timePattern.test(endTime) || mode !== 'With Driver') fail(400, 'Select valid rental times and driving option.')
  const days = rentalDays(start, startTime, end, endTime)
  if (rentalTimestamp(start, startTime) <= Date.now() || days < 1 || days > 90) fail(400, 'Choose a rental of 1 to 90 days starting today or later.')
  const user = request.user
  const car = await Car.findOne({ id: carId, archivedAt: null }, { __v: 0, reservations: 0 }).lean()
  if (!car) fail(404, 'This car is unavailable.')
  const tripType = pickup === dropoff ? 'within' : 'between'
  if ((car.tripTypes && !car.tripTypes.includes(tripType)) || !car.vendor || !(await Vendor.exists({ slug: car.vendor, archivedAt: null, tripTypes: tripType }))) fail(409, 'No vendor is available for the selected trip type on this car.')
  if (tripType === 'between') {
    const count = await Document.countDocuments({ user: user._id, kind: { $in: requiredDocuments } })
    if (count !== requiredDocuments.length) fail(400, 'Upload the front and back of your CNIC for a city-to-city trip.')
  }
  const { _id, driver, ...vehicle } = car
  if (!(vehicle.driverDailyRate > 0)) fail(409, 'A driver is unavailable for this car.')
  if (!driver?.id || !driver.name) fail(409, 'No driver is assigned to this car.')
  const coupon = couponCode ? (await rewardAccount(user._id)).coupons.find(option => option.code === couponCode && option.available) : null
  if (couponCode && !coupon) fail(400, 'This coupon is unavailable for your account.')
  const fare = applyTripDiscount(tripFare({ pickup, dropoff, pickupArea, dropoffArea, car: vehicle, days, start, end, startTime, endTime }), coupon)
  const { amount, driver: driverCharge, fee } = fare
  if (!Number.isSafeInteger(amount) || amount < 1) fail(409, 'This car has an invalid rental rate.')
  await releaseStaleReservations(carId)
  const identity = { user: user._id, requestId }
  let booking
  try {
    booking = await Booking.db.transaction(async session => {
      const vendor = await Vendor.updateOne({ slug: car.vendor, archivedAt: null, tripTypes: tripType }, { $inc: { bookingRevision: 1 } }, { session, timestamps: false })
      if (!vendor.matchedCount) fail(409, 'No vendor is available for the selected trip type on this car.')
      return Booking.findOneAndUpdate(identity, { $setOnInsert: {
      ...identity, car: vehicle, pickup, dropoff, pickupArea, dropoffArea, start, end, startTime, endTime, mode, driverCharge, days, fee, amount, fare, driver, paymentMethod, checkoutPresentation, specialRequests: specialRequests.trim(), coupon: couponCode,
      checkoutExpiresAt: new Date(Date.now() + 60 * 60000),
      } }, { upsert: true, new: true, session })
    })
  } catch (error) {
    if (error.code !== 11000) throw error
    booking = await Booking.findOne(identity)
  }
  if ((booking.coupon || '') !== couponCode || (booking.specialRequests || '') !== specialRequests.trim() || (booking.paymentMethod || 'card') !== paymentMethod || (booking.checkoutPresentation || 'hosted') !== checkoutPresentation || booking.car.id !== carId || booking.driver?.id !== driver.id || booking.start !== start || booking.end !== end ||
      booking.pickupArea !== pickupArea || booking.dropoffArea !== dropoffArea ||
      booking.pickup !== pickup || booking.dropoff !== dropoff || booking.startTime !== startTime || booking.endTime !== endTime || booking.mode !== mode) fail(409, 'Start a new booking for these rental details.')
  if (paymentMethod === 'arrival' && ['Awaiting vendor', 'Confirmed'].includes(booking.status)) return response.json({ booking: publicBooking(booking) })
  if (booking.status !== 'Payment pending') fail(409, 'Start a new booking for these rental details.')
  const hold = { booking: booking._id, start: start + 'T' + startTime, end: end + 'T' + endTime }
  const claimed = await Car.updateOne({
    _id, archivedAt: null, 'driver.id': driver.id, reservations: { $not: { $elemMatch: { booking: { $ne: booking._id }, start: { $lt: hold.end }, end: { $gt: hold.start } } } },
  }, { $addToSet: { reservations: hold } })
  if (!claimed.matchedCount) {
    await cancel(booking)
    fail(409, 'This car is already reserved for the selected dates.')
  }
  if (paymentMethod === 'arrival') {
    const submitted = await Booking.findOneAndUpdate({ _id: booking._id, status: 'Payment pending', paymentMethod }, { $set: { status: 'Awaiting vendor' } }, { new: true })
    const result = submitted || await Booking.findById(booking._id)
    if (!['Awaiting vendor', 'Confirmed'].includes(result.status)) {
      await cancel(result)
      fail(409, 'Start a new booking for these rental details.')
    }
    return response.json({ booking: publicBooking(result) })
  }
  response.json({ booking: publicBooking(booking), ...await checkoutSession(booking, user) })
}

export async function ownedBooking(request) {
  const { id } = request.params
  if (!isValidObjectId(id)) fail(404, 'Booking not found.')
  const scope = request.adminBookingOperation && request.user.isAdmin ? {} : { user: request.user._id }
  const booking = await Booking.findOne({ _id: id, ...scope })
  if (!booking) fail(404, 'Booking not found.')
  return booking
}

export async function listBookings(request, response) {
  const bookings = await Booking.find({ user: request.user._id }).sort({ createdAt: -1 })
  response.json(bookings.map(publicBooking))
}

function vendorScope(request) {
  if (request.adminBookingOperation && request.user.isAdmin) return {}
  vendorPermission(request.user, 'dispatcher')
  const slug = vendorAccess(request.user)
  if (!slug) fail(403, 'Vendor access is required.')
  return { 'car.vendor': slug }
}

export async function listVendorBookings(request, response) {
  const scope = vendorScope(request)
  const bookings = await Booking.find({ ...scope, status: { $in: ['Awaiting vendor', 'Confirmed'] } }).sort({ status: 1, createdAt: -1 }).limit(100)
  response.json(bookings.map(publicBooking))
}

export async function confirmVendorBooking(request, response) {
  const scope = vendorScope(request)
  if (!isValidObjectId(request.params.id)) fail(404, 'Booking not found.')
  const filter = { ...scope, _id: request.params.id }
  const booking = await Booking.findOne(filter)
  if (!booking) fail(404, 'Booking not found.')
  if (booking.status === 'Confirmed') return response.json(publicBooking(booking))
  if (booking.status !== 'Awaiting vendor') fail(409, 'This booking is not awaiting confirmation.')
  if (rentalTimestamp(booking.start, booking.startTime) <= Date.now()) fail(409, 'The scheduled pickup time has passed.')
  if (!(await Car.exists({ id: booking.car.id, 'reservations.booking': booking._id }))) fail(409, 'This booking no longer holds a car.')
  const confirmed = await Booking.findOneAndUpdate({ ...filter, status: 'Awaiting vendor', 'reschedule.status': { $ne: 'requested' } }, { $set: {
    status: 'Confirmed', rideStage: 'confirmed', rideUpdatedAt: new Date(), vendorConfirmedAt: new Date(), vendorConfirmedBy: request.user._id,
  } }, { new: true })
  if (!confirmed) fail(409, 'This booking changed. Refresh and try again.')
  response.json(publicBooking(confirmed))
}

export async function advanceRide(request, response) {
  const scope = vendorScope(request)
  const { id } = request.params
  if (!isValidObjectId(id)) fail(404, 'Booking not found.')
  const lookup = { ...scope, _id: id, status: 'Confirmed' }
  const booking = await Booking.findOne(lookup)
  if (!booking) fail(404, 'Confirmed booking not found.')
  if (!booking.rideStage && rentalStatus(booking) === 'Completed') fail(409, 'This historical ride is already completed.')
  const stage = booking.rideStage || 'confirmed'
  const target = request.body.stage
  if (target !== rideStages[rideStages.indexOf(stage) + 1] || !target) fail(409, 'Complete the current ride step before moving ahead.')
  if (booking.reschedule?.status === 'requested') fail(409, 'Resolve the reschedule request before dispatching.')
  if (target === 'arrived' && !documentKey) fail(503, 'Ride PIN service is unavailable.')
  if (target === 'en_route' && booking.replacement?.status === 'pending') fail(409, 'Wait for the customer to decide on the replacement, or withdraw it before dispatch.')
  const guard = { ...lookup, rideStage: booking.rideStage || null, 'reschedule.status': { $ne: 'requested' },
    ...(target === 'en_route' ? { 'replacement.status': { $ne: 'pending' } } : {}),
  }
  if (target === 'otp_verified') {
    const code = request.body.code
    if (!documentKey) fail(503, 'Ride PIN service is unavailable.')
    if (booking.otpFailures >= 8) fail(429, 'Too many incorrect codes. Contact support.')
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) fail(400, 'Enter the customer’s six-digit ride code.')
    if (!timingSafeEqual(Buffer.from(code), Buffer.from(rideCode(booking)))) {
      await Booking.updateOne({ ...guard, otpFailures: { $lt: 8 } }, { $inc: { otpFailures: 1 } })
      fail(400, 'That ride code is incorrect.')
    }
    guard.otpFailures = { $lt: 8 }
  }
  if (target === 'settled' && booking.paymentMethod !== 'arrival' && !booking.paidAt) fail(409, 'The card payment has not cleared.')
  const updated = await Booking.findOneAndUpdate(guard, { $set: {
    rideStage: target, rideUpdatedAt: new Date(),
    ...(target === 'arrived' ? { otpFailures: 0 } : {}),
    ...(target === 'settled' && booking.paymentMethod === 'arrival' ? { paidAt: new Date() } : {}),
  } }, { new: true })
  if (!updated) fail(409, 'This ride changed. Refresh and try again.')
  response.json(publicBooking(updated))
}

export async function requestReschedule(request, response) {
  const booking = await ownedBooking(request)
  const { start, startTime } = request.body
  date(start)
  if (typeof startTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)) fail(400, 'Choose a valid pickup time.')
  const pickup = rentalTimestamp(start, startTime)
  if (!canReschedule(booking) || pickup - Date.now() < rescheduleNotice) fail(409, 'Rescheduling requires at least 30 minutes before both pickup times.')
  const current = rentalTimestamp(booking.start, booking.startTime)
  if (pickup === current) fail(400, 'Choose a different pickup date or time.')
  const duration = rentalTimestamp(booking.end, booking.endTime) - current
  if (!Number.isFinite(duration) || duration <= 0) fail(409, 'The original rental window is unavailable for rescheduling.')
  const end = new Date(pickup + duration + 5 * 3600000).toISOString()
  const changed = await Booking.findOneAndUpdate({ _id: booking._id, status: booking.status, rideStage: booking.rideStage || null, 'reschedule.status': { $ne: 'requested' } }, { $set: {
    reschedule: { start, startTime, end: end.slice(0, 10), endTime: end.slice(11, 16), status: 'requested', requestedAt: new Date() },
  } }, { new: true })
  if (!changed) fail(409, 'A request is already pending or the ride has changed.')
  response.json(publicBooking(changed, { customer: true }))
}

export async function decideReschedule(request, response) {
  const scope = vendorScope(request)
  const { id } = request.params
  const { decision } = request.body
  if (!isValidObjectId(id)) fail(404, 'Booking not found.')
  if (!['approve', 'decline'].includes(decision)) fail(400, 'Choose approve or decline.')
  const lookup = { ...scope, _id: id, 'reschedule.status': 'requested', status: { $in: ['Awaiting vendor', 'Confirmed'] } }
  const booking = await Booking.db.transaction(async session => {
    const current = await Booking.findOne(lookup).session(session)
    if (!current) fail(404, 'Pending reschedule request not found.')
    const next = current.reschedule
    if (decision === 'approve') {
      if (!canReschedule(current) || rentalTimestamp(next.start, next.startTime) - Date.now() < rescheduleNotice) fail(409, 'The requested pickup window is no longer eligible.')
      if (current.driverRecord) await reserveDriverSlot({ id: current.driverRecord, vendor: current.car.vendor, bookingId: current._id, schedule: next, session })
      const start = next.start + 'T' + next.startTime
      const end = next.end + 'T' + next.endTime
      const hold = await Car.updateOne({ id: current.car.id, 'reservations.booking': current._id,
        reservations: { $not: { $elemMatch: { booking: { $ne: current._id }, start: { $lt: end }, end: { $gt: start } } } },
      }, { $set: { 'reservations.$[hold].start': start, 'reservations.$[hold].end': end } }, { arrayFilters: [{ 'hold.booking': current._id }], session })
      if (!hold.matchedCount) fail(409, 'The car is unavailable at the requested time.')
      current.set({ start: next.start, startTime: next.startTime, end: next.end, endTime: next.endTime })
    }
    current.reschedule.status = decision === 'approve' ? 'approved' : 'declined'
    current.reschedule.decidedAt = new Date()
    await current.save({ session })
    return current
  })
  response.json(publicBooking(booking))
}

export async function getBooking(request, response) {
  let booking = await ownedBooking(request)
  if (stripe && booking.stripeSession && booking.status === 'Payment pending') {
    await applyStripeSession(await stripe.checkout.sessions.retrieve(booking.stripeSession))
    booking = await ownedBooking(request)
  }
  if (stripe && booking.refundId && !terminalRefundStatuses.includes(booking.refundStatus)) {
    await updateRefund(await stripe.refunds.retrieve(booking.refundId))
    booking = await ownedBooking(request)
  }
  response.json(publicBooking(booking, { customer: true }))
}

export async function resumeCheckout(request, response) {
  if (!stripeReady) fail(503, 'Stripe payment setup is incomplete.')
  const booking = await ownedBooking(request)
  if (!booking.stripeSession) fail(409, 'Return to the car page to restart checkout.')
  response.json(await checkoutSession(booking, request.user))
}

const terminalRefundStatuses = ['succeeded', 'failed', 'canceled']

async function updateRefund(refund) {
  const id = refund.metadata?.bookingId
  if (!isValidObjectId(id) || refund.currency !== currency) return
  const paymentIntent = typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id
  if (!paymentIntent || !Number.isSafeInteger(refund.amount)) return
  await Booking.updateOne({
    _id: id, status: 'Canceled', paymentIntent, refundAmount: refund.amount / 100,
    refundStatus: { $exists: true, $nin: terminalRefundStatuses },
    $or: [{ refundId: null }, { refundId: refund.id }],
  }, { $set: { refundId: refund.id, refundStatus: refund.status || 'pending', ...(refund.status === 'succeeded' ? { refundedAt: new Date() } : {}) } })
}

export async function refundCancellation(booking) {
  await cancel(booking)
  if (booking.refundStatus !== 'requested' || booking.refundId) return
  const id = String(booking._id)
  try {
    const refund = await stripe.refunds.create({
      payment_intent: booking.paymentIntent, amount: booking.refundAmount * 100,
      reason: 'requested_by_customer', metadata: { bookingId: id },
    }, { idempotencyKey: 'driveflow-cancel-refund-' + id })
    await updateRefund(refund)
  } catch (error) {
    console.error('Stripe refund request incomplete:', error.code || error.name)
  }
}

export async function cancelBooking(request, response) {
  let booking = await ownedBooking(request)
  if (booking.status === 'Payment pending' && checkoutAbandoned(booking)) {
    await cancel(booking)
    return response.json(publicBooking(await ownedBooking(request)))
  }
  if (booking.paymentMethod === 'arrival') {
    if (booking.status === 'Confirmed' && !confirmedCancellationAllowed(booking)) fail(409, 'This ride cannot be canceled online. Contact the vendor or DriveFlow support.')
    if (booking.status !== 'Canceled') {
      booking = await Booking.findOneAndUpdate({ _id: booking._id, status: booking.status, rideStage: booking.rideStage || null }, { $set: { status: 'Canceled', canceledAt: new Date() } }, { new: true }) || await ownedBooking(request)
    }
    if (booking.status !== 'Canceled') fail(409, 'This booking could not be canceled. Refresh and try again.')
    await cancel(booking)
    return response.json(publicBooking(booking))
  }
  if (!stripe) fail(503, 'Cancellation is unavailable while Stripe is disconnected.')
  if (booking.status === 'Payment pending') {
    if (!booking.stripeSession) fail(409, 'Checkout is being prepared. Check back before canceling.')
    let session = await stripe.checkout.sessions.retrieve(booking.stripeSession)
    if (session.status === 'open') {
      try { session = await stripe.checkout.sessions.expire(session.id) }
      catch (error) {
        session = await stripe.checkout.sessions.retrieve(session.id)
        if (session.status === 'open') throw error
      }
    }
    await applyStripeSession(session)
    booking = await ownedBooking(request)
  }
  if (['Awaiting vendor', 'Confirmed'].includes(booking.status)) {
    if (booking.status === 'Confirmed' && !confirmedCancellationAllowed(booking)) fail(409, 'This ride cannot be canceled online. Contact the vendor or DriveFlow support.')
    let intent = booking.paymentIntent
    if (!intent && booking.stripeSession) {
      const session = await stripe.checkout.sessions.retrieve(booking.stripeSession)
      if (session.payment_status === 'paid' && session.client_reference_id === String(booking._id) && session.amount_total === booking.amount * 100 && session.currency === currency) intent = session.payment_intent
    }
    if (!intent) fail(409, 'Payment could not be verified for a refund. Contact support.')
    if (booking.status === 'Confirmed' && !confirmedCancellationAllowed(booking)) fail(409, 'This ride cannot be canceled online. Contact the vendor or DriveFlow support.')
    await Booking.updateOne({ _id: booking._id, ...(request.adminBookingOperation && request.user.isAdmin ? {} : { user: request.user._id }), status: booking.status, rideStage: booking.rideStage || null }, { $set: {
      status: 'Canceled', canceledAt: new Date(), paymentIntent: intent, refundStatus: 'requested', refundAmount: booking.amount,
    } })
    booking = await ownedBooking(request)
  }
  if (booking.status !== 'Canceled') fail(409, 'This booking cannot be canceled online.')
  await refundCancellation(booking)
  response.json(publicBooking(await ownedBooking(request)))
}

export async function stripeWebhook(request, response) {
  if (!stripeWebhookReady) fail(503, 'Stripe test webhook is not configured.')
  let event
  try { event = stripe.webhooks.constructEvent(request.body, request.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET) }
  catch { fail(400, 'Invalid Stripe webhook signature.') }
  if (event.livemode === true) fail(400, 'Only Stripe test events are supported.')
  if (['checkout.session.completed', 'checkout.session.expired'].includes(event.type)) {
    await applyStripeSession(event.data.object)
  }
  if (['refund.created', 'refund.updated', 'refund.failed'].includes(event.type)) await updateRefund(event.data.object)
  response.json({ received: true })
}
