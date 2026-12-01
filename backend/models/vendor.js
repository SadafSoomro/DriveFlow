import mongoose from 'mongoose'

export const Vendor = mongoose.model('Vendor', new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  city: { type: String, required: true, index: true },
  area: String,
  description: String,
  officeHours: String,
  phone: String,
  contactEmail: String,
  accountEmail: { type: String, select: false, unique: true, sparse: true },
  archivedAt: Date,
  bookingRevision: { type: Number, select: false },
  payoutRevision: { type: Number, select: false },
  serviceAreas: [String],
  rentalOptions: [String],
  tripTypes: { type: [String], enum: ['within', 'between'], default: undefined },
  pickupDetails: String,
  demo: { type: Boolean, default: false },
  verifiedAt: Date,
}, { timestamps: true }))
