import './env.js'
import mongoose from 'mongoose'
import { User } from './models/customer.js'
import { Vendor } from './models/vendor.js'

const [slug, email] = process.argv.slice(2)
if (!slug || !email) throw new Error('Usage: npm run vendor:grant -- <vendor-slug> <verified-account-email>')
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
try {
  if (!(await Vendor.exists({ slug }))) throw new Error('Vendor slug was not found.')
  const result = await User.updateOne({
    email: email.trim().toLowerCase(),
    $and: [
      { $or: [{ emailVerifiedAt: { $type: 'date' } }, { googleId: { $type: 'string' } }] },
      { $or: [{ vendorSlug: null }, { vendorSlug: slug }] },
    ],
  }, { $set: { vendorSlug: slug } })
  if (!result.matchedCount) throw new Error('A matching verified account without conflicting vendor access was not found.')
  console.log('Vendor booking access granted.')
} finally { await mongoose.disconnect() }
