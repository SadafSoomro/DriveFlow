import { Car } from '../models/car.js'
import { Booking, Review } from '../models/customer.js'
import { Vendor } from '../models/vendor.js'
import { fail } from '../http.js'
import { rentalDays } from '../../shared/rental.js'

const datePattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/

export async function listCars(request, response, next) {
  try {
    response.json(await publicInventory(request.query))
  } catch (error) {
    next(error)
  }
}

export async function publicInventory(query = {}) {
  const { start, end, startTime = '10:00', endTime = '10:00', mode } = query
  const { tripType } = query
  if (tripType !== undefined && !['within', 'between'].includes(tripType)) fail(400, 'Invalid trip type.')
  const filter = { archivedAt: null, ...(mode === 'With Driver' ? { driverDailyRate: { $gt: 0 } } : {}) }
  if (query.vendor !== undefined) {
    if (typeof query.vendor !== 'string' || !/^[a-z0-9-]{1,80}$/.test(query.vendor)) fail(400, 'Invalid vendor.')
    filter.vendor = query.vendor
  }
  if (start || end) {
    if (![start, end].every(value => typeof value === 'string' && datePattern.test(value)) ||
        ![startTime, endTime].every(value => typeof value === 'string' && timePattern.test(value)) ||
        !(rentalDays(start, startTime, end, endTime) > 0)) fail(400, 'Select valid pickup and return dates.')
    filter.reservations = { $not: { $elemMatch: { start: { $lt: end + 'T' + endTime }, end: { $gt: start + 'T' + startTime } } } }
  }
  const [vendors, inventory, ratings, popularity] = await Promise.all([
    Vendor.find({}, { _id: 0, slug: 1, tripTypes: 1, verifiedAt: 1, demo: 1, archivedAt: 1 }).lean(),
    Car.find(filter, { _id: 0, __v: 0, reservations: 0, driver: 0 }).sort({ _id: 1 }).lean(),
    Review.aggregate([{ $match: { hiddenAt: null, testReview: { $ne: true } } }, { $group: { _id: '$carId', rating: { $avg: '$rating' }, reviews: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: { status: 'Confirmed' } }, { $group: { _id: '$car.id', bookings: { $sum: 1 } } }]),
  ])
  const byCar = new Map(ratings.map(({ _id, rating, reviews }) => [_id, { rating: Math.round(rating * 10) / 10, reviews }]))
  const byVendor = new Map(vendors.map(vendor => [vendor.slug, vendor]))
  const bookingCounts = new Map(popularity.map(item => [item._id, item.bookings]))
  const available = inventory.filter(car => !byVendor.get(car.vendor)?.archivedAt).map(car => {
    const vendor = byVendor.get(car.vendor)
    return { ...car, tripTypes: (vendor?.tripTypes || []).filter(type => !car.tripTypes || car.tripTypes.includes(type)), vendorVerified: Boolean(vendor?.verifiedAt && !vendor.demo), bookings: bookingCounts.get(car.id) || 0, ...(byCar.get(car.id) || { rating: null, reviews: 0 }) }
  })
  return tripType ? available.filter(car => car.tripTypes.includes(tripType)) : available
}
