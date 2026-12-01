import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { Booking } from '../models/customer.js'
import { fail } from '../http.js'

export const confirmedChat = { status: 'Confirmed', rideStage: { $nin: ['completed','settled'] } }

function scope(request) {
  if (!mongoose.isObjectIdOrHexString(request.params.id)) fail(404, 'Booking not found.')
  return { _id: request.params.id, ...(request.vendor
    ? { 'car.vendor': request.vendor.slug, user: { $ne: null } }
    : { user: request.user._id }) }
}
const role = request => request.vendor ? 'vendor' : 'customer'

export async function readCall(request, response) {
  const booking = await Booking.findOne({ ...scope(request), ...confirmedChat }).select('+voiceCall').lean()
  if (!booking) fail(404, 'Confirmed ride chat is unavailable.')
  const call = booking.voiceCall
  response.json({ call: call?.expiresAt > new Date() ? call : null })
}

export async function writeCall(request, response) {
  const { action, id, sdp } = request.body
  if (!['offer','answer','end'].includes(action)) fail(400, 'Invalid call action.')
  if (action !== 'end' && (typeof sdp !== 'string' || !/^v=0\r?\n/.test(sdp) || sdp.length > 24000 || !/^m=audio /m.test(sdp) || /^m=(?!audio )/m.test(sdp))) {
    fail(400, 'Invalid audio call description.')
  }
  const now = new Date()
  const query = { ...scope(request), ...confirmedChat }
  let update
  let callId = id
  if (action === 'offer') {
    callId = randomUUID()
    query.$or = [{ voiceCall: null }, { 'voiceCall.expiresAt': { $lte: now } }]
    update = { $set: { voiceCall: { id: callId, caller: role(request), offer: sdp, expiresAt: new Date(+now + 90000) } } }
  } else {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail(400, 'Invalid call ID.')
    query['voiceCall.id'] = id
    query['voiceCall.expiresAt'] = { $gt: now }
    if (action === 'answer') {
      query['voiceCall.caller'] = { $ne: role(request) }
      query['voiceCall.answer'] = null
      update = { $set: { 'voiceCall.answer': sdp, 'voiceCall.expiresAt': new Date(+now + 7200000) } }
    } else update = { $unset: { voiceCall: '' } }
  }
  if (!(await Booking.updateOne(query, update)).matchedCount) fail(409, 'This call is no longer available, or a call is already in progress.')
  response.json({ id: callId })
}
