import { Booking } from '../models/customer.js'
import { VendorDriver } from '../models/vendorOperations.js'
import { fail } from '../http.js'

export function driverOnShift(driver, day, time) {
  if (!driver.active || !day || !time || !driver.shiftEnd || !driver.shiftStart || (driver.licenseExpires && driver.licenseExpires < day)) return false
  const startDate = new Date(day + 'T00:00:00Z')
  const overnight = driver.shiftEnd < driver.shiftStart
  const afterMidnight = overnight && time < driver.shiftEnd
  if (afterMidnight) startDate.setUTCDate(startDate.getUTCDate() - 1)
  const inside = overnight ? time >= driver.shiftStart || afterMidnight : time >= driver.shiftStart && time < driver.shiftEnd
  return inside && !(driver.daysOff || []).includes(startDate.getUTCDay())
}

export async function reserveDriverSlot({ id, vendor, bookingId, schedule, session }) {
  const driver = await VendorDriver.findOneAndUpdate({ _id: id, vendor, active: true }, { $inc: { version: 1 } }, { session })
  if (!driver) fail(404, 'Driver not found.')
  if (!driverOnShift(driver, schedule.start, schedule.startTime)) fail(409, 'The driver is off shift on this pickup or the license has expired.')
  const busy = await Booking.exists({ _id: { $ne: bookingId }, driverRecord: driver._id,
    status: { $in: ['Awaiting vendor','Confirmed'] }, rideStage: { $nin: ['completed','settled'] }, $and: [
      { $or: [{ start: { $lt: schedule.end } }, { start: schedule.end, startTime: { $lt: schedule.endTime } }] },
      { $or: [{ end: { $gt: schedule.start } }, { end: schedule.start, endTime: { $gt: schedule.startTime } }] },
    ] }).session(session)
  if (busy) fail(409, 'The driver is already assigned during this trip.')
  return driver
}

