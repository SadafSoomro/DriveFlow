import { randomUUID } from 'node:crypto'
import { Booking, Document, PendingSignup, Review, Session, SupportRequest, User } from '../models/customer.js'
import { fail, text } from '../http.js'
import { logout, verifyPassword, vendorAccess } from './auth.js'
import { ownedBooking, publicBooking } from './bookings.js'
import { rentalLocation } from '../../shared/rental.js'

export const accountWrite = callback => async (request, response) => {
  const user = request.user._id
  const id = randomUUID()
  const lease = await User.findOneAndUpdate({
    _id: user, $or: [{ 'accountOperation.until': null }, { 'accountOperation.until': { $lte: new Date() } }],
  }, { $set: { accountOperation: { id, until: new Date(Date.now() + 300000) } } })
  if (!lease) fail(409, 'Another account operation is in progress. Try again shortly.')
  try { await callback(request, response) }
  finally { await User.updateOne({ _id: user, 'accountOperation.id': id }, { $unset: { accountOperation: '' } }) }
}

export async function reportIssue(request, response) {
  const booking = await ownedBooking(request)
  const { category } = request.body
  if (!['driver', 'vendor', 'ride'].includes(category)) fail(400, 'Select an issue category.')
  const ticket = await SupportRequest.create({
    user: request.user._id, booking: booking._id, vendor: booking.car.vendor,
    name: request.user.name, email: request.user.email, category,
    message: text(request.body.message, 'issue details', 2000),
  })
  response.status(201).json({ reference: 'DF-ISS-' + String(ticket._id).slice(-8).toUpperCase() })
}

export async function issues(request, response) {
  const reports = await SupportRequest.find({ user: request.user._id, category: { $exists: true } })
    .select('booking category message status vendorReply vendorRepliedAt publicResolution createdAt').sort({ createdAt: -1 }).limit(100).lean()
  response.json(reports.map(({ _id, ...report }) => ({ ...report, reference: 'DF-ISS-' + String(_id).slice(-8).toUpperCase() })))
}

export async function removeDocument(request, response) {
  if (!['cnic-front', 'cnic-back', 'license', 'selfie'].includes(request.params.kind)) fail(404, 'Document not found.')
  await Document.deleteOne({ user: request.user._id, kind: request.params.kind })
  response.sendStatus(204)
}

export async function refundHistory(request, response) {
  const bookings = await Booking.find({ user: request.user._id, refundStatus: { $type: 'string' } }).sort({ canceledAt: -1 }).limit(100)
  response.json(bookings.map(booking => ({
    id: String(booking._id), car: booking.car.name, amount: booking.refundAmount,
    status: booking.refundStatus, requestedAt: booking.canceledAt,
  })))
}

export async function downloadInvoice(request, response) {
  const booking = await ownedBooking(request)
  if (!booking.paidAt && booking.status !== 'Confirmed') fail(409, 'An invoice is available after vendor confirmation or payment.')
  const code = 'DF-' + String(booking._id).slice(-8).toUpperCase()
  const item = publicBooking(booking)
  const lines = [
    'DriveFlow Booking Invoice', 'Invoice: ' + code, 'Customer: ' + request.user.name,
    'Booking date: ' + booking.createdAt.toISOString().slice(0, 10), 'Vehicle: ' + booking.car.name,
    'Pickup: ' + rentalLocation(booking.pickup, booking.pickupArea) + ' · ' + booking.start + ' ' + booking.startTime + ' PKT',
    'Drop-off: ' + rentalLocation(booking.dropoff, booking.dropoffArea) + ' · ' + booking.end + ' ' + booking.endTime + ' PKT',
    'Payment method: ' + (item.paymentMethod === 'arrival' ? 'Pay on arrival' : 'Card'),
    'Payment status: ' + item.paymentStatus,
    ...(booking.fare ? [
      'Vehicle fare: PKR ' + booking.fare.vehicle, 'Route: PKR ' + booking.fare.routeCharge, 'Driver: PKR ' + booking.fare.driver,
      'Tolls: PKR ' + booking.fare.tolls, 'Service fee: PKR ' + booking.fare.fee,
      ...(booking.coupon ? ['Discount (' + booking.coupon + '): PKR ' + booking.fare.discount] : []),
    ] : []),
    'Invoice total: PKR ' + booking.amount,
    ...(booking.refundStatus ? ['Refund: PKR ' + booking.refundAmount + ' · ' + booking.refundStatus] : []),
  ]
  response.set('Content-Type', 'text/plain; charset=utf-8')
  response.set('Content-Disposition', 'attachment; filename="' + code + '-invoice.txt"')
  response.send(lines.join('\n'))
}

export async function deleteAccount(request, response) {
  if (request.body.confirmation?.trim?.().toUpperCase() !== 'DELETE') fail(400, 'Type DELETE to confirm account deletion.')
  if (request.user.isAdmin) fail(409, 'Remove administrator access before deleting this account.')
  if (vendorAccess(request.user)) fail(409, 'Contact support to detach your vendor access before deleting this account.')
  const cutoff = Date.now() - 15 * 60000
  const freshSession = request.session?.createdAt?.getTime() >= cutoff
  const { currentPassword } = request.body
  if (request.user.passwordHash && (!freshSession || currentPassword !== undefined)) {
    if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128 ||
        !(await verifyPassword(currentPassword, request.user.passwordHash))) fail(403, 'Enter your current password to delete your account.')
  } else if (!freshSession) {
    fail(403, 'Continue with Google again to verify your identity, then return here to delete your account.')
  }
  const user = request.user._id
  await User.db.transaction(async session => {
    const open = await Booking.find({ user, status: { $in: ['Payment pending','Awaiting vendor','Confirmed'] } })
      .select('car status rideStage start startTime end endTime paymentMethod stripeSession paymentIntent paidAt checkoutExpiresAt createdAt').session(session)
    const blockingBookings = open.map(booking => publicBooking(booking)).filter(booking =>
      booking.bookingStatus !== 'Confirmed' || (booking.rideStage ? booking.rideStage !== 'settled' : booking.status !== 'Completed'))
    if (blockingBookings.length) {
      throw Object.assign(new Error('Resolve these bookings before deleting your account.'), {
        status: 409,
        blockingBookings: blockingBookings.map(({ id, car, status, canCancel }) => ({ id, car: car?.name, status, canCancel })),
      })
    }
    if (await Booking.exists({ user, refundStatus: { $in: ['requested','pending','requires_action'] } }).session(session)) {
      fail(409, 'Wait for pending refunds to finish before deleting your account.')
    }
    const removed = await User.deleteOne({
      _id: user, $or: [{ 'accountOperation.until': null }, { 'accountOperation.until': { $lte: new Date() } }],
    }, { session })
    if (!removed.deletedCount) fail(409, 'Another account operation is in progress. Try again shortly.')
    await Session.deleteMany({ user }, { session })
    await Document.deleteMany({ user }, { session })
    await PendingSignup.deleteMany({ email: request.user.email }, { session })
    await Review.deleteMany({ user }, { session })
    await SupportRequest.deleteMany({ $or: [{ user }, { user: null, email: request.user.email }] }, { session })
    await Booking.updateMany({ user }, [
      { $set: { requestId: { $concat: ['retained-', { $toString: '$_id' }] } } },
      { $unset: ['user', 'specialRequests', 'pickupArea', 'dropoffArea', 'reschedule', 'messages', 'replacement', 'specialDecision', 'pickupUpdate', 'tripChange', 'approvedChanges'] },
    ], { session })
  })
  await logout(request, response)
}
