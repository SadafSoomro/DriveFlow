import mongoose from 'mongoose'

const { Schema, model } = mongoose
const objectId = Schema.Types.ObjectId
const preferences = new Schema({ city: String, reminders: { type: Boolean, default: true }, bookingUpdates: { type: Boolean, default: true }, refundUpdates: { type: Boolean, default: true } }, { _id: false })

export const User = model('User', new Schema({
  email: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  passwordHash: String,
  passwordChangedAt: Date,
  passwordReset: {
    type: new Schema({ digest: String, expiresAt: Date, requestedAt: Date }, { _id: false }),
    select: false,
  },
  googleId: { type: String, unique: true, sparse: true },
  emailVerifiedAt: Date,
  vendorSlug: String,
  isAdmin: { type: Boolean, default: false },
  suspendedAt: Date,
  accountOperation: { id: String, until: Date },
  favorites: { type: [String], default: [] },
  preferences: { type: preferences, default: () => ({}) },
}, { timestamps: true }))

export const PendingSignup = model('PendingSignup', new Schema({
  email: { type: String, required: true, unique: true },
  challengeId: { type: String, required: true, unique: true },
  name: String,
  passwordHash: String,
  existingUser: objectId,
  googleId: String,
  codeDigest: { type: String, required: true },
  attempts: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
  resendAt: { type: Date, required: true },
}))

export const Session = model('Session', new Schema({
  digest: { type: String, unique: true, required: true },
  user: { type: objectId, required: true, index: true },
  method: String,
  createdAt: Date,
  expiresAt: { type: Date, expires: 0, required: true },
}))

export const Booking = model('Booking', new Schema({
  user: { type: objectId, required: true, index: true },
  requestId: { type: String, required: true },
  car: { type: Schema.Types.Mixed, required: true },
  pickup: String,
  dropoff: String,
  pickupArea: String,
  dropoffArea: String,
  start: String,
  end: String,
  startTime: String,
  endTime: String,
  mode: String,
  driverCharge: Number,
  fare: Schema.Types.Mixed,
  driver: Schema.Types.Mixed,
  days: Number,
  fee: Number,
  amount: Number,
  coupon: String,
  paymentMethod: { type: String, enum: ['card', 'arrival'], default: 'card' },
  checkoutPresentation: { type: String, enum: ['hosted', 'embedded'], default: 'hosted' },
  status: { type: String, enum: ['Payment pending','Awaiting vendor','Confirmed','Canceled'], default: 'Payment pending' },
  stripeSession: String,
  checkoutExpiresAt: Date,
  paidAt: Date,
  vendorConfirmedAt: Date,
  vendorConfirmedBy: objectId,
  specialRequests: { type: String, maxlength: 500 },
  replacement: Schema.Types.Mixed,
  specialDecision: Schema.Types.Mixed,
  pickupUpdate: Schema.Types.Mixed,
  tripChange: Schema.Types.Mixed,
  approvedChanges: [{ kind: String, details: String, note: String, amount: Number, at: Date }],
  changePaymentAt: Date,
  rideStage: { type: String, enum: ['confirmed', 'en_route', 'arrived', 'otp_verified', 'in_progress', 'completed', 'settled'] },
  rideUpdatedAt: Date,
  ratedAt: Date,
  otpFailures: { type: Number, default: 0 },
  reschedule: {
    start: String, startTime: String, end: String, endTime: String,
    status: String, requestedAt: Date, decidedAt: Date,
  },
  paymentIntent: String,
  canceledAt: Date,
  cancellationReason: String,
  driverRecord: objectId,
  voiceCall: { type: new Schema({
    id: String, caller: String, offer: String, answer: String, expiresAt: Date,
  }, { _id: false }), select: false },
  messages: [{ sender: { type: String, enum: ['vendor','customer','system'] }, text: String, at: Date }],
  refundId: String,
  refundStatus: String,
  refundAmount: Number,
  refundedAt: Date,
}, { timestamps: true }).index({ user: 1, requestId: 1 }, { unique: true }))

export const Document = model('IdentityDocument', new Schema({
  user: { type: objectId, required: true },
  kind: { type: String, required: true },
  filename: String,
  mime: String,
  cipher: { type: Buffer, select: false },
  iv: { type: Buffer, select: false },
  tag: { type: Buffer, select: false },
}, { timestamps: true }).index({ user: 1, kind: 1 }, { unique: true }))

export const Review = model('Review', new Schema({
  user: { type: objectId, required: true },
  booking: { type: objectId, required: true, unique: true },
  carId: String,
  carName: String,
  author: String,
  hiddenAt: Date,
  testReview: { type: Boolean, default: false },
  rating: Number,
  text: String,
}, { timestamps: true }))

export const SupportRequest = model('SupportRequest', new Schema({
  vendor: String,
  status: { type: String, enum: ['New', 'In progress', 'Resolved'], default: 'New' },
  internalNote: String,
  vendorReply: String,
  vendorRepliedAt: Date,
  publicResolution: String,
  category: { type: String, enum: ['driver', 'vendor', 'ride'] },
  user: objectId,
  booking: objectId,
  name: String,
  email: String,
  message: String,
}, { timestamps: true }))
