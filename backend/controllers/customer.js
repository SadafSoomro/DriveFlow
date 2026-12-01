import { createCipheriv, randomBytes } from 'node:crypto'
import { isValidObjectId } from 'mongoose'
import { Booking, Document, Review, SupportRequest, User } from '../models/customer.js'
import { Car } from '../models/car.js'
import { Vendor } from '../models/vendor.js'
import { documentKey, stripeReady, stripeEmbeddedReady } from '../config.js'
import { cities } from '../../shared/data.js'
import { email, fail, text } from '../http.js'
import { publicUser, vendorAccess } from './auth.js'
import { publicBooking, requiredDocuments } from './bookings.js'

export function capabilities(_request, response) {
  response.json({ stripe: stripeReady, embeddedCard: stripeEmbeddedReady, ...(stripeEmbeddedReady ? { stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY } : {}), documents: Boolean(documentKey) })
}

export async function saveFavorite(request, response) {
  const { id } = request.params
  if (typeof request.body.saved !== 'boolean') fail(400, 'Choose whether to save this car.')
  const saved = request.body.saved
  if (saved && !(await Car.exists({ id }))) fail(404, 'Car not found.')
  const user = await User.findByIdAndUpdate(request.user._id, {
    [saved ? '$addToSet' : '$pull']: { favorites: id },
  }, { new: true })
  response.json({ favorites: user.favorites })
}

export async function updateProfile(request, response) {
  const changes = {}
  if ('name' in request.body) changes.name = text(request.body.name, 'name', 100)
  if ('preferences' in request.body) {
    const { city, reminders, bookingUpdates = request.user.preferences?.bookingUpdates ?? true, refundUpdates = request.user.preferences?.refundUpdates ?? true } = request.body.preferences || {}
    if (!cities.includes(city) || [reminders, bookingUpdates, refundUpdates].some(value => typeof value !== 'boolean')) fail(400, 'Select valid preferences.')
    changes.preferences = { city, reminders, bookingUpdates, refundUpdates }
  }
  const user = await User.findByIdAndUpdate(request.user._id, { $set: changes }, { new: true })
  response.json({ user: publicUser(user, vendorAccess(request.user)) })
}

export async function listDocuments(request, response) {
  const documents = await Document.find({ user: request.user._id }).select('kind filename updatedAt -_id')
  response.json(documents)
}

export async function uploadDocument(request, response) {
  if (!documentKey) fail(503, 'Secure document storage has not been configured.')
  const { kind } = request.params
  if (!requiredDocuments.includes(kind)) fail(404, 'Unknown document type.')
  const filename = text(request.body.filename, 'filename', 150).replace(/[\\/\r\n]/g, '_')
  const { data } = request.body
  if (typeof data !== 'string' || data.length > 4194304 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail(400, 'Choose a JPEG, PNG or PDF under 3 MB.')
  const bytes = Buffer.from(data, 'base64')
  const signature = bytes.subarray(0, 8).toString('hex')
  let mime
  if (signature.startsWith('ffd8ff')) mime = 'image/jpeg'
  if (signature === '89504e470d0a1a0a') mime = 'image/png'
  if (signature.startsWith('255044462d')) mime = 'application/pdf'
  if (!mime || bytes.length > 3145728 || (kind === 'selfie' && mime === 'application/pdf')) fail(400, 'Choose a valid JPEG, PNG or permitted PDF under 3 MB.')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', documentKey, iv)
  cipher.setAAD(Buffer.from(String(request.user._id) + ':' + kind))
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()])
  const document = await Document.findOneAndUpdate({ user: request.user._id, kind }, {
    $set: { filename, mime, iv, tag: cipher.getAuthTag(), cipher: encrypted },
  }, { upsert: true, new: true }).select('kind filename updatedAt -_id')
  response.json(document)
}

export async function listReviews(request, response) {
  const filter = { hiddenAt: null, ...(request.query.car ? { carId: text(request.query.car, 'car', 100) } : { testReview: { $ne: true } }) }
  const reviews = await Review.find(filter).select('carId carName author rating text createdAt testReview').sort({ createdAt: -1 }).limit(100)
  response.json(reviews)
}

export async function myReviews(request, response) {
  const carId = request.query.car ? text(request.query.car, 'car', 100) : undefined
  const filter = { user: request.user._id, ...(carId ? { carId } : {}), ...(request.query.hidden === '1' ? { hiddenAt: { $type: 'date' } } : {}) }
  const reviews = await Review.find(filter).select('booking carId carName author rating text createdAt updatedAt hiddenAt -_id').sort({ createdAt: -1 })
  response.json(reviews)
}

export async function saveReview(request, response) {
  const { id } = request.params
  if (!isValidObjectId(id)) fail(404, 'Booking not found.')
  const booking = await Booking.findOne({ _id: id, user: request.user._id })
  if (!booking || publicBooking(booking).status !== 'Completed' || (booking.rideStage && booking.rideStage !== 'settled')) fail(403, 'Reviews open after the ride is completed and payment is settled.')
  const rating = request.body.rating
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Select a rating from 1 to 5.')
  const review = await Review.findOneAndUpdate({ user: request.user._id, booking: booking._id }, {
    $set: { carId: booking.car.id, carName: booking.car.name, author: request.user.name, rating, text: text(request.body.text, 'review', 1500) },
  }, { new: true, upsert: true }).select('booking carId carName rating text updatedAt -_id')
  await Booking.updateOne({ _id: booking._id }, { $set: { ratedAt: new Date() } })
  response.json(review)
}

export async function contact(request, response) {
  const vendor = request.body.vendor === undefined ? undefined : text(request.body.vendor, 'vendor', 80)
  if (vendor && !(await Vendor.exists({ slug: vendor }))) fail(404, 'Vendor not found.')
  await SupportRequest.create({
    vendor,
    name: text(request.body.name, 'name', 100),
    email: email(request.body.email),
    message: text(request.body.message, 'message', 3000),
  })
  response.status(201).json({ received: true })
}

export async function requestExtension(request, response) {
  const { id } = request.params
  if (!isValidObjectId(id)) fail(404, 'Booking not found.')
  const booking = await Booking.findOne({ _id: id, user: request.user._id })
  if (!booking || publicBooking(booking).status !== 'Active') fail(409, 'Only an active rental can be extended.')
  const message = text(request.body.message, 'extension request', 1000)
  await SupportRequest.create({ user: request.user._id, booking: booking._id, name: request.user.name, email: request.user.email, message })
  response.status(201).json({ received: true })
}
