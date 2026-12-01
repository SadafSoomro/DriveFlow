import { confirmedChat } from './bookingCalls.js'
﻿import mongoose from 'mongoose'
import { Booking, User } from '../models/customer.js'
import { Vendor } from '../models/vendor.js'
import { Car } from '../models/car.js'
import { VendorDriver, VendorMember, VendorPayout, RideInspection, InspectionPhoto } from '../models/vendorOperations.js'
import { email, fail, text } from '../http.js'
import { stripeReady } from '../config.js'
import { pakistanDate, rentalTimestamp } from '../../shared/rental.js'
import { publicBooking, refundCancellation, ownedBooking } from './bookings.js'
import { driverOnShift, reserveDriverSlot } from './vendorDrivers.js'
import { one, integer, optional } from './catalog.js'

function id(value) {
  if (!mongoose.isObjectIdOrHexString(value)) fail(404, 'Record not found.')
  return value
}
const bookingScope = request => ({ _id: id(request.params.id), 'car.vendor': request.vendor.slug })
const memberScope = request => ({ vendor: request.vendor.slug, _id: id(request.params.id) })
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const isoDay = /^\d{4}-\d{2}-\d{2}$/
const nowPKT = () => new Date(Date.now() + 18000000).toISOString().slice(0,16)

export async function decline(request, response) {
  const reason = text(request.body.reason, 'decline reason', 300)
  let booking
  await Booking.db.transaction(async session => {
    booking = await Booking.findOne({ ...bookingScope(request), status: 'Awaiting vendor' }).session(session)
    if (!booking) fail(409, 'Only a booking awaiting your confirmation can be declined.')
    const refund = booking.paymentMethod !== 'arrival' && Boolean(booking.paidAt)
    if (refund && (!stripeReady || !booking.paymentIntent)) fail(409, 'Contact support to verify the card payment before declining.')
    const now = new Date()
    await Booking.updateOne({ _id: booking._id }, { $set: {
      status: 'Canceled', canceledAt: now, cancellationReason: reason,
      ...(refund ? { refundStatus: 'requested', refundAmount: booking.amount } : {}),
    } }, { session })
    await Car.updateOne({ id: booking.car.id }, { $pull: { reservations: { booking: booking._id } } }, { session })
  })
  booking = await Booking.findById(booking._id)
  if (booking.refundStatus === 'requested') await refundCancellation(booking)
  response.json(publicBooking(await Booking.findById(booking._id)))
}

export async function drivers(request, response) {
  response.json(await VendorDriver.find({ vendor: request.vendor.slug }).select('-version -__v').sort({ name: 1 }).lean())
}

export async function saveDriver(request, response) {
  const { name, phone, licenseNumber, licenseExpires, shiftStart, shiftEnd, daysOff, active } = request.body
  if (licenseExpires && !isoDay.test(licenseExpires)) fail(400, 'Choose a valid license expiry date.')
  if (typeof shiftStart !== 'string' || typeof shiftEnd !== 'string' || !clock.test(shiftStart) || !clock.test(shiftEnd) || shiftStart === shiftEnd) fail(400, 'Choose valid shift hours.')
  if (!Array.isArray(daysOff) || daysOff.length > 7 || daysOff.some(day => !Number.isInteger(day) || day < 0 || day > 6)) fail(400, 'Choose valid days off.')
  const fields = {
    name: text(name,'driver name',100), phone: optional(phone,'phone',30), licenseNumber: optional(licenseNumber,'license number',60),
    licenseExpires: licenseExpires || '', shiftStart, shiftEnd, daysOff: [...new Set(daysOff)], active: active !== false,
  }
  const driver = request.params.id ? await VendorDriver.findOneAndUpdate(memberScope(request), { $set: fields }, { new: true })
    : await VendorDriver.create({ vendor: request.vendor.slug, ...fields })
  if (!driver) fail(404, 'Driver not found.')
  response.status(request.params.id ? 200 : 201).json({ id: driver._id })
}

export async function team(request, response) {
  response.json(await VendorMember.find({ vendor: request.vendor.slug }).select('email role createdAt').sort({ createdAt: -1 }).lean())
}

export async function saveMember(request, response) {
  const address = email(request.body.email)
  const role = one(request.body.role,'team role',['dispatcher','fleet'])
  if (await Vendor.exists({ accountEmail: address }) || await User.exists({ email: address, vendorSlug: { $type: 'string' } })) fail(409, 'This email already has a vendor owner assignment.')
  try {
    const member = await VendorMember.findOneAndUpdate({ email: address, vendor: request.vendor.slug }, { $set: { role } }, { new: true, upsert: true })
    response.json({ id: member._id })
  } catch (error) {
    if (error.code === 11000) fail(409, 'This email belongs to another vendor team.')
    throw error
  }
}

export async function removeMember(request, response) {
  if (!(await VendorMember.deleteOne(memberScope(request))).deletedCount) fail(404, 'Team member not found.')
  response.sendStatus(204)
}

export async function replacementOptions(request, response) {
  const booking = await Booking.findOne(bookingScope(request)).select('car.id car.seats pickup dropoff start end startTime endTime').lean()
  if (!booking) fail(404, 'Booking not found.')
  const trip = booking.pickup === booking.dropoff ? 'within' : 'between'
  const start = booking.start + 'T' + booking.startTime, end = booking.end + 'T' + booking.endTime
  const cars = await Car.find({ vendor: request.vendor.slug, archivedAt: null,
    $or: [{ tripTypes: null }, { tripTypes: trip }],
    seats: { $gte: booking.car.seats || 2 },
    reservations: { $not: { $elemMatch: { booking: { $ne: booking._id }, start: { $lt: end }, end: { $gt: start } } } },
  }).select('id name driver.name').sort({ name: 1 }).lean()
  const drivers = await VendorDriver.find({ vendor: request.vendor.slug, active: true }).select('name active shiftStart shiftEnd daysOff licenseExpires').sort({ name: 1 }).lean()
  response.json({ cars, drivers: drivers.filter(driver => driverOnShift(driver, booking.start, booking.startTime)).map(({_id,name}) => ({_id,name})) })
}

export async function applyReplacement(request, response, proposal) {
  const { carId, driverId } = proposal
  if ((!carId && !driverId) || (carId && (typeof carId !== 'string' || carId.length > 80))) fail(400, 'Select a valid replacement car or driver.')
  await Booking.db.transaction(async session => {
    const booking = await Booking.findOne({ ...bookingScope(request), user: request.user._id, 'replacement.id': proposal.id, 'replacement.status': 'pending', status: { $in: ['Awaiting vendor','Confirmed'] }, rideStage: { $in: ['confirmed',null] }, 'reschedule.status': { $ne: 'requested' } }).session(session)
    if (!booking || rentalTimestamp(booking.start,booking.startTime) <= Date.now()) fail(409, 'Reassign a ride before pickup and dispatch.')
    const trip = booking.pickup === booking.dropoff ? 'within' : 'between'
    const start = booking.start + 'T' + booking.startTime, end = booking.end + 'T' + booking.endTime
    const car = await Car.findOne({ id: carId || booking.car.id, vendor: request.vendor.slug, archivedAt: null }).session(session).lean()
    if (!car || car.seats < (booking.car.seats || 2) || (car.tripTypes && !car.tripTypes.includes(trip)) || !request.vendor.tripTypes.includes(trip)) fail(409, 'Choose a compatible car from your own fleet.')
    let driver = car.id === booking.car.id ? booking.driver : car.driver
    let driverRecord = car.id === booking.car.id ? booking.driverRecord : null
    if (driverId) {
      const match = await reserveDriverSlot({ id: id(driverId), vendor: request.vendor.slug, bookingId: booking._id, schedule: booking, session })
      driver = { id: String(match._id), name: match.name, vehicleReference: car.driver?.vehicleReference || '' }
      driverRecord = match._id
    }
    if (!driver?.name) fail(409, 'Assign a driver for this ride.')
    if (car.id !== booking.car.id) {
      const reserved = await Car.updateOne({ _id: car._id, vendor: request.vendor.slug, archivedAt: null,
        reservations: { $not: { $elemMatch: { start: { $lt: end }, end: { $gt: start } } } },
      }, { $push: { reservations: { booking: booking._id, start, end } } }, { session })
      if (!reserved.matchedCount) fail(409, 'The replacement car is unavailable.')
      await Car.updateOne({ id: booking.car.id }, { $pull: { reservations: { booking: booking._id } } }, { session })
    }
    const { reservations, _id, driver: defaultDriver, ...snapshot } = car
    const entry = { sender: 'system', text: 'The vendor updated your assignment. Car: ' + car.name + '. Driver: ' + driver.name + '.', at: new Date() }
    await Booking.updateOne({ _id: booking._id }, {
      $set: { ...(car.id !== booking.car.id ? { car: snapshot } : {}), driver, driverRecord, 'replacement.status': 'accepted', 'replacement.decidedAt': new Date() },
      $push: { messages: { $each: [entry], $slice: -200 }, ...(proposal.amount > 0 ? { approvedChanges: { kind:'Replacement surcharge',details:car.name,amount:proposal.amount,note:proposal.note,at:new Date() } } : {}) },
    }, { session })
  })
  response.sendStatus(204)
}

export async function bookingDetail(request, response) {
  const booking = await Booking.findOne(bookingScope(request))
  if (!booking) fail(404, 'Booking not found.')
  response.json(publicBooking(booking))
}

export async function messages(request, response) {
  const booking = request.vendor ? await Booking.findOne(bookingScope(request)) : await ownedBooking(request)
  if (!booking) fail(404, 'Booking not found.')
  response.json(booking.messages || [])
}

export async function sendMessage(request, response) {
  const booking = request.vendor ? await Booking.findOne(bookingScope(request)) : await ownedBooking(request)
  if (!booking) fail(404, 'Booking not found.')
  if (!booking.user) fail(409, 'This booking no longer has a customer account.')
  if (booking.status !== 'Confirmed' || ['completed','settled'].includes(booking.rideStage)) fail(409, 'Messaging is available during confirmed rides.')
  const message = { sender: request.vendor ? 'vendor' : 'customer', text: text(request.body.text,'message',1000), at: new Date() }
  const scope = request.vendor ? { ...bookingScope(request), user: booking.user } : { _id: booking._id, user: request.user._id }
  if (!(await Booking.updateOne({ ...scope, ...confirmedChat }, { $push: { messages: { $each: [message], $slice: -200 } } })).matchedCount) fail(404, 'Booking not found.')
  response.status(201).json(message)
}

export async function alerts(request, response) {
  const scope = { 'car.vendor': request.vendor.slug }
  const definitions = [
    [{ status: 'Awaiting vendor' }, 'createdAt', 'New booking request'],
    [{ status: 'Canceled' }, 'canceledAt', 'Booking canceled'],
    [{ 'reschedule.status': 'requested' }, 'reschedule.requestedAt', 'Reschedule requested'],
    [{ status: 'Confirmed', rideStage:'completed', paidAt:null }, 'rideUpdatedAt', 'Payment needs settlement'],
    [{ 'tripChange.status': 'requested' }, 'tripChange.requestedAt', 'Trip change requested'],
    [{ 'messages.sender': 'customer' }, 'messages', 'Customer message'],
  ]
  const groups = await Promise.all(definitions.map(async ([filter, field, label]) => {
    const query = field === 'messages' ? Booking.find({ ...scope, ...filter }).sort({ 'messages.at': -1 }) : Booking.find({ ...scope, ...filter }).sort({ [field]: -1 })
    const items = await query.select('car.name ' + field).limit(15).lean()
    return items.map(item => ({ id: String(item._id), car: item.car.name, label,
      date: field === 'messages' ? item.messages.findLast(message => message.sender === 'customer')?.at : field.includes('.') ? item[field.split('.')[0]]?.[field.split('.')[1]] : item[field] }))
  }))
  response.json(groups.flat().filter(item => item.date).sort((a,b) => b.date - a.date).slice(0,50))
}

async function balance(vendor, session) {
  const query = { 'car.vendor': vendor, paymentMethod: 'card', status: 'Confirmed', rideStage: 'settled', paidAt: { $type: 'date' } }
  const fees = await Booking.aggregate([{ $match: query }, { $group: { _id: null,
    collected: { $sum: '$amount' }, fees: { $sum: '$fee' },
  } }]).session(session || null)
  const payouts = await VendorPayout.aggregate([{ $match: { vendor, status: { $in: ['Requested','Paid'] } } },
    { $group: { _id: '$status', amount: { $sum:'$amount' } } }]).session(session || null)
  const collected = fees[0]?.collected || 0, platformFees = fees[0]?.fees || 0
  const requested = payouts.find(item => item._id === 'Requested')?.amount || 0
  const paid = payouts.find(item => item._id === 'Paid')?.amount || 0
  return { collected, platformFees, requested, paid, available: Math.max(0,collected - platformFees - requested - paid) }
}

export async function payouts(request, response) {
  const vendor = request.vendor.slug
  const [summary, items] = await Promise.all([balance(vendor), VendorPayout.find({ vendor }).sort({ createdAt: -1 }).limit(100).lean()])
  response.json({ summary, items })
}

export async function requestPayout(request, response) {
  const amount = integer(request.body.amount,'payout amount',1,1000000000)
  await Vendor.db.transaction(async session => {
    if (!(await Vendor.updateOne({ slug: request.vendor.slug, archivedAt:null }, { $inc: { payoutRevision: 1 } }, { session })).matchedCount) fail(403,'Vendor unavailable.')
    if (amount > (await balance(request.vendor.slug,session)).available) fail(409,'The payout exceeds your available balance.')
    await VendorPayout.create([{ vendor: request.vendor.slug, amount }], { session })
  })
  response.sendStatus(201)
}

export async function inspections(request, response) {
  if (!(await Booking.exists(bookingScope(request)))) fail(404,'Booking not found.')
  const items = await RideInspection.find({ booking: request.params.id, vendor: request.vendor.slug }).lean()
  const photos = await InspectionPhoto.find({ inspection: { $in: items.map(item => item._id) } }).select('inspection').lean()
  response.json(items.map(item => ({ ...item, photos: photos.filter(photo => String(photo.inspection) === String(item._id)).map(photo => String(photo._id)) })))
}

export async function saveInspection(request, response) {
  const phase = one(request.params.phase,'inspection phase',['pickup','return'])
  const booking = await Booking.findOne(bookingScope(request)).select('status rideStage').lean()
  if (!booking || booking.status !== 'Confirmed') fail(409,'An inspection requires a confirmed booking.')
  if (phase === 'return' && !['in_progress','completed','settled'].includes(booking.rideStage)) fail(409,'The ride must start before a return inspection.')
  const update = { mileage: integer(request.body.mileage,'odometer reading',0,9999999), fuel: integer(request.body.fuel,'fuel level',0,100),
    damage: optional(request.body.damage,'damage notes',1000) }
  await RideInspection.updateOne({ booking: booking._id, vendor: request.vendor.slug, phase }, { $set: update }, { upsert:true })
  response.sendStatus(204)
}

async function inspectionScope(request) {
  const item = await RideInspection.findOne({ _id: id(request.params.inspectionId), vendor: request.vendor.slug }).select('_id').lean()
  if (!item) fail(404,'Inspection not found.')
  return item._id
}

export async function uploadInspectionPhoto(request,response) {
  const inspection = await inspectionScope(request)
  const bytes = request.body
  if (!Buffer.isBuffer(bytes)) fail(400,'Choose a photo.')
  const signature = bytes.subarray(0,8).toString('hex')
  const mime = signature.startsWith('ffd8ff') ? 'image/jpeg' : signature === '89504e470d0a1a0a' ? 'image/png' : null
  if (!mime) fail(400,'Choose a JPEG or PNG photo.')
  await RideInspection.db.transaction(async session => {
    await RideInspection.updateOne({ _id: inspection }, { $inc: { __v: 1 } }, { session })
    if (await InspectionPhoto.countDocuments({ inspection }).session(session) >= 8) fail(409,'Up to eight photos per inspection.')
    await InspectionPhoto.create([{ inspection, mime, bytes }], { session })
  })
  response.sendStatus(201)
}

export async function inspectionPhoto(request,response) {
  const inspection = await inspectionScope(request)
  const image = await InspectionPhoto.findOne({ _id:id(request.params.photoId), inspection }).select('+bytes')
  if (!image) fail(404,'Photo not found.')
  response.set('X-Content-Type-Options','nosniff').type(image.mime).send(image.bytes)
}


const csvCell = value => {
  const string = value instanceof Date ? value.toISOString() : String(value ?? '')
  const safe = /^\s*[=+\-@\t\r]/.test(string) ? "'" + string : string
  return '"' + safe.replaceAll('"','""') + '"'
}
export async function exportRecords(request, response) {
  const section = one(request.params.section,'export type',['bookings','earnings','maintenance','payouts'])
  const vendor = request.vendor.slug
  const headers = {
    bookings: ['ID','Car','Pickup','Drop-off','Date','Status','Ride stage','Amount PKR'],
    earnings: ['ID','Car','Method','Paid date','Amount PKR','Service fee PKR','Refund status','Refund PKR'],
    maintenance: ['Car','Date','Type','Cost PKR','Notes'],
    payouts: ['Requested date','Amount PKR','Status','Paid date','Transfer reference'],
  }[section]
  let rows
  if (section === 'payouts') {
    rows = (await VendorPayout.find({ vendor }).sort({ createdAt:-1 }).lean()).map(item => [item.createdAt,item.amount,item.status,item.paidAt,item.reference])
  } else if (section === 'maintenance') {
    const cars = await Car.find({ vendor }).select('name +maintenance').lean()
    rows = cars.flatMap(car => (car.maintenance || []).map(item => [car.name,item.date,item.kind,item.cost,item.notes]))
  } else {
    const filter = section === 'earnings' ? { paidAt: { $type: 'date' } } : {}
    const bookings = await Booking.find({ 'car.vendor':vendor, ...filter }).select('car.name pickup dropoff start status rideStage amount paymentMethod paidAt fee refundStatus refundAmount').sort({ createdAt:-1 }).lean()
    rows = bookings.map(b => section === 'earnings' ? [b._id,b.car.name,b.paymentMethod,b.paidAt,b.amount,b.fee,b.refundStatus,b.refundAmount]
      : [b._id,b.car.name,b.pickup,b.dropoff,b.start,b.status,b.rideStage,b.amount])
  }
  response.attachment('driveflow-' + section + '.csv').type('text/csv').send([headers,...rows].map(row => row.map(csvCell).join(',')).join('\r\n'))
}

