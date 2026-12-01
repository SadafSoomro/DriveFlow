import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { Booking, SupportRequest } from '../models/customer.js'
import { Vendor } from '../models/vendor.js'
import { Car } from '../models/car.js'
import { VendorDriver } from '../models/vendorOperations.js'
import { fail, text } from '../http.js'
import { rentalAreas, rentalTimestamp } from '../../shared/rental.js'
import { integer, optional, one } from './catalog.js'
import { reserveDriverSlot } from './vendorDrivers.js'
import { ownedBooking } from './bookings.js'
import { applyReplacement } from './vendorOperations.js'

const preDispatch = { status: { $in: ['Awaiting vendor','Confirmed'] }, rideStage: { $in: ['confirmed',null] } }
const activeTrip = { status:'Confirmed', rideStage:'in_progress' }
const key = request => {
  if (!mongoose.isObjectIdOrHexString(request.params.id)) fail(404,'Booking not found.')
  return request.params.id
}
const scope = request => ({ _id:key(request), ...(request.vendor ? {'car.vendor': request.vendor.slug} : {user:request.user._id}) })
const stamp = () => new Date()
const entry = (message,sender='system') => ({sender,text:message,at:stamp()})
const push = message => ({ messages: { $each:[message], $slice:-200 } })

async function update(filter, fields, message, response) {
  const changed = await Booking.updateOne(filter, { $set:fields, ...(message ? { $push:push(message) } : {}) })
  if (!changed.matchedCount) fail(409,'This booking changed. Refresh and try again.')
  response.sendStatus(204)
}
const decision = request => one(request.body.decision,'decision',['accept','decline'])
const idMatch = (field, request, status) => ({ [field+'.id']: text(request.body.id,'request reference',80), [field+'.status']: status })

export async function proposeReplacement(request,response) {
  const {carId,driverId} = request.body
  if (!carId && !driverId) fail(400,'Select a different car or driver.')
  const filter = { ...scope(request), ...preDispatch, 'replacement.status':{ $ne:'pending' }, 'reschedule.status':{ $ne:'requested' } }
  const booking = await Booking.findOne(filter).lean()
  if (!booking?.user || rentalTimestamp(booking.start,booking.startTime) <= Date.now()) fail(409,'The booking cannot be changed before pickup.')
  const car = await Car.findOne({ id:carId ? text(carId,'car ID',80) : booking.car.id, vendor:request.vendor.slug, archivedAt:null }).select('id name photo photoUrl images seats transmission fuel driver').lean()
  if (!car || car.seats < (booking.car.seats || 2)) fail(400,'Choose a compatible car.')
  const driver = driverId && mongoose.isObjectIdOrHexString(driverId)
    ? await VendorDriver.findOne({ _id:driverId,vendor:request.vendor.slug,active:true }).select('name').lean() : null
  if (driverId && !driver) fail(400,'Choose an active driver.')
  if (car.id === booking.car.id && (!driver || String(booking.driverRecord) === String(driver._id))) fail(400,'Choose a different car or driver.')
  const {driver:defaultDriver,_id,...preview}=car
  const replacement = { id:randomUUID(), status:'pending', carId:car.id, driverId:driver ? String(driver._id) : '',
    car:preview, driverName:driver?.name || (car.id === booking.car.id ? booking.driver?.name : defaultDriver?.name),
    note:optional(request.body.note,'replacement note',300), amount:integer(request.body.amount ?? 0,'replacement surcharge',0,1000000), requestedAt:stamp() }
  await update(filter,{replacement},entry('The vendor proposed a replacement. Open the booking to review the terms and accept or decline.'),response)
}

export async function withdrawReplacement(request,response) {
  await update({...scope(request),...idMatch('replacement',request,'pending')},{'replacement.status':'withdrawn','replacement.decidedAt':stamp()},entry('The vendor withdrew the replacement proposal.'),response)
}

export async function decideReplacement(request,response) {
  const action=decision(request)
  if (action==='decline') return update({...scope(request),...idMatch('replacement',request,'pending')},{'replacement.status':'declined','replacement.decidedAt':stamp()},entry('The customer declined the replacement.'),response)
  const booking=await ownedBooking(request)
  if (!booking.replacement || booking.replacement.id !== request.body.id || booking.replacement.status!=='pending') fail(409,'This replacement is no longer pending.')
  if (booking.replacement.amount > 0 && request.body.approveExtra !== true) fail(400,'Confirm the replacement surcharge before approving.')
  const vendor=await Vendor.findOne({slug:booking.car.vendor,archivedAt:null}).lean()
  if (!vendor) fail(409,'The vendor is no longer available.')
  request.vendor=vendor
  await applyReplacement(request,response,booking.replacement)
}

export async function specialRequestDecision(request,response) {
  const action=one(request.body.action,'special request decision',['approve','decline','quote'])
  const note=optional(request.body.note,'special request note',300)
  const amount=action==='quote'?integer(request.body.amount,'quoted amount',1,1000000):0
  const status={approve:'approved',decline:'declined',quote:'quoted'}[action]
  const booking=await Booking.findOne({...scope(request),...preDispatch}).select('specialRequests').lean()
  if (!booking?.specialRequests?.trim()) fail(409,'There is no special request to review.')
  await update({...scope(request),...preDispatch,'specialDecision.status':{$nin:['approved','accepted']}},
    {specialDecision:{id:randomUUID(),status,note,amount,decidedAt:stamp()}},entry('The vendor responded to your special request.'),response)
}

export async function pickupUpdate(request,response) {
  const eta=integer(request.body.eta,'ETA in minutes',0,360)
  const updateFields={eta,landmark:optional(request.body.landmark,'pickup landmark',150),
    instructions:optional(request.body.instructions,'pickup instructions',300),plate:optional(request.body.plate,'vehicle plate',35),at:stamp()}
  await update({...scope(request),status:'Confirmed',rideStage:{$in:['confirmed','en_route','arrived',null]}},
    {pickupUpdate:updateFields},entry('The vendor updated your pickup instructions.'),response)
}

export async function requestTripChange(request,response) {
  const kind=one(request.body.kind,'trip change',['Extra stop','Waiting time','Drop-off change'])
  const booking=await ownedBooking(request)
  const details=kind==='Drop-off change'
    ? one(request.body.dropoffArea,'drop-off area',(rentalAreas[booking.dropoff]||[]).filter(area=>area!==booking.dropoffArea))
    : kind==='Waiting time' ? String(integer(request.body.minutes,'additional wait',5,180))+' minutes' : text(request.body.details,'stop details',250)
  await update({...scope(request),...activeTrip,'tripChange.status':{$nin:['requested','quoted']}},
    {tripChange:{id:randomUUID(),kind,details,minutes:kind==='Waiting time'?request.body.minutes:undefined,status:'requested',requestedAt:stamp()}},
    entry('The customer requested a trip change.'),response)
}

export async function quoteTrip(request,response) {
  const action=one(request.body.action,'trip response',['quote','decline'])
  const amount=action==='quote'?integer(request.body.amount,'quoted amount',0,1000000):0
  await update({...scope(request),...activeTrip,...idMatch('tripChange',request,'requested')},
    {'tripChange.status':action==='quote'?'quoted':'declined','tripChange.amount':amount,
      'tripChange.note':optional(request.body.note,'trip change note',300),'tripChange.quotedAt':stamp()},
      entry('The vendor responded to your trip change request.'),response)
}

export async function decideQuote(request,response) {
  const field=one(request.params.kind,'quote type',['specialDecision','tripChange'])
  const action=decision(request), isTrip=field==='tripChange'
  const match={...scope(request),...(isTrip?activeTrip:preDispatch),...idMatch(field,request,'quoted')}
  if (action==='decline') return update(match,{[field+'.status']:'declined',[field+'.decidedAt']:stamp()},entry('The customer declined the quote.'),response)
  await Booking.db.transaction(async session=>{
    const booking=await Booking.findOne(match).session(session)
    if (!booking) fail(409,'This quote is no longer available.')
    const quote=booking[field]
    const changes={[field+'.status']:'accepted',[field+'.decidedAt']:stamp()}
    if (isTrip && quote.kind==='Drop-off change') changes.dropoffArea=quote.details
    if (isTrip && quote.kind==='Waiting time') {
      const next = new Date(rentalTimestamp(booking.end,booking.endTime) + quote.minutes * 60000 + 18000000).toISOString().slice(0,16)
      if (booking.driverRecord) await reserveDriverSlot({ id:booking.driverRecord, vendor:booking.car.vendor, bookingId:booking._id, schedule:{ start:booking.start,startTime:booking.startTime,end:next.slice(0,10),endTime:next.slice(11) },session })
      const previous = booking.end + 'T' + booking.endTime
      const held = await Car.updateOne({ id:booking.car.id,'reservations.booking':booking._id,
        reservations:{$not:{$elemMatch:{booking:{$ne:booking._id},start:{$lt:next},end:{$gt:previous}}}},
      },{$set:{'reservations.$[ride].end':next}},{session,arrayFilters:[{'ride.booking':booking._id}]})
      if (!held.matchedCount) fail(409,'The car is unavailable for additional waiting time.')
      changes.end=next.slice(0,10)
      changes.endTime=next.slice(11)
    }
    const approved={ kind:isTrip?quote.kind:'Special request', details:isTrip?quote.details:booking.specialRequests, note:quote.note, amount:quote.amount, at:stamp() }
    await Booking.updateOne(match,{ $set:changes,$push:{...push(entry('The customer accepted the quote. Any extra amount is payable to the vendor.')),approvedChanges:approved} },{session})
  })
  response.sendStatus(204)
}

export async function recordExtrasPaid(request,response) {
  await update({...scope(request),status:'Confirmed',rideStage:{$in:['completed','settled']},'approvedChanges.amount':{$gt:0},changePaymentAt:null},
    {changePaymentAt:stamp()},entry('The vendor recorded payment of your approved extras.'),response)
}

export async function complaints(request,response) {
  const items=await SupportRequest.find({vendor:request.vendor.slug,category:{$in:['driver','vendor','ride']},booking:{$ne:null}})
    .select('category booking message status vendorReply vendorRepliedAt publicResolution createdAt').sort({createdAt:-1}).limit(100).lean()
  response.json(items)
}

export async function replyComplaint(request,response) {
  const reply=text(request.body.reply,'complaint response',1500)
  const changed=await SupportRequest.updateOne({_id:key(request),vendor:request.vendor.slug,category:{$in:['driver','vendor','ride']},booking:{$ne:null},status:{$ne:'Resolved'}},
    {$set:{vendorReply:reply,vendorRepliedAt:stamp(),status:'In progress'}})
  if (!changed.matchedCount) fail(409,'This complaint is unavailable or already resolved.')
  response.sendStatus(204)
}

