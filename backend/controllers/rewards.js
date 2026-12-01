import { Booking } from '../models/customer.js'
import { rideCoupons } from '../../shared/rental.js'

export async function rewardAccount(userId) {
  const rides = await Booking.countDocuments({ user: userId, status: 'Confirmed', rideStage: 'settled', paidAt: { $type: 'date' } })
  const points = rides * 100
  return { rides, points, coupons: rideCoupons.map(coupon => ({ ...coupon, available: points >= coupon.points })) }
}

export async function rewards(request, response) {
  response.json(await rewardAccount(request.user._id))
}
