import './env.js'
import mongoose from 'mongoose'
import { Vendor } from './models/vendor.js'

const [slug] = process.argv.slice(2)
if (!slug) throw new Error('Usage: npm run vendor:verify -- <vendor-slug>')
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
try {
  const result = await Vendor.updateOne({ slug, demo: { $ne: true }, verifiedAt: null }, { $set: { verifiedAt: new Date() } })
  if (!result.matchedCount) throw new Error('No unverified real vendor matches that slug.')
  console.log('Vendor marked verified.')
} finally { await mongoose.disconnect() }
