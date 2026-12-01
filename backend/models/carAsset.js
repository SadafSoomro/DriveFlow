import mongoose from 'mongoose'
const { Schema } = mongoose
export const CarAsset = mongoose.model('CarAsset', new Schema({
  car: { type: Schema.Types.ObjectId, required: true, index: true },
  type: { type: String, enum: ['image','registration'], required: true },
  cloudinaryId: String, cloudinaryUrl: String,
  filename: String, mime: String, bytes: { type: Buffer, select: false }, iv: { type: Buffer, select: false }, tag: { type: Buffer, select: false },
}, { timestamps: true }))

