export const serviceFee = 500
export const rentalTimestamp = (date, time) => Date.parse(date + 'T' + time + ':00+05:00')
export const rentalDays = (start, startTime, end, endTime) =>
  Math.ceil((rentalTimestamp(end, endTime) - rentalTimestamp(start, startTime)) / 86400000)
export const pakistanDate = (offset = 0) => new Date(Date.now() + 5 * 3600000 + offset * 86400000).toISOString().slice(0, 10)
export function tripSchedule(pickupDate, now = Date.now(), hours = 24) {
  const requested = pickupDate ? rentalTimestamp(pickupDate, '10:00') : NaN
  const nextHour = (Math.floor(now / 3600000) + 1) * 3600000
  const startAt = Number.isFinite(requested) && requested > now ? requested : nextHour
  const local = timestamp => new Date(timestamp + 5 * 3600000).toISOString()
  const start = local(startAt)
  const end = local(startAt + hours * 3600000)
  return { start: start.slice(0, 10), startTime: start.slice(11, 16), end: end.slice(0, 10), endTime: end.slice(11, 16) }
}
export const rentalAreas = {
  Lahore: ['Gulberg', 'Model Town', 'DHA', 'Johar Town', 'Garden Town', 'Cantt', 'Bahria Town'],
  Islamabad: ['F-6', 'F-7', 'F-8', 'G-9', 'G-11', 'I-8', 'Blue Area'],
  Karachi: ['Clifton', 'DHA', 'Gulshan', 'PECHS', 'North Nazimabad', 'Malir', 'Saddar'],
}
export const rentalLocation = (city, area) => area ? area + ', ' + city : city

const intercityRates = {
  'Islamabad:Lahore': { route: 6200, tolls: 1100 },
  'Karachi:Lahore': { route: 19000, tolls: 2400 },
  'Islamabad:Karachi': { route: 21500, tolls: 2700 },
}

const intercityDistance = { 'Islamabad:Lahore': 375, 'Karachi:Lahore': 1210, 'Islamabad:Karachi': 1400 }

export function tripFare({ pickup, dropoff, pickupArea, dropoffArea, car, days = 1, start, end, startTime, endTime }) {
  const withinCity = pickup === dropoff
  const route = intercityRates[[pickup, dropoff].sort().join(':')]
  const pickupZone = rentalAreas[pickup]?.indexOf(pickupArea) ?? -1
  const dropoffZone = rentalAreas[dropoff]?.indexOf(dropoffArea) ?? -1
  const routeCharge = withinCity ? 1400 + 200 * Math.abs(pickupZone - dropoffZone) : route?.route || 0
  const tolls = withinCity ? 0 : route?.tolls || 0
  const hours = Math.max(1, Math.ceil((rentalTimestamp(end, endTime) - rentalTimestamp(start, startTime)) / 3600000) || days * 24)
  const estimatedKm = withinCity ? 5 + 4 * Math.abs(pickupZone - dropoffZone) : intercityDistance[[pickup, dropoff].sort().join(':')] || 0
  const pricing = car.pricing
  const vehicle = pricing && [pricing.baseFare, pricing.perKm, pricing.hourly].some(rate => rate > 0)
    ? Math.round((pricing.baseFare || 0) + (pricing.perKm || 0) * estimatedKm + (pricing.hourly || 0) * hours)
    : Math.round(car.price * (withinCity ? 0.25 : 0.7)) * days
  const driver = Math.round((car.driverDailyRate || 0) * (withinCity ? 0.5 : 1)) * days
  return { routeCharge, tolls, vehicle, driver, fee: serviceFee, ...(pricing?.perKm > 0 ? { estimatedKm } : {}), ...(pricing?.hourly > 0 ? { billableHours: hours } : {}), amount: routeCharge + tolls + vehicle + driver + serviceFee }
}

export function availabilityWindow(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return null
  const end = new Date(rentalTimestamp(date, time) + 86400000 + 5 * 3600000)
  if (!Number.isFinite(+end)) return null
  return { start: date, startTime: time, end: end.toISOString().slice(0, 10), endTime: time }
}

export const rideCoupons = [
  { code: 'RIDE5', percent: 5, points: 0 },
  { code: 'LOYAL10', percent: 10, points: 300 },
]

export function applyTripDiscount(fare, coupon) {
  if (!coupon) return fare
  const discount = Math.floor(fare.vehicle * coupon.percent / 100)
  return { ...fare, discount, amount: fare.amount - discount }
}
