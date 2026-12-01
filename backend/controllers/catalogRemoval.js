import mongoose from 'mongoose'
import { Car } from '../models/car.js'
import { Vendor } from '../models/vendor.js'
import { CarAsset } from '../models/carAsset.js'
import { Booking, Review, SupportRequest, User } from '../models/customer.js'
import { VendorDriver, VendorMember, VendorPayout } from '../models/vendorOperations.js'
import { fail } from '../http.js'

function objectId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) fail(404, 'Listing not found.')
  return id
}

export async function deleteArchivedCar(id, vendor) {
  let removed
  await Car.db.transaction(async session => {
    const scope = { _id: objectId(id), ...(vendor ? { vendor } : {}) }
    const car = await Car.findOne(scope).select('id name archivedAt reservations +maintenance').session(session).lean()
    if (!car) fail(404, 'Car not found.')
    if (!car.archivedAt) fail(409, 'Archive the car before deleting it permanently.')
    if (car.reservations?.length || car.maintenance?.length ||
      await Booking.exists({ $or: [{ 'car.id': car.id }, { 'replacement.carId': car.id }] }).session(session) ||
      await Review.exists({ carId: car.id }).session(session)) {
      fail(409, 'This car has booking, review or maintenance history. Keep it archived.')
    }
    if (await CarAsset.exists({ car: car._id }).session(session)) fail(409, 'Remove this car’s uploaded photos and registration files before deleting it.')
    if (!(await Car.deleteOne(scope, { session })).deletedCount) fail(409, 'The car changed. Refresh and try again.')
    await User.updateMany({ favorites: car.id }, { $pull: { favorites: car.id } }, { session })
    removed = car
  })
  return removed
}

export async function deleteArchivedVendor(id) {
  let removed
  await Vendor.db.transaction(async session => {
    const vendor = await Vendor.findById(objectId(id)).select('slug name archivedAt').session(session).lean()
    if (!vendor) fail(404, 'Vendor not found.')
    if (!vendor.archivedAt) fail(409, 'Archive the vendor before deleting it permanently.')
    if (await Car.exists({ vendor: vendor.slug }).session(session)) fail(409, 'Remove or reassign this vendor’s fleet before deleting the vendor.')
    if (await Booking.exists({ 'car.vendor': vendor.slug }).session(session) ||
      await VendorPayout.exists({ vendor: vendor.slug }).session(session) ||
      await SupportRequest.exists({ vendor: vendor.slug }).session(session)) {
      fail(409, 'This vendor has booking, payout or support history. Keep it archived.')
    }
    if (!(await Vendor.deleteOne({ _id: vendor._id }, { session })).deletedCount) fail(409, 'The vendor changed. Refresh and try again.')
    await VendorMember.deleteMany({ vendor: vendor.slug }, { session })
    await VendorDriver.deleteMany({ vendor: vendor.slug }, { session })
    await User.updateMany({ vendorSlug: vendor.slug }, { $unset: { vendorSlug: '' } }, { session })
    removed = vendor
  })
  return removed
}

