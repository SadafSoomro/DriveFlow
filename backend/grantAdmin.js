import './env.js'
import mongoose from 'mongoose'
import { User } from './models/customer.js'

const [address, command = 'grant'] = process.argv.slice(2)
if (!address?.includes('@') || !['grant','revoke'].includes(command)) throw new Error('Usage: npm run admin:access -- <verified-email> [grant|revoke]')
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
try {
  const result = await User.updateOne({
    email: address.trim().toLowerCase(),
    suspendedAt: null,
    $or: [{ emailVerifiedAt: { $type: 'date' } }, { googleId: { $type: 'string' } }],
  }, { $set: { isAdmin: command === 'grant' } })
  if (!result.matchedCount) throw new Error('A matching active, verified account was not found.')
  console.log(command === 'grant' ? 'Administrator access granted.' : 'Administrator access revoked.')
} finally { await mongoose.disconnect() }

