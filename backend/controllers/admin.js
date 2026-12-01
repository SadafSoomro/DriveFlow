import mongoose from 'mongoose'
import { Booking, Review, Session, SupportRequest, User } from '../models/customer.js'
import { deleteArchivedCar, deleteArchivedVendor } from './catalogRemoval.js'
import { VendorPayout } from '../models/vendorOperations.js'
import { Car } from '../models/car.js'
import { Vendor } from '../models/vendor.js'
import { fail, text, email } from '../http.js'
import { carValues, vendorProfileValues, slug, one, integer, optional } from './catalog.js'
import { publicBooking } from './bookings.js'

export const AdminEvent = mongoose.model('AdminEvent', new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  target: String,
}, { timestamps: true }))

const tables = {
  fleet: { model: Car, select: '-reservations -__v', search: ['id','name','location','vendor'], filter: { Active: { archivedAt: null }, Archived: { archivedAt: { $ne: null } } } },
  vendors: { model: Vendor, select: '-__v +accountEmail', search: ['slug','name','city','accountEmail'], filter: { Active: { archivedAt: null }, Archived: { archivedAt: { $ne: null } } } },
  bookings: { model: Booking, select: 'car user pickup dropoff pickupArea dropoffArea start end startTime endTime days mode fee amount fare coupon driver paymentMethod status paidAt vendorConfirmedAt specialRequests rideStage ratedAt reschedule refundStatus refundAmount refundId stripeSession paymentIntent checkoutExpiresAt createdAt',
    search: ['car.name','car.vendor','pickup','dropoff'],
    filter: Object.fromEntries(['Payment pending','Awaiting vendor','Confirmed','Canceled'].map(status => [status, { status }])) },
  payments: { model: Booking, select: 'car user amount status paidAt paymentMethod refundStatus refundAmount refundId createdAt', search: ['car.name','car.vendor','refundStatus'],
    base: { $or: [{ paymentMethod: { $exists: true } }, { paidAt: { $ne: null } }] },
    filter: { Paid: { paidAt: { $ne: null } }, Pending: { paidAt: null, status: { $ne: 'Canceled' } }, Refunds: { refundStatus: { $type: 'string' } } } },
  customers: { model: User, select: 'name email vendorSlug isAdmin suspendedAt emailVerifiedAt createdAt', search: ['name','email','vendorSlug'], filter: { Suspended: { suspendedAt: { $ne: null } }, Vendors: { vendorSlug: { $type: 'string' } } } },
  support: { model: SupportRequest, select: '-__v', search: ['name','email','category','message','vendor'], filter: { New: { status: { $in: ['New', null] } }, 'In progress': { status: 'In progress' }, Resolved: { status: 'Resolved' } } },
  reviews: { model: Review, select: '-__v -user', search: ['author','text','carName'], filter: { Visible: { hiddenAt: null }, Hidden: { hiddenAt: { $ne: null } } } },
  payouts: { model: VendorPayout, select: '-__v', search: ['vendor','reference'], filter: Object.fromEntries(['Requested','Paid','Rejected'].map(status => [status,{ status }])) },
  audit: { model: AdminEvent, select: '-__v', search: ['action','target'] },
}
const idFrom = request => {
  const id = request.params.id
  if (!mongoose.isObjectIdOrHexString(id)) fail(404, 'Record not found.')
  return id
}

export async function logAdmin(request, action, target) {
  await AdminEvent.create({ actor: request.user._id, action, target: String(target) })
}

export async function overview(_request, response) {
  const since = new Date(Date.now() - 14 * 86400000)
  const [cars, vendors, customers, awaiting, active, support, revenue, daily, statuses, pendingRefunds, reviews] = await Promise.all([
    Car.countDocuments({ archivedAt: null }),
    Vendor.countDocuments({ archivedAt: null }),
    User.countDocuments({ emailVerifiedAt: { $type: 'date' }, suspendedAt: null }),
    Booking.countDocuments({ status: 'Awaiting vendor' }),
    Booking.countDocuments({ status: 'Confirmed', rideStage: { $in: ['en_route','arrived','otp_verified','in_progress'] } }),
    SupportRequest.countDocuments({ status: { $ne: 'Resolved' } }),
    Booking.aggregate([{ $group: { _id: null, paid: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$paidAt', null] }, null] }, '$amount', 0] } }, refunded: { $sum: { $cond: [{ $eq: ['$refundStatus', 'succeeded'] }, '$refundAmount', 0] } } } }]),
    Booking.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Karachi' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Booking.countDocuments({ refundStatus: { $in: ['requested','pending','requires_action'] } }),
    Review.countDocuments(),
  ])
  response.json({ cars, vendors, customers, awaiting, active, support, paid: revenue[0]?.paid || 0, refunded: revenue[0]?.refunded || 0, daily, statuses, pendingRefunds, reviews })
}

export async function records(request, response) {
  const { section } = request.params
  if (!Object.hasOwn(tables, section)) fail(404, 'Section not found.')
  const { model, select, search, filter = {}, base = {} } = tables[section]
  const page = integer(Number(request.query.page || 1), 'page', 1, 100000)
  const query = optional(request.query.q, 'search', 100)
  const status = request.query.status
  if (status && !Object.hasOwn(filter, status)) fail(400, 'Select a valid status.')
  const predicates = [base]
  if (status) predicates.push(filter[status])
  if (request.query.pickupDate && section === 'bookings') {
    const pickupDate = text(request.query.pickupDate, 'pickup date', 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) fail(400, 'Enter a valid pickup date.')
    predicates.push({ start: pickupDate })
  }
  if (query) {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(escaped, 'i')
    const id = query.replace(/^DF-(?:ISS-)?/i, '')
    const alternatives = search.map(field => ({ [field]: regex }))
    if (/^[a-f0-9]{24}$/i.test(id)) alternatives.push({ _id: id })
    if (/^[a-f0-9]{8}$/i.test(id) && ['bookings','payments','support'].includes(section)) {
      alternatives.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: id + '$', options: 'i' } } })
    }
    predicates.push({ $or: alternatives })
  }
  const where = { $and: predicates }
  const [total, items] = await Promise.all([
    model.countDocuments(where),
    model.find(where).select(select).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean(),
  ])
  if (['bookings','payments'].includes(section)) {
    const customers = await User.find({ _id: { $in: items.map(item => item.user).filter(Boolean) } }).select('name email').lean()
    const ownerById = new Map(customers.map(user => [String(user._id), user]))
    return response.json({ total, page, items: items.map(item => ({
      ...publicBooking(item), createdAt: item.createdAt,
      customer: ownerById.get(String(item.user)) || null,
    })) })
  }
  if (section === "reviews") {
    const rides = await Booking.find({ _id: { $in: items.map(item => item.booking) } }).select("car.vendor").lean()
    const vendorByRide = new Map(rides.map(ride => [String(ride._id), ride.car?.vendor]))
    return response.json({ total, page, items: items.map(item => ({ ...item, vendor: vendorByRide.get(String(item.booking)) })) })
  }
  response.json({ total, page, items })
}

export async function options(_request, response) {
  const vendors = await Vendor.find({ archivedAt: null }).select('slug name city').sort({ name: 1 }).lean()
  response.json({ vendors })
}

export async function saveCar(request, response) {
  const id = request.params.id && idFrom(request)
  const body = request.body
  const vendor = await Vendor.findOne({ slug: slug(body.vendor, 'vendor'), archivedAt: null }).select('slug city').lean()
  if (!vendor) fail(400, 'Select an active vendor.')
  const values = carValues(body, vendor, { allowNoPhoto: Boolean(id) })
  const item = id ? await Car.findByIdAndUpdate(id, { $set: values }, { new: true, runValidators: true }) : await Car.create({ id: slug(body.id, 'car ID'), ...values })
  if (!item) fail(404, 'Car not found.')
  await logAdmin(request, id ? 'Updated car' : 'Added car', item.id)
  response.status(id ? 200 : 201).json({ id: item.id })
}

export async function saveVendor(request, response) {
  const id = request.params.id && idFrom(request)
  const values = vendorProfileValues(request.body, request.body.city)
  const hasAccountEmail = Object.hasOwn(request.body, 'accountEmail')
  if (hasAccountEmail && request.body.accountEmail !== '') values.accountEmail = email(request.body.accountEmail)
  const update = { $set: values }
  if (hasAccountEmail && !values.accountEmail) update.$unset = { accountEmail: '' }
  let item
  if (!id) item = await Vendor.create({ slug: slug(request.body.slug, 'vendor slug'), ...values })
  else await Vendor.db.transaction(async session => {
    item = await Vendor.findByIdAndUpdate(id, update, { new: true, runValidators: true, session })
    if (!item) fail(404, 'Vendor not found.')
    await Car.updateMany({ vendor: item.slug, location: { $ne: values.city } }, { $set: { location: values.city } }, { session })
  })
  await logAdmin(request, id ? 'Updated vendor' : 'Added vendor', item.slug)
  response.status(id ? 200 : 201).json({ slug: item.slug })
}

export async function scopeCarPhotos(request, _response, next) {
  if (request.params.type && request.params.type !== 'image') fail(404, 'Photo upload type not found.')
  const car = await Car.findById(idFrom(request)).select('vendor').lean()
  if (!car?.vendor) fail(409, 'Assign this car to a vendor before managing images.')
  request.vendor = { slug: car.vendor }
  request.publicAssetsOnly = true
  next()
}

export async function deleteCar(request, response) {
  const car = await deleteArchivedCar(request.params.id)
  await logAdmin(request, 'Deleted car', car.id)
  response.sendStatus(204)
}

export async function deleteVendor(request, response) {
  const vendor = await deleteArchivedVendor(request.params.id)
  await logAdmin(request, 'Deleted vendor', vendor.slug)
  response.sendStatus(204)
}

export async function changeRecord(request, response) {
  const id = idFrom(request)
  const { section } = request.params
  const { action, value, note, publicResolution } = request.body
  let item
  if (section === 'vendors' && action === 'archive') {
    await Vendor.db.transaction(async session => {
      item = await Vendor.findByIdAndUpdate(id, { $set: { archivedAt: new Date() } }, { session })
      if (!item) fail(404, 'Vendor not found.')
      const scope = { 'car.vendor': item.slug }
      const open = await Booking.find({ ...scope, status: { $in: ['Awaiting vendor','Payment pending','Confirmed'] } })
        .select('status rideStage start startTime end endTime').session(session)
      if (open.some(booking => booking.status !== 'Confirmed' || (booking.rideStage ? booking.rideStage !== 'settled' : publicBooking(booking).status !== 'Completed'))) {
        fail(409, 'Resolve this vendor?s open bookings before archiving the vendor.')
      }
      if (await VendorPayout.exists({ vendor: item.slug, status: 'Requested' }).session(session)) {
        fail(409, 'Resolve this vendor?s pending payout requests before archiving the vendor.')
      }
    })
  } else if (['fleet','vendors'].includes(section) && ['archive','restore'].includes(action)) {
    item = await tables[section].model.findByIdAndUpdate(id, action === 'archive' ? { $set: { archivedAt: new Date() } } : { $unset: { archivedAt: '' } })
  } else if (section === 'vendors' && ['verify','unverify'].includes(action)) {
    item = await Vendor.findByIdAndUpdate(id, action === 'verify' ? { $set: { verifiedAt: new Date(), demo: false } } : { $unset: { verifiedAt: '' } })
  } else if (section === 'customers' && ['suspend','restore','assign-vendor'].includes(action)) {
    await User.db.transaction(async session => {
      const filter = { _id: id, isAdmin: { $ne: true } }
      let update
      if (action === 'assign-vendor') {
        if (value && !(await Vendor.exists({ slug: slug(value, 'vendor'), archivedAt: null }).session(session))) fail(400, 'Select an active vendor.')
        update = value ? { $set: { vendorSlug: value } } : { $unset: { vendorSlug: '' } }
      } else update = action === 'suspend' ? { $set: { suspendedAt: new Date() } } : { $unset: { suspendedAt: '' } }
      item = await User.findOneAndUpdate(filter, update, { session })
      if (item && action === 'suspend') await Session.deleteMany({ user: id }, { session })
    })
  } else if (section === 'support' && action === 'update-status') {
    item = await SupportRequest.findByIdAndUpdate(id, { $set: { status: one(value, 'ticket status', ['New','In progress','Resolved']), internalNote: optional(note, 'internal note', 2000), ...(publicResolution !== undefined ? { publicResolution: optional(publicResolution, 'customer-facing resolution', 2000) } : {}) } })
  } else if (section === 'payouts' && ['pay','reject'].includes(action)) {
    const fields = action === 'pay' ? { status: 'Paid', paidAt: new Date(), reference: text(value,'payout transfer reference',120) }
      : { status: 'Rejected', reference: text(value,'rejection reason',120) }
    item = await VendorPayout.findOneAndUpdate({ _id: id, status: 'Requested' }, { $set: fields })
  } else if (section === 'reviews' && ['hide','restore'].includes(action)) {
    item = await Review.findByIdAndUpdate(id, action === 'hide' ? { $set: { hiddenAt: new Date() } } : { $unset: { hiddenAt: '' } })
  } else fail(400, 'This action is unavailable.')
  if (!item) fail(404, 'Record not found or protected.')
  await logAdmin(request, section + ': ' + action, id)
  response.sendStatus(204)
}


const reportFields = {
  bookings: { model: Booking, fields: ['_id','car.name','car.vendor','pickup','dropoff','start','status','rideStage','amount'] },
  payments: { model: Booking, fields: ['_id','car.name','car.vendor','paymentMethod','amount','paidAt','refundStatus','refundAmount'] },
  fleet: { model: Car, fields: ['id','name','vendor','location','category','price','archivedAt'] },
  vendors: { model: Vendor, fields: ['slug','name','city','area','officeHours','verifiedAt','archivedAt'] },
}

function csvValue(value) {
  const raw = value instanceof Date ? value.toISOString() : String(value ?? '')
  const safe = /^\s*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw
  return '"' + safe.replaceAll('"','""') + '"'
}

export async function exportRecords(request,response) {
  const { section } = request.params
  if (!Object.hasOwn(reportFields,section)) fail(404,'Report not found.')
  const { model, fields } = reportFields[section]
  const filter = section === 'payments' ? { $or:[{ paidAt:{$type:'date'} },{ refundStatus:{$type:'string'} }] } : {}
  const cursor = model.find(filter).select(fields.join(' ')).sort({ _id:-1 }).lean().cursor()
  response.attachment('driveflow-admin-' + section + '.csv').type('text/csv')
  response.write(fields.map(csvValue).join(',') + '\r\n')
  try {
    for await (const record of cursor) {
      if (response.destroyed) break
      const row = fields.map(field => field.split('.').reduce((object,key)=>object?.[key],record))
      if (!response.write(row.map(csvValue).join(',') + '\r\n')) {
        await new Promise(resolve => {
          function unblock() { response.off('drain',unblock); response.off('close',unblock); resolve() }
          response.once('drain',unblock)
          response.once('close',unblock)
        })
      }
    }
  } finally { await cursor.close() }
  response.end()
}

