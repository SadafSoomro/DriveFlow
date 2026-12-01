import mongoose from 'mongoose'
import { deleteArchivedCar } from './catalogRemoval.js'
import { Vendor } from '../models/vendor.js'
import { Car } from '../models/car.js'
import { VendorDriver } from '../models/vendorOperations.js'
import { driverOnShift } from './vendorDrivers.js'
import { Booking, Review, SupportRequest } from '../models/customer.js'
import { fail } from '../http.js'
import { pakistanDate, rentalTimestamp } from '../../shared/rental.js'
import { vendorRole } from './vendorPermissions.js'
import { vendorAccess } from './auth.js'
import { publicBooking } from './bookings.js'
import { carValues, vendorProfileValues, slug, one, integer, optional } from './catalog.js'

export async function requireVendor(request, _response, next) {
  const assigned = vendorAccess(request.user)
  const vendor = assigned && await Vendor.findOne({ slug: assigned, archivedAt: null }).lean()
  if (!vendor) fail(403, 'An active vendor account is required.')
  request.vendor = vendor
  next()
}

function objectId(value) {
  if (!mongoose.isObjectIdOrHexString(value)) fail(404, 'Record not found.')
  return value
}

const vendorReviewScope = vendor => [{ $lookup: { from: Booking.collection.name, localField: 'booking', foreignField: '_id', as: 'ride' } }, { $match: { 'ride.car.vendor': vendor } }]

const liveStages = ['en_route','arrived','otp_verified','in_progress']
const nowPKT = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 16)

async function fleetWithStatus(vendor, details = false) {
  const [cars, onTrip] = await Promise.all([
    Car.find({ vendor }).select(details ? '+registrationNumber -__v' : 'id driver archivedAt reservations').sort({ name: 1 }).lean(),
    Booking.distinct('car.id', { 'car.vendor': vendor, status: 'Confirmed', rideStage: { $in: liveStages } }),
  ])
  const busy = new Set(onTrip), now = nowPKT()
  return cars.map(({ reservations, ...car }) => {
    const slots = (reservations || []).filter(slot => slot.start <= now && slot.end > now)
    const availability = car.archivedAt ? 'Archived' : busy.has(car.id) ? 'On Trip' : slots.some(slot => slot.blockId) ? 'Maintenance' : slots.length ? 'Booked' : 'Available'
    return { ...car, availability }
  })
}

export async function overview(request, response) {
  const vendor = request.vendor.slug
  const scope = { 'car.vendor': vendor }
  const [cars, awaiting, live, completed, total, money, inquiries, upcoming, newBookings, payments, cancellations] = await Promise.all([
    fleetWithStatus(vendor),
    Booking.countDocuments({ ...scope, status: 'Awaiting vendor' }),
    Booking.countDocuments({ ...scope, status: 'Confirmed', rideStage: { $in: liveStages } }),
    Booking.countDocuments({ ...scope, status: 'Confirmed', $or: [{ rideStage: { $in: ['completed','settled'] } }, { rideStage: null, end: { $lt: pakistanDate() } }] }),
    Booking.countDocuments(scope),
    Booking.aggregate([{ $match: scope }, { $group: {
      _id: null,
      collected: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$paidAt', null] }, null] }, '$amount', 0] } },
      refunded: { $sum: { $cond: [{ $eq: ['$refundStatus','succeeded'] }, '$refundAmount', 0] } },
    } }]),
    SupportRequest.countDocuments({ vendor, category: null, status: { $ne: 'Resolved' } }),
    Booking.find({ ...scope, status: { $in: ['Awaiting vendor','Confirmed'] }, rideStage: { $in: ['confirmed',null] }, start: { $gte: pakistanDate() } }).select('car.name start startTime status').sort({ start: 1, startTime: 1 }).limit(10).lean(),
    ...[['createdAt','Booking submitted'],['paidAt','Payment received'],['canceledAt','Booking canceled']].map(([field, label]) =>
      Booking.find({ ...scope, [field]: { $type: 'date' } }).select('car.name amount ' + field).sort({ [field]: -1 }).limit(6).lean()
        .then(items => items.map(item => ({ id: item._id, car: item.car.name, amount: item.amount, date: item[field], label })))),
  ])
  const available = cars.filter(car => car.availability === 'Available')
  const registry = await VendorDriver.find({ vendor }).select('active shiftStart shiftEnd daysOff licenseExpires').lean()
  const now = nowPKT(), day = now.slice(0,10), time = now.slice(11)
  const busyDrivers = new Set((await Booking.distinct('driverRecord', { ...scope, driverRecord: { $ne: null }, status: { $in: ['Awaiting vendor','Confirmed'] }, rideStage: { $nin: ['completed','settled'] }, $and: [
    { $or: [{ start: { $lt: day } }, { start: day, startTime: { $lte: time } }] }, { $or: [{ end: { $gt: day } }, { end: day, endTime: { $gt: time } }] },
  ] })).map(String))
  const reviewCounts = vendorRole(request.user) === 'fleet' ? [] : await Review.aggregate([...vendorReviewScope(vendor), { $count: 'total' }])
  response.json({
    reviews: reviewCounts[0]?.total || 0,
    profile: request.vendor, fleet: cars.filter(car => !car.archivedAt).length, availableCars: available.length,
    availableDrivers: registry.length ? registry.filter(driver => driverOnShift(driver, day, time) && !busyDrivers.has(String(driver._id))).length : new Set(available.map(car => car.driver?.id).filter(Boolean)).size,
    awaiting, live, completed, total, collected: vendorRole(request.user) === 'owner' ? money[0]?.collected || 0 : null, refunded: vendorRole(request.user) === 'owner' ? money[0]?.refunded || 0 : null, inquiries,
    upcoming: vendorRole(request.user) === 'fleet' ? [] : upcoming.filter(booking => booking.start + 'T' + (booking.startTime || '00:00') >= nowPKT()).slice(0, 6),
    recent: vendorRole(request.user) === 'fleet' ? [] : [...newBookings, ...payments, ...cancellations].sort((a,b) => b.date - a.date).slice(0, 8),
  })
}

export async function fleet(request, response) {
  response.json(await fleetWithStatus(request.vendor.slug, true))
}

export async function saveCar(request, response) {
  const vendor = request.vendor
  const id = request.params.id && objectId(request.params.id)
  const update = { ...carValues(request.body, vendor, { allowNoPhoto: true }), ...vehicleSettings(request.body, vendor) }
  try {
    const car = id
      ? await Car.findOneAndUpdate({ _id: id, vendor: vendor.slug }, { $set: update }, { new: true, runValidators: true })
      : await Car.create({ id: slug(request.body.id, 'car ID'), ...update })
    if (!car) fail(404, 'Car not found in your fleet.')
    response.status(id ? 200 : 201).json({ id: car.id })
  } catch (error) {
    if (error.code === 11000) fail(409, 'The car ID or driver ID is already in use.')
    throw error
  }
}

export async function deleteCar(request, response) {
  await deleteArchivedCar(request.params.id, request.vendor.slug)
  response.sendStatus(204)
}

export async function setCarVisibility(request, response) {
  const action = one(request.body.action, 'listing action', ['archive','restore'])
  const query = { _id: objectId(request.params.id), vendor: request.vendor.slug }
  const update = action === 'archive' ? { $set: { archivedAt: new Date() } } : { $unset: { archivedAt: '' } }
  if (!(await Car.updateOne(query, update)).matchedCount) fail(404, 'Car not found in your fleet.')
  response.sendStatus(204)
}

export async function findSchedule(request, response) {
  const date = request.query.date || pakistanDate()
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(rentalTimestamp(date, '00:00'))) fail(400, 'Choose a valid date.')
  let from = date + 'T00:00'
  const range = request.query.range || 'day'
  if (!['day','week','month'].includes(range)) fail(400, 'Choose a valid calendar period.')
  const end = new Date(date + 'T00:00:00Z')
  if (range === 'month') {
    from = date.slice(0,7) + '-01T00:00'
    end.setUTCMonth(end.getUTCMonth() + 1, 1)
  }
  else end.setUTCDate(end.getUTCDate() + (range === 'week' ? 7 : 1))
  const to = end.toISOString().slice(0,10) + 'T00:00'
  const cars = await Car.find({ vendor: request.vendor.slug }).select('name id reservations').sort({ name: 1 }).lean()
  response.json(cars.map(car => ({
    id: car._id, name: car.name,
    periods: (car.reservations || []).filter(slot => slot.start < to && slot.end > from)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map(({ booking, blockId, start, end }) => ({ booking, blockId, start, end })),
  })))
}

const slotPattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/
function slotTime(value) {
  if (typeof value !== 'string' || !slotPattern.test(value)) fail(400, 'Enter valid local dates and times.')
  const timestamp = rentalTimestamp(value.slice(0, 10), value.slice(11))
  if (!Number.isFinite(timestamp) || new Date(timestamp + 5 * 3600000).toISOString().slice(0, 16) !== value) fail(400, 'Enter valid local dates and times.')
  return timestamp
}

export async function blockCar(request, response) {
  const { start, end } = request.body
  const startAt = slotTime(start), endAt = slotTime(end)
  if (startAt <= Date.now() || endAt <= startAt || endAt - startAt > 90 * 86400000) fail(400, 'Choose a future block of up to 90 days.')
  const query = { _id: objectId(request.params.id), vendor: request.vendor.slug }
  if (!(await Car.exists(query))) fail(404, 'Car not found in your fleet.')
  const blockId = new mongoose.Types.ObjectId()
  const result = await Car.updateOne({ ...query, reservations: { $not: { $elemMatch: { start: { $lt: end }, end: { $gt: start } } } } },
    { $push: { reservations: { blockId, start, end } } })
  if (!result.matchedCount) fail(409, 'This period overlaps a booking or another unavailable period.')
  response.status(201).json({ blockId })
}

export async function unblockCar(request, response) {
  const result = await Car.updateOne({
    _id: objectId(request.params.id), vendor: request.vendor.slug, 'reservations.blockId': objectId(request.params.blockId),
  }, { $pull: { reservations: { blockId: request.params.blockId } } })
  if (!result.matchedCount) fail(404, 'Unavailable period not found.')
  response.sendStatus(204)
}

export async function saveProfile(request, response) {
  const vendor = request.vendor
  const values = vendorProfileValues(request.body, vendor.city)
  const item = await Vendor.findOneAndUpdate({ slug: vendor.slug, archivedAt: null }, { $set: values }, { new: true, runValidators: true })
  if (!item) fail(404, 'Your vendor profile is unavailable.')
  response.json(item)
}

function pageNumber(request) {
  return integer(Number(request.query.page || 1), 'page', 1, 100000)
}

export async function history(request, response) {
  const page = pageNumber(request)
  const scope = { 'car.vendor': request.vendor.slug }
  const [items, total] = await Promise.all([
    Booking.find(scope).sort({ createdAt: -1 }).skip((page - 1) * 20).limit(20).lean(),
    Booking.countDocuments(scope),
  ])
  response.json({ items: items.map(booking => ({ ...publicBooking(booking), createdAt: booking.createdAt })), total })
}

export async function inquiries(request, response) {
  const page = pageNumber(request)
  const scope = { vendor: request.vendor.slug, category: null }
  const [items, total] = await Promise.all([
    SupportRequest.find(scope).select('name email message status createdAt').sort({ createdAt: -1 }).skip((page - 1) * 20).limit(20).lean(),
    SupportRequest.countDocuments(scope),
  ])
  response.json({ items, total })
}

export async function updateInquiry(request, response) {
  const status = one(request.body.status, 'inquiry status', ['New','In progress','Resolved'])
  const result = await SupportRequest.updateOne({ _id: objectId(request.params.id), vendor: request.vendor.slug, category: null }, { $set: { status } })
  if (!result.matchedCount) fail(404, 'Inquiry not found.')
  response.sendStatus(204)
}

function vehicleSettings(body, vendor) {
  const settings = {}
  if (Object.hasOwn(body, 'tripTypes')) {
    if (!Array.isArray(body.tripTypes) || !body.tripTypes.length || body.tripTypes.some(type => !vendor.tripTypes?.includes(type))) {
      fail(400, 'Choose at least one trip type supported by your vendor profile.')
    }
    settings.tripTypes = [...new Set(body.tripTypes)]
  }
  if (Object.hasOwn(body, 'registrationNumber')) {
    const value = optional(body.registrationNumber, 'registration number', 35).toUpperCase()
    if (value && !/^[A-Z0-9][A-Z0-9 -]+$/.test(value)) fail(400, 'Enter a valid registration number.')
    settings.registrationNumber = value
  }
  if (Object.hasOwn(body, 'pricing')) {
    settings.pricing = Object.fromEntries(['baseFare','perKm','hourly'].map(key => [key, integer(body.pricing?.[key] ?? 0, key, 0, 1000000)]))
  }
  return settings
}

export async function carInsights(request, response) {
  const id = objectId(request.params.id)
  const car = await Car.findOne({ _id: id, vendor: request.vendor.slug }).select('id +maintenance').lean()
  if (!car) fail(404, 'Car not found.')
  const [rides, rating] = await Promise.all([
    Booking.aggregate([{ $match: { 'car.vendor': request.vendor.slug, 'car.id': car.id } }, { $group: {
      _id: null, bookings: { $sum: 1 },
      collected: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$paidAt', null] }, null] }, '$amount', 0] } },
      refunded: { $sum: { $cond: [{ $eq: ['$refundStatus','succeeded'] }, '$refundAmount', 0] } },
    } }]),
    Review.aggregate([{ $match: { carId: car.id, hiddenAt: null, testReview: { $ne: true } } }, { $group: { _id: null, rating: { $avg: '$rating' }, reviews: { $sum: 1 } } }]),
  ])
  response.json({ bookings: rides[0]?.bookings || 0, revenue: vendorRole(request.user) === 'owner' ? (rides[0]?.collected || 0) - (rides[0]?.refunded || 0) : null,
    rating: rating[0]?.rating ?? null, reviews: rating[0]?.reviews || 0,
    maintenance: (car.maintenance || []).sort((a,b) => b.date.localeCompare(a.date)),
  })
}

export async function addMaintenance(request, response) {
  const id = objectId(request.params.id)
  const { date, kind, notes, cost } = request.body
  if (typeof date !== 'string') fail(400, 'Choose a service date.')
  slotTime(date + 'T00:00')
  const entry = { date, kind: one(kind, 'maintenance type', ['Service','Repair','Inspection','Other']),
    notes: optional(notes, 'maintenance details', 500), cost: integer(cost, 'cost', 0, 10000000) }
  const saved = await Car.updateOne({ _id: id, vendor: request.vendor.slug }, { $push: { maintenance: entry } })
  if (!saved.matchedCount) fail(404, 'Car not found.')
  response.sendStatus(201)
}

export async function deleteMaintenance(request, response) {
  const entry = objectId(request.params.entryId)
  const result = await Car.updateOne({ _id: objectId(request.params.id), vendor: request.vendor.slug, 'maintenance._id': entry },
    { $pull: { maintenance: { _id: entry } } })
  if (!result.matchedCount) fail(404, 'Maintenance entry not found.')
  response.sendStatus(204)
}

export async function revenue(request, response) {
  const period = request.query.period || 'daily'
  const windows = { daily: [14, '%Y-%m-%d'], weekly: [84, '%G-W%V'], monthly: [366, '%Y-%m'] }
  if (!Object.hasOwn(windows, period)) fail(400, 'Choose a valid revenue period.')
  const [days, format] = windows[period]
  const since = new Date(Date.now() - days * 86400000)
  const refundedAt = { $ifNull: ['$refundedAt', '$canceledAt'] }
  const rows = await Booking.aggregate([
    { $match: { 'car.vendor': request.vendor.slug, $or: [{ paidAt: { $gte: since } }, { refundStatus: 'succeeded' }] } },
    { $project: { events: [
      { date: '$paidAt', amount: '$amount', valid: { $gte: ['$paidAt', since] } },
      { date: refundedAt, amount: { $multiply: [-1, { $ifNull: ['$refundAmount', 0] }] }, valid: { $and: [{ $eq: ['$refundStatus','succeeded'] }, { $gte: [refundedAt, since] }] } },
    ] } },
    { $unwind: '$events' }, { $match: { 'events.valid': true } },
    { $group: { _id: { $dateToString: { format, date: '$events.date', timezone: 'Asia/Karachi' } }, amount: { $sum: '$events.amount' } } },
    { $sort: { _id: 1 } },
  ])
  response.json(rows.map(({ _id, amount }) => ({ label: _id, amount })))
}


export async function reviews(request, response) {
  const page = pageNumber(request)
  const [result] = await Review.aggregate([
    ...vendorReviewScope(request.vendor.slug),
    { $project: { booking: 1, carName: 1, author: 1, rating: 1, text: 1, createdAt: 1, hiddenAt: 1 } },
    { $facet: { items: [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: (page - 1) * 20 }, { $limit: 20 }], count: [{ $count: 'total' }] } },
  ])
  response.json({ items: result?.items || [], total: result?.count[0]?.total || 0 })
}
