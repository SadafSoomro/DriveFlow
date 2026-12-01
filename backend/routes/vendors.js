import { Vendor } from '../models/vendor.js'
import { Car } from '../models/car.js'
import { fail, handle } from '../http.js'
import { Router } from 'express'

export const vendorRoutes = Router()
vendorRoutes.get('/', handle(async (_request, response) => {
  const [vendors, counts] = await Promise.all([
    Vendor.find({ archivedAt: null }, { _id: 0, __v: 0 }).sort({ city: 1, name: 1 }).lean(),
    Car.aggregate([{ $match: { vendor: { $type: 'string' }, archivedAt: null } }, { $group: { _id: '$vendor', count: { $sum: 1 } } }]),
  ])
  const totals = new Map(counts.map(item => [item._id, item.count]))
  response.json(vendors.map(vendor => ({ ...vendor, carCount: totals.get(vendor.slug) || 0 })))
}))
vendorRoutes.get('/:slug', handle(async (request, response) => {
  const vendor = await Vendor.findOne({ slug: request.params.slug, archivedAt: null }, { _id: 0, __v: 0 }).lean()
  if (!vendor) fail(404, 'Vendor not found.')
  response.json(vendor)
}))
