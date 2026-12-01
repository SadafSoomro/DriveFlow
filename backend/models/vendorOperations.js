import mongoose from 'mongoose'
const { Schema, model } = mongoose
export const VendorMember = model('VendorMember', new Schema({
  vendor: { type: String, required: true, index: true },
  email: { type: String, required: true, unique: true },
  role: { type: String, enum: ['dispatcher','fleet'], required: true },
}, { timestamps: true }))
export const VendorDriver = model('VendorDriver', new Schema({
  vendor: { type: String, required: true, index: true }, name: { type: String, required: true }, phone: String,
  licenseNumber: String, licenseExpires: String, active: { type: Boolean, default: true },
  shiftStart: String, shiftEnd: String, daysOff: [Number], version: { type: Number, default: 0 },
}, { timestamps: true }))
export const VendorPayout = model('VendorPayout', new Schema({
  vendor: { type: String, required: true, index: true }, amount: { type: Number, required: true },
  status: { type: String, enum: ['Requested','Paid','Rejected'], default: 'Requested' }, reference: String, paidAt: Date,
}, { timestamps: true }))
export const RideInspection = model('RideInspection', new Schema({
  booking: { type: Schema.Types.ObjectId, required: true }, vendor: { type: String, required: true },
  phase: { type: String, enum: ['pickup','return'], required: true }, mileage: Number, fuel: Number, damage: String,
}, { timestamps: true }).index({ booking: 1, phase: 1 }, { unique: true }))
export const InspectionPhoto = model('InspectionPhoto', new Schema({
  inspection: { type: Schema.Types.ObjectId, required: true, index: true }, mime: String,
  bytes: { type: Buffer, select: false },
}, { timestamps: true }))

