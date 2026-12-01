import React, { useContext, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { loadStripe } from '@stripe/stripe-js/pure'

import { ArrowLeft, ArrowRight, Bell, Building, Building2, ChevronDown, Search, Tag, Zap, CalendarDays, CarFront, Check, ClipboardList, CreditCard, Clock, Copy, Download, Eye, EyeOff, LogIn, Mail, Hourglass, Info as InfoIcon, Play, RefreshCw, Wallet, XCircle, FileText, Headset, Heart, LockKeyhole, MapPin, MessageCircle, ShieldCheck, Store, Star, UserRound } from 'lucide-react'
import { Card, CarPhoto, ResourceStatus, SiteContext, HowSteps, Testimonials } from './App'
import { CustomerRideUpdates, VendorRideControls } from './RideCollaboration'
import { BookingConversation, canUseRideChat, VendorBookingTools } from './VendorOperations'
import { PersonalRecommendations } from './Assistant'
import { api, safeNext, useResource } from './api'
import { cities, money } from '../../shared/data.js'
import { applyTripDiscount, pakistanDate, rentalAreas, rentalDays, rentalLocation, rentalTimestamp, tripFare, tripSchedule } from '../../shared/rental.js'

const stripeClients = new Map()
function stripeClient(key) {
  if (!stripeClients.has(key)) {
    stripeClients.set(key, loadStripe(key).then(client => {
      if (!client) throw new Error('Stripe did not load.')
      return client
    }).catch(error => { stripeClients.delete(key); throw error }))
  }
  return stripeClients.get(key)
}

const stages = ['Details', 'Documents', 'Payment', 'Confirmation']
const documentTypes = [['cnic-front', 'CNIC Front'], ['cnic-back', 'CNIC Back']]
const tripLabels = { within: 'Within City', between: 'City to City' }
const rideTimeline = ['Booking Submitted', 'Awaiting Vendor Confirmation', 'Booking Confirmed', 'Driver On The Way', 'Driver Arrived', 'OTP Verification', 'Ride In Progress', 'Ride Completed', 'Payment Settled', 'Rate Your Experience']
const vendorRideActions = {
  confirmed: ['en_route', 'Driver On The Way'], en_route: ['arrived', 'Driver Arrived'], arrived: ['otp_verified', 'Verify Ride OTP'],
  otp_verified: ['in_progress', 'Start Ride'], in_progress: ['completed', 'Complete Ride'], completed: ['settled', 'Settle Payment'],
}
const bookingReference = id => 'DF-' + id.slice(-8).toUpperCase()
const formatDate = date => new Date(date + 'T10:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function useAction() {
  const [state, setState] = useState({ busy: false, error: '', message: '' })
  async function run(callback, message = '') {
    setState({ busy: true, error: '', message: '' })
    try {
      const result = await callback()
      setState({ busy: false, error: '', message })
      return result
    } catch (error) {
      setState({ busy: false, error: error.message, message: '', blockingBookings: error.blockingBookings })
    }
  }
  return { ...state, run }
}

function ActionNotice({ action }) {
  if (action.error) return <p className="page-error" role="alert">{action.error}</p>
  if (action.message) return <p className="contact-status" role="status">{action.message}</p>
  return null
}

function submitForm(event, action, callback, message) {
  event.preventDefault()
  const values = Object.fromEntries(new FormData(event.currentTarget))
  action.run(() => callback(values), message)
}

function Progress({ stage, withinCity = false }) {
  return <ol className="progress">{stages.map((label, index) => withinCity && index === 1 ? null :
    <li key={label} className={stage === index ? 'current' : stage > index ? 'complete' : ''} aria-current={stage === index ? 'step' : undefined}><span>{stage > index ? <Check size={15}/> : index + (withinCity && index > 1 ? 0 : 1)}</span>{label}</li>
  )}</ol>
}

function Summary({ booking }) {
  return <aside className="panel summary"><h3>Price Breakdown</h3>
    <div className="line-item"><span>{booking.fare ? 'Vehicle fare' : 'Rental'}</span><strong>PKR {money(booking.fare?.vehicle ?? booking.days * booking.car.price)}</strong></div>
    {(booking.fare?.estimatedKm || booking.fare?.billableHours) && <p><small>{[booking.fare.estimatedKm && booking.fare.estimatedKm + ' estimated km', booking.fare.billableHours && booking.fare.billableHours + ' billable hours'].filter(Boolean).join(' ? ')}</small></p>}
    {booking.fare && <div className="line-item"><span>{booking.pickup === booking.dropoff ? 'Within-city route' : 'City-to-city route'}</span><strong>PKR {money(booking.fare.routeCharge)}</strong></div>}
    {!!booking.fare?.tolls && <div className="line-item"><span>Toll allowance</span><strong>PKR {money(booking.fare.tolls)}</strong></div>}
    {!!booking.driverCharge && <div className="line-item"><span>Driver</span><strong>PKR {money(booking.driverCharge)}</strong></div>}
    <div className="line-item"><span>Service Fee</span><strong>PKR {money(booking.fee)}</strong></div>
    {!!booking.fare?.discount && <div className="line-item"><span>Discount ({booking.coupon})</span><strong>? PKR {money(booking.fare.discount)}</strong></div>}
    <div className="line-item total"><strong>Total Payable</strong><strong>PKR {money(booking.amount)}</strong></div>
  </aside>
}

function Rental({ booking, showVehicle = true }) {
  return <>{showVehicle && <div className="vehicle-mini"><CarPhoto car={booking.car}/><div><strong>{booking.car.name} {booking.car.year}</strong><p>{booking.car.category} · {booking.mode}</p></div></div>}
    {booking.driver && <div className="line-item"><span><UserRound size={17}/> {booking.driver.illustrative ? 'Sample driver assignment' : 'Assigned Driver'}</span><strong>{booking.driver.name} · {booking.driver.vehicleReference}</strong></div>}
    <div className="rental-points">
      <div><MapPin/><span><strong>Pickup</strong><br/>{rentalLocation(booking.pickup, booking.pickupArea)}<br/>{formatDate(booking.start)} · {booking.startTime}</span></div>
      <div><MapPin/><span><strong>Drop-off</strong><br/>{rentalLocation(booking.dropoff, booking.dropoffArea)}<br/>{formatDate(booking.end)} · {booking.endTime}</span></div>
    </div></>
}

function FileUpload({ kind, label, current, onSaved }) {
  const action = useAction()
  function upload(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    action.run(async () => {
      if (file.size > 3145728) throw new Error('Choose a file under 3 MB.')
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = () => reject(new Error('This file could not be read.'))
        reader.readAsDataURL(file)
      })
      const saved = await api('/account/documents/' + kind, { method: 'PUT', body: { filename: file.name, data } })
      onSaved(saved)
    })
  }
  return <div className="file-field"><label><strong>{label}</strong><input type="file" accept={kind === 'selfie' ? '.jpg,.jpeg,.png' : '.jpg,.jpeg,.png,.pdf'} disabled={action.busy} onChange={upload}/></label>
    {action.busy && <small role="status">Uploading…</small>}{current && <span><Check size={16}/> {current.filename}</span>}<ActionNotice action={action}/>
  </div>
}

function DocumentFiles({ resource, saved, onSaved }) {
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const files = [...(resource.data || []), ...saved]
  return documentTypes.map(([kind, label]) => <FileUpload key={kind} kind={kind} label={label} current={files.findLast(item => item.kind === kind)} onSaved={onSaved}/>)
}

export function Booking() {
  const { id } = useParams()
  const { cars, fleet } = useContext(SiteContext)
  const [params] = useSearchParams()
  if (fleet.loading || fleet.error) return <main className="wrap page"><ResourceStatus resource={fleet}/></main>
  const car = cars.find(item => item.id === id)
  if (!car) return <main className="wrap page"><h1>Car unavailable</h1><Link className="button" to="/cars">Browse Cars</Link></main>
  return <Checkout key={id + params.toString()} car={car} params={params}/>
}

function Checkout({ car, params }) {
  const navigate = useNavigate()
  const [stage, setStage] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState('arrival')
  const [coupon, setCoupon] = useState('')
  const rewards = useResource('/account/rewards')
  const [cardCheckout, setCardCheckout] = useState(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [saved, setSaved] = useState([])
  const [scheduleReference] = useState(Date.now)
  const pickupCity = params.get('pickup') || params.get('location')
  const dropoffCity = params.get('return') || params.get('returnLocation') || (car.tripTypes?.length === 1 && car.tripTypes[0] === 'between' ? cities.find(city => city !== (pickupCity || car.location)) : null)
  const [details, setDetails] = useState(() => ({
    pickup: cities.includes(pickupCity) ? pickupCity : car.location,
    dropoff: cities.includes(dropoffCity) ? dropoffCity : car.location,
    pickupArea: rentalAreas[cities.includes(pickupCity) ? pickupCity : car.location]?.includes(params.get('pickupArea')) ? params.get('pickupArea') : '',
    dropoffArea: rentalAreas[cities.includes(dropoffCity) ? dropoffCity : car.location]?.includes(params.get('dropoffArea')) ? params.get('dropoffArea') : '',
    start: params.get('start') || pakistanDate(1),
    mode: 'With Driver',
    specialRequests: '',
    duration: '24',
  }))
  const withinCity = details.pickup === details.dropoff
  const documents = useResource(withinCity ? null : '/account/documents')
  const capabilities = useResource('/capabilities')
  const cardKey = capabilities.data?.stripePublishableKey
  useEffect(() => {
    if (cardKey) stripeClient(cardKey).catch(() => {})
  }, [cardKey])
  const action = useAction()
  const supported = car.tripTypes?.includes(withinCity ? 'within' : 'between')
  const hourlyRide = withinCity && car.pricing?.hourly > 0
  const schedule = tripSchedule(withinCity ? undefined : details.start, scheduleReference, hourlyRide ? Number(details.duration) : 24)
  const days = rentalDays(schedule.start, schedule.startTime, schedule.end, schedule.endTime)
  const validDates = (withinCity || (Boolean(details.start) && details.start >= pakistanDate())) && rentalTimestamp(schedule.start, schedule.startTime) > Date.now()
  const validRoute = rentalAreas[details.pickup]?.includes(details.pickupArea) && rentalAreas[details.dropoff]?.includes(details.dropoffArea) && (!withinCity || details.pickupArea !== details.dropoffArea)
  const valid = validDates && validRoute && supported && car.driverDailyRate > 0
  const fare = applyTripDiscount(tripFare({ ...details, ...schedule, car, days }), rewards.data?.coupons.find(item => item.code === coupon && item.available))
  const booking = { ...details, ...schedule, car, days, fare, coupon, driverCharge: fare.driver, fee: fare.fee, amount: fare.amount }
  const complete = documentTypes.every(([kind]) => [...(documents.data || []), ...saved].some(doc => doc.kind === kind))
  function update(event) {
    const { name, value } = event.target
    setDetails(previous => {
      if (name === 'tripType') return { ...previous, dropoff: value === 'within' ? previous.pickup : cities.find(city => city !== previous.pickup), dropoffArea: '' }
      if (name === 'pickup') {
        const dropoff = previous.pickup === previous.dropoff ? value : previous.dropoff === value ? previous.pickup : previous.dropoff
        return { ...previous, pickup: value, dropoff, pickupArea: '', dropoffArea: dropoff === previous.dropoff ? previous.dropoffArea : '' }
      }
      if (name === 'dropoff') return { ...previous, dropoff: value, dropoffArea: '' }
      return { ...previous, [name]: value }
    })
    setRequestId(crypto.randomUUID())
  }
  function checkout(method) {
    action.run(async () => {
      const result = await api('/bookings/checkout', { method: 'POST', body: { ...details, ...schedule, carId: car.id, requestId, coupon, paymentMethod: method, checkoutPresentation: method === 'card' ? 'embedded' : 'hosted' } })
      if (method === 'card') setCardCheckout(result)
      else navigate('/booking-result/' + result.booking.id)
    })
  }
  function closeCardCheckout() {
    action.run(async () => {
      await api('/bookings/' + cardCheckout.booking.id + '/cancel', { method: 'POST' })
      setCardCheckout(null)
      setPaymentMethod('arrival')
      setRequestId(crypto.randomUUID())
    })
  }
  const [title, caption, StepIcon] = [
    ['Rental Details', 'Choose your pickup and drop-off locations.', ClipboardList],
    ['Upload CNIC', 'Verify your identity for a city-to-city ride.', ShieldCheck],
    ['Payment', 'Choose how you want to pay for your ride.', Wallet],
  ][stage]
  return <main className="booking-status-page checkout-stage-page"><div className="wrap checkout booking-status-wrap">
    <Progress stage={stage} withinCity={withinCity}/>
    <article className="booking-status-card">
      <header className="booking-status-header"><div className="booking-status-banner">
        <span className="booking-status-symbol"><StepIcon size={36}/></span><div><h1>{title}</h1><p>{caption}</p></div>
        <span className="checkout-stage-trip">{withinCity ? "Within City" : "City to City"}</span>
      </div></header>
      <div className="booking-status-body"><BookingStatusVehicle booking={booking}/>
    {stage === 0 && <form onSubmit={event => { event.preventDefault(); if (valid) setStage(withinCity ? 2 : 1) }}>
      <div className="checkout-grid"><section className="panel detail-book">
        <h2>Trip Details</h2>
        <label>Trip Type<select name="tripType" value={withinCity ? 'within' : 'between'} onChange={update}><option value="within">Within City</option><option value="between">City to City</option></select></label>
        <div className="rental-form-times">
          <label>Pickup City<select name="pickup" value={details.pickup} onChange={update}>{cities.map(city => <option key={city}>{city}</option>)}</select></label>
          <label>Drop-off City<select name="dropoff" value={details.dropoff} onChange={update} disabled={withinCity}>{cities.filter(city => withinCity ? city === details.pickup : city !== details.pickup).map(city => <option key={city}>{city}</option>)}</select></label>
          {[['pickup', 'Pickup Area'], ['dropoff', 'Drop-off Area']].map(([name, label]) => <label key={name}>{label}<select name={name + 'Area'} value={details[name + 'Area']} onChange={update} required><option value="">Select area</option>{rentalAreas[details[name]]?.map(area => <option key={area}>{area}</option>)}</select></label>)}
          {hourlyRide && <label>Rental duration<select name="duration" value={details.duration} onChange={update}>{[1,2,3,4,6,8,12,24].map(hours => <option key={hours} value={hours}>{hours} {hours === 1 ? 'hour' : 'hours'}</option>)}</select></label>}
          {!withinCity && <label>Pickup Date<input name="start" type="date" min={pakistanDate()} required value={details.start} onChange={update}/></label>}
        </div>
        <p>{car.driverDailyRate > 0 ? 'All rentals include a driver.' : 'A driver is unavailable for this car.'}</p>
        <label>Special Requests <textarea name="specialRequests" rows="3" maxLength={500} value={details.specialRequests} onChange={update} placeholder="Extra luggage, child seat, or other requirements"/></label>
        <small>The vendor reviews requests before confirming the ride.</small>
        {!supported && <p className="page-error" role="alert">This vendor supports {car.tripTypes?.map(type => tripLabels[type]).join(' and ') || 'no trip types'}. Choose a supported trip or another car.</p>}
        {!validDates && <p className="page-error" role="alert">{withinCity ? 'Pickup time expired. Refresh to see the next pickup window.' : 'Choose today or a future pickup date.'}</p>}
        {withinCity && details.pickupArea && details.pickupArea === details.dropoffArea && <p className="page-error" role="alert">Choose a different drop-off area for a within-city trip.</p>}
      </section>{validDates && validRoute ? <Summary booking={booking}/> : <aside className="panel summary"><h3>Price Breakdown</h3><p>Select your pickup and drop-off areas to see the total fare.</p></aside>}</div>
      <div className="checkout-actions"><button className="button" disabled={!valid}>{withinCity ? 'Continue to Payment' : 'Continue to CNIC'} <ArrowRight size={17}/></button></div>
    </form>}
    {stage === 1 && <section className="panel"><h2>Upload CNIC</h2>
      <div className="checkout-grid"><div>{capabilities.loading || capabilities.error
        ? <ResourceStatus resource={capabilities}/>
        : capabilities.data.documents
          ? <DocumentFiles resource={documents} saved={saved} onSaved={file => setSaved(list => [...list.filter(item => item.kind !== file.kind), file])}/>
          : <p className="page-error" role="alert">Secure document storage is unavailable.</p>}</div>
        <aside className="callout"><h3><ShieldCheck size={18}/> City-to-city verification</h3><p>Upload the front and back of your CNIC as JPEG, PNG or PDF files up to 3 MB each. Files are encrypted in storage.</p></aside>
      </div>
      <div className="checkout-actions"><button className="button muted" onClick={() => setStage(0)}>Back</button><button className="button" disabled={!complete || !capabilities.data?.documents} onClick={() => setStage(2)}>Continue to Payment <ArrowRight size={16}/></button></div>
    </section>}
    {stage === 2 && <div className="checkout-grid"><section className="panel checkout-stage-payment"><h2>Payment Method</h2><Rental booking={booking} showVehicle={false}/>
      {!!rewards.data?.coupons.some(item => item.available) && <label className="file-field">Coupon<select value={coupon} disabled={action.busy || Boolean(cardCheckout)} onChange={event => { setCoupon(event.target.value); setRequestId(crypto.randomUUID()) }}><option value="">No coupon</option>{rewards.data.coupons.filter(item => item.available).map(item => <option key={item.code} value={item.code}>{item.code} ? {item.percent}% off vehicle fare</option>)}</select></label>}
      <label className="payment"><input type="radio" name="payment" checked={paymentMethod === 'card'} disabled={action.busy || Boolean(cardCheckout) || !capabilities.data?.embeddedCard} onChange={()=>{setPaymentMethod('card');checkout('card')}}/><CreditCard size={21}/><span><strong>Pay by Card</strong><small>{capabilities.data?.embeddedCard ? "Secure card payment" : "Currently unavailable"}</small></span></label>
      <label className="payment"><input type="radio" name="payment" checked={paymentMethod === 'arrival'} disabled={action.busy || Boolean(cardCheckout)} onChange={()=>{setPaymentMethod('arrival');setRequestId(crypto.randomUUID())}}/><Wallet size={21}/><span><strong>Pay on Arrival</strong><small>Pay when your ride arrives</small></span></label>
      <ActionNotice action={action}/>
      {paymentMethod === "card" && action.busy && !cardCheckout && <CardFormLoading/>}
      {cardCheckout && <EmbeddedCardForm checkout={cardCheckout}/>}
      <div className="checkout-actions">
        {cardCheckout ? <button className="button muted" disabled={action.busy} onClick={closeCardCheckout}>Cancel Card Checkout</button> : <>
          <button className="button muted" disabled={action.busy} onClick={() => setStage(withinCity ? 0 : 1)}>Back</button>
          {paymentMethod === 'arrival' ? <button className="button" disabled={action.busy} onClick={()=>checkout('arrival')}>{action.busy ? 'Confirming…' : 'Send Booking Request'}</button>
            : <button className="button" disabled={action.busy} onClick={()=>checkout('card')}>{action.busy ? 'Opening card form…' : 'Open Card Form'}</button>}
        </>}
      </div>
    </section><Summary booking={booking}/></div>}
    </div></article></div></main>
}

function CardFormLoading() {
  return <section className="embedded-card embedded-card-loading" aria-busy="true"><h3>Card Details</h3><p role="status">Opening the secure card form...</p><div aria-hidden="true"><span/><span/><span/></div></section>
}

function EmbeddedCardForm({ checkout }) {
  const container = React.useRef(null)
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let embedded
    async function initialize() {
      try {
        const stripe = await stripeClient(checkout.publishableKey)
        if (!active) return
        embedded = await stripe.createEmbeddedCheckoutPage({ clientSecret: checkout.clientSecret })
        if (!active) { embedded.destroy(); return }
        embedded.mount(container.current)
        setStatus('ready')
      } catch {
        if (active) setStatus('error')
      }
    }
    initialize()
    return () => { active = false; embedded?.destroy() }
  }, [checkout.clientSecret, checkout.publishableKey, attempt])
  return <section className="embedded-card"><h3>Card Details</h3>
    {status === "loading" && <p role="status">Loading secure card fields...</p>}
    {status === "error" && <div role="alert"><p>The secure card form could not load.</p><button type="button" className="button muted small" onClick={() => { setStatus("loading"); setAttempt(value => value + 1) }}>Retry Card Form</button></div>}
    <div ref={container}/></section>
}

export function BookingResult() {
  const { user, signOut } = useContext(SiteContext)
  const { id } = useParams()
  const resource = useResource('/bookings/' + encodeURIComponent(id))
  useEffect(() => {
    const timer = setInterval(resource.refresh, 15000)
    return () => clearInterval(timer)
  }, [resource.refresh])
  const action = useAction()
  const [params] = useSearchParams()
  const [copiedReference, setCopiedReference] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(() => params.get('cancel') === '1')
  const [cardCheckout, setCardCheckout] = useState(null)
  if (resource.loading || resource.error) return <main className="wrap page"><ResourceStatus resource={resource}/></main>
  const booking = resource.data
  if (!booking) return null
  const confirmed = booking.bookingStatus === 'Confirmed'
  const awaitingVendor = booking.bookingStatus === 'Awaiting vendor'
  const onArrival = booking.paymentMethod === 'arrival'
  const paid = booking.paymentStatus === 'Paid'
  const canceled = booking.bookingStatus === 'Canceled'
  const rebook = '/booking/' + booking.car.id + '?' + new URLSearchParams({ pickup: booking.pickup, return: booking.dropoff, pickupArea: booking.pickupArea || '', dropoffArea: booking.dropoffArea || '' })
  async function resume() {
    const result = await api('/bookings/' + id + '/checkout', { method: 'POST' })
    if (result.url) window.location.assign(result.url)
    else setCardCheckout(result)
  }
  async function cancel() {
    await api('/bookings/' + id + '/cancel', { method: 'POST' })
    setConfirmCancel(false)
    setCardCheckout(null)
    resource.refresh()
  }
  const refundLabels = { requested: 'Refund requested', pending: 'Refund pending', succeeded: 'Refund sent to original payment method', failed: 'Refund failed. Contact support.', canceled: 'Refund canceled. Contact support.', requires_action: 'Refund needs attention. Contact support.' }
  const title = confirmed ? 'Booking Confirmed' : awaitingVendor ? 'Awaiting Vendor Confirmation' : canceled ? 'Booking Canceled' : 'Payment Pending'
  const caption = confirmed ? 'The vendor has accepted your booking.' : awaitingVendor ? 'Your booking request has been sent to the vendor.' : canceled ? 'This booking has been canceled.' : 'Complete payment to send your ride request.'
  const statusLabel = awaitingVendor ? 'Pending Confirmation' : title
  const StatusIcon = confirmed ? Check : canceled ? XCircle : ClipboardList
  const reference = bookingReference(id)
  return <main className="booking-status-page"><div className="wrap checkout booking-status-wrap">
    <Progress stage={booking.bookingStatus === 'Payment pending' ? 2 : 3} withinCity={booking.pickup === booking.dropoff}/>
    <article className="booking-status-card">
      <header className="booking-status-header" data-status={booking.bookingStatus}>
        <div className="booking-status-banner"><span className="booking-status-symbol"><StatusIcon size={37}/></span>
          <div><h1>{title}</h1><p>{caption}</p></div><span className="booking-status-badge"><StatusIcon size={17}/>{statusLabel}</span>
        </div>
        <div className="booking-status-meta">
          <span>Booking ID <strong>{reference}</strong><button type="button" title="Copy booking ID" aria-label="Copy booking ID" onClick={async ()=>{
            try { await navigator.clipboard.writeText(reference); setCopiedReference('Booking ID copied.') }
            catch { setCopiedReference('Select the booking ID to copy it.') }
          }}><Copy size={16}/></button></span>
          <span>Total <strong className="booking-status-total">PKR {money(booking.amount)}</strong></span>
          {copiedReference && <small role="status">{copiedReference}</small>}
        </div>
      </header>
      <section className="booking-status-body">
        <BookingStatusSummary booking={booking} paid={paid} onArrival={onArrival} canceled={canceled}/>
    {booking.specialRequests && <p><strong>Special Requests</strong><br/>{booking.specialRequests}</p>}
    {booking.cancellationReason && <p><strong>Vendor cancellation reason</strong> {booking.cancellationReason}</p>}
    <RideTimeline booking={booking}/>
    {booking.pickupCode && <div className="callout"><strong>Ride OTP: {booking.pickupCode}</strong><p>Share this code with your driver after they arrive.</p></div>}
    {!canceled && (booking.canReschedule || booking.reschedule) && <RescheduleForm booking={booking} refresh={resource.refresh}/>}
    {awaitingVendor && <p className="booking-status-notice" role="status"><InfoIcon size={20}/> Your ride request has been sent to the vendor. Your booking will be confirmed once the vendor accepts it.</p>}
    {(confirmed || awaitingVendor) && onArrival && !paid && <p role="status"><strong>Payment pending · PKR {money(booking.amount)} due on arrival</strong></p>}
    {paid && <p role="status">{onArrival ? 'Payment collected.' : 'Card payment verified.'}</p>}
    {!confirmed && !canceled && cardCheckout && <EmbeddedCardForm checkout={cardCheckout}/>}
    {booking.refundStatus && <p role="status"><strong>{refundLabels[booking.refundStatus] || 'Refund processing'}</strong> · PKR {money(booking.refundAmount)}</p>}
    <ActionNotice action={action}/>
    {user?.vendorSlug && !paid && !confirmed && !awaitingVendor && !canceled && !onArrival && <p>Please log in as a user to book a ride.</p>}
    <div className="checkout-actions booking-status-actions">
      {!canceled && <button className="button" onClick={resource.refresh}><RefreshCw size={19}/> Refresh Ride Status</button>}
      <Link className="button muted" to="/account/history"><FileText size={19}/> Booking History</Link>
      {booking.canCancel && !confirmCancel && <button className="button booking-cancel" onClick={() => setConfirmCancel(true)}><XCircle size={19}/> Cancel Booking</button>}
      {(booking.paidAt || confirmed) && <a className="button" href={'/api/bookings/' + id + '/invoice'}><Download size={16}/> Download Invoice</a>}
      {canceled ? <Link className="button" to={rebook}>Rebook Ride</Link>
        : !paid && !confirmed && !awaitingVendor && !onArrival && <><button className="button muted" onClick={resource.refresh}>Check Payment Status</button>{user?.vendorSlug
          ? <button className="button" onClick={() => signOut('/login?next=%2Fcars')}>Sign in as a Customer</button>
          : <button className="button" disabled={action.busy} onClick={() => action.run(resume)}>Continue Payment</button>}</>}
      {booking.status === 'Completed' && <Link className="button muted" to={rebook}>Rebook Ride</Link>}
      {booking.canRetryRefund && <button className="button muted" disabled={action.busy} onClick={() => action.run(cancel)}>Retry Refund Request</button>}
      {booking.refundStatus && !['succeeded','failed','canceled'].includes(booking.refundStatus) && <button className="button muted" onClick={resource.refresh}>Refresh Refund Status</button>}
    </div>
    {confirmCancel && booking.canCancel && <div className="callout"><p>{onArrival ? 'Canceling releases the car and removes the amount due on arrival.' : paid ? 'Cancel this booking to request a refund to your original payment method.' : 'Canceling closes checkout and releases the car. If payment just cleared, a full refund will be requested before pickup.'}</p>
      <div className="checkout-actions"><button className="button muted" disabled={action.busy} onClick={() => setConfirmCancel(false)}>Keep Booking</button><button className="button" disabled={action.busy} onClick={() => action.run(cancel)}>Confirm Cancellation</button></div>
    </div>}
    <CustomerRideUpdates booking={booking} refresh={resource.refresh}/>
    <BookingConversation key={id} id={id} enabled={canUseRideChat(booking)}/>
    <IssueReport id={id}/>
    {booking.ratedAt && <Link className="button muted" to={'/cars/' + encodeURIComponent(booking.car.id) + '?tab=reviews'}>View Review on Car Listing</Link>}
    {booking.rideStage === 'settled' && !booking.ratedAt && <div className="ride-review"><h2>Rate Your Experience</h2><ReviewForm booking={booking} onSaved={resource.refresh}/></div>}
  </section></article></div></main>
}

function BookingStatusVehicle({ booking }) {
  return <section className="booking-status-vehicle"><CarPhoto car={booking.car}/><div><h2>{booking.car.name} {booking.car.year}</h2>
      <div><span><CarFront size={19}/> {booking.car.category}</span><span><UserRound size={19}/> {booking.mode || 'With Driver'}</span>
        {booking.car.seats > 0 && <span><UserRound size={19}/> {booking.car.seats} Seats</span>}</div>
      {booking.driver && <p>{booking.driver.illustrative ? 'Sample driver' : 'Assigned driver'} ? {booking.driver.name}{booking.driver.vehicleReference && ' ? ' + booking.driver.vehicleReference}</p>}
    </div></section>
}

function BookingStatusSummary({ booking, paid, onArrival, canceled }) {
  const stops = [
    ['Pickup', booking.pickup, booking.pickupArea, booking.start, booking.startTime],
    ['Drop-off', booking.dropoff, booking.dropoffArea, booking.end, booking.endTime],
  ]
  return <>
    <BookingStatusVehicle booking={booking}/>
    <div className="booking-status-details">{stops.map(([label, city, area, date, time]) => <section key={label}><MapPin size={24}/><div><h3>{label}</h3><p>{rentalLocation(city,area)}</p><small><CalendarDays size={17}/> {date ? formatDate(date) : 'Date unavailable'}{time && ' ? ' + time + ' PKT'}</small></div></section>)}
      <section className="booking-status-payment"><span><Wallet size={24}/></span><div><h3>{canceled ? 'Booking Total' : paid ? 'Amount Paid' : 'Amount Due'}</h3><strong>PKR {money(booking.amount)}</strong>
        <small>{canceled ? 'Canceled' : paid ? (onArrival ? 'Collected on arrival' : 'Card payment verified') : onArrival ? 'Pay on Arrival' : 'Card payment pending'}</small></div></section>
    </div>
  </>
}

function IssueReport({ id }) {
  const [open, setOpen] = useState(false)
  const [reference, setReference] = useState('')
  const action = useAction()
  return <div className="profile-settings issue-report">
    <button className="button muted" aria-expanded={open} onClick={() => setOpen(value => !value)}><Headset size={16}/> Report an Issue</button>
    {open && <form className="profile-fields" onSubmit={event => {
      const form = event.currentTarget
      setReference('')
      submitForm(event, action, async values => {
        const result = await api('/bookings/' + id + '/issues', { method: 'POST', body: values })
        form.reset()
        setReference(result.reference)
      })
    }}>
      <label>Issue category<select name="category" required><option value="">Choose a category</option><option value="driver">Driver</option><option value="vendor">Vendor</option><option value="ride">Ride</option></select></label>
      <label>What happened?<textarea name="message" rows="4" required maxLength={2000}/></label>
      <p>Keep CNIC numbers and payment details out of your message.</p>
      <button className="button" disabled={action.busy}>Submit Issue</button>
      <ActionNotice action={action}/>
      {reference && <p role="status">Issue reported ? {reference}. <Link to="/account/issues">View Reported Issues</Link></p>}
    </form>}
  </div>
}

const refundLabel = status => status === 'succeeded' ? 'Refund sent' : 'Refund ' + status.replaceAll('_', ' ')

function AccountRecords({ section }) {
  const resource = useResource('/account/' + section)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  if (!resource.data) return null
  if (section === 'rewards') return <div className="profile-settings">
    <div className="callout"><strong>{resource.data.points} reward points</strong><p>Earn 100 points for each completed ride with settled payment. Points unlock coupons.</p></div>
    {resource.data.coupons.map(coupon => <div className="line-item" key={coupon.code}><span><strong>{coupon.code}</strong> ? {coupon.percent}% off vehicle fare</span><span>{coupon.available ? 'Available at checkout' : 'Unlocks at ' + coupon.points + ' points'}</span></div>)}
  </div>
  if (!resource.data.length) return <p className="empty">{section === 'issues' ? 'You have no reported issues. Open a booking to report a driver, vendor or ride issue.' : 'You have no refunds yet.'}</p>
  return <div className="profile-settings account-records">{resource.data.map(item => <article className="panel" key={item.reference || item.id}>
    {section === 'issues' ? <><strong>{item.reference} ? {item.category[0].toUpperCase() + item.category.slice(1)} {'?'} {item.status || 'New'}</strong><p>{item.message}</p>{item.vendorReply && <p><strong>Vendor response</strong> {item.vendorReply}</p>}{item.publicResolution && <p><strong>Resolution</strong> {item.publicResolution}</p>}</>
      : <><strong>{item.car} ? {refundLabel(item.status)}</strong><p>PKR {money(item.amount)}</p></>}
    <div className="line-item"><span>{(item.createdAt || item.requestedAt) && formatDate((item.createdAt || item.requestedAt).slice(0,10))}</span><Link to={'/booking-result/' + (item.booking || item.id)}>View Booking</Link></div>
  </article>)}</div>
}

const accountLinks = [['active','Active Rental',CarFront],['history','Booking History',FileText],['favorites','Favorites',Heart],['reviews','Reviews',Star],['notifications','Notifications',Bell],['issues','Reported Issues',Headset],['refunds','Refund History',FileText],['rewards','Coupons & Rewards',Star],['recommendations','Recommended Cars',CarFront],['profile','Profile',UserRound]]

export function Account() {
  const { section } = useParams()
  const { cars, fleet, user } = useContext(SiteContext)
  const bookings = useResource(['active','history','reviews','notifications'].includes(section) ? '/bookings' : null)
  const title = accountLinks.find(([id]) => id === section)?.[1]
  const [filter, setFilter] = useState('All')
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  if (!title) return <Navigate replace to="/account/profile"/>
  const history = bookings.data || []
  const shown = history.filter(item => filter === 'All' || item.status === filter)
  const active = history.filter(item => item.status === 'Active' || item.status === 'Confirmed')
  return <main className="wrap page account"><div className="account-title"><h1>My Account</h1></div><nav className="account-nav" aria-label="My Account">
    <div className="account-nav-user"><UserRound size={19}/><strong>{user.name}</strong></div><button type="button" className="account-menu-toggle" aria-expanded={accountMenuOpen} aria-controls="account-menu-links" onClick={() => setAccountMenuOpen(open => !open)}>Account menu <ChevronDown size={17}/></button><div id="account-menu-links" className="account-menu-links" data-expanded={accountMenuOpen}>{accountLinks.map(([id, label, Icon]) =>
    <NavLink key={id} to={'/account/' + id} onClick={() => setAccountMenuOpen(false)}><Icon size={17}/>{label}</NavLink>,
  )}</div></nav><section className="panel account-main"><div className="account-heading"><h2>{title}</h2><Link className="back-link" to="/cars">Browse Cars <ArrowRight size={15}/></Link></div>
    {(bookings.loading || bookings.error) && <ResourceStatus resource={bookings}/>}
    {section === 'active' && bookings.data && (active.length ? active.map(booking => <ActiveRental key={booking.id} booking={booking}/>) : <p className="empty">You have no current or upcoming rentals.</p>)}
    {section === 'history' && bookings.data && <>
      <div className="tabs">{['All','Payment pending','Awaiting vendor','Confirmed','Active','Completed','Canceled'].map(status =>
        <button key={status} className={filter === status ? 'active' : ''} onClick={() => setFilter(status)}>{status}</button>,
      )}</div>
      {shown.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table><thead><tr>{['Booking ID','Car','Duration','Amount','Status','Action'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{shown.map(booking => <tr key={booking.id}><td>{bookingReference(booking.id)}</td><td>{booking.car.name}</td><td>{formatDate(booking.start)} – {formatDate(booking.end)}</td>
          <td>PKR {money(booking.amount)}<div><small>{booking.paymentStatus}{booking.paymentMethod === 'arrival' && booking.paymentStatus === 'Payment pending' ? ' · Pay on arrival' : ''}</small></div></td><td><span className="status">{booking.status}</span>{booking.refundStatus && <small className="refund-history">Refund {booking.refundStatus === 'succeeded' ? 'sent' : booking.refundStatus.replaceAll('_', ' ')}</small>}</td><td><Link to={'/booking-result/' + booking.id}>View</Link>{canUseRideChat(booking) && <div><ChatWithVendor booking={booking}/></div>}{booking.canCancel && <div><Link to={'/booking-result/' + booking.id + '?cancel=1'}>Cancel Booking</Link></div>}{(booking.paidAt || booking.bookingStatus === 'Confirmed') && <div><a href={'/api/bookings/' + booking.id + '/invoice'}>Invoice</a></div>}</td></tr>)}</tbody>
      </table></div> : <p className="empty">No bookings in this view.</p>}
    </>}
    {section === 'favorites' && (fleet.loading || fleet.error ? <ResourceStatus resource={fleet}/> : user.favorites.length ? <div className="car-grid">{cars.filter(car => user.favorites.includes(car.id)).map(car => <Card key={car.id} car={car}/>)}</div> : <div className="empty"><Heart/><p>Your saved cars will appear here.</p><Link className="button" to="/cars">Browse Cars</Link></div>)}
    {section === 'reviews' && bookings.data && <AccountReviews bookings={history.filter(booking => booking.status === 'Completed' && (!booking.rideStage || booking.rideStage === 'settled'))}/>}
    {section === 'notifications' && bookings.data && <Notifications bookings={history} preferences={user.preferences}/>}
    {['issues','refunds','rewards'].includes(section) && <AccountRecords key={section} section={section}/>}
    {section === 'recommendations' && <PersonalRecommendations key={user.id}/>}
    {section === 'profile' && <Profile/>}
  </section></main>
}

function ChatWithVendor({ booking }) {
  return <Link className="button muted small ride-chat-link" to={'/booking-result/' + booking.id + '#ride-chat'}><MessageCircle size={15}/> Chat with Vendor</Link>
}

function ActiveRental({ booking }) {
  const action = useAction()
  const active = booking.status === 'Active'
  const [extension, setExtension] = useState(false)
  const now = Date.now()
  const hoursRemaining = Math.max(0, Math.ceil((rentalTimestamp(booking.end, booking.endTime) - now) / 3600000))
  return <article className="active-rental">
    <div className="tracking"><div><Rental booking={booking}/><div className="tracking-steps">
      {['Booked','Pickup','In Rental','Return'].map((label, index) => <span key={label} className={index < (active ? 3 : 1) ? 'done' : ''}>{label}</span>)}
    </div></div><div className="route-preview"><MapPin size={24}/><span>{booking.pickup} <ArrowRight size={16}/> {booking.dropoff}</span><small>Pickup and return locations</small></div></div>
    <div className="line-item"><span><Clock size={17}/> {active ? 'Time Remaining' : 'Scheduled Pickup'}</span><strong>{active ? hoursRemaining + ' hours' : formatDate(booking.start) + ' · ' + booking.startTime}</strong></div>
    <div className="checkout-actions">{active && <button className="button" onClick={() => setExtension(value => !value)}>Request Extension</button>}<Link className="button muted" to={'/booking-result/' + booking.id}>View Booking</Link>{canUseRideChat(booking) && <ChatWithVendor booking={booking}/>}</div>
    {extension && <form className="profile-fields" onSubmit={event => submitForm(event, action, values => api('/bookings/' + booking.id + '/extension', { method: 'POST', body: values }), 'Your extension request was received.')}>
      <label>Requested return date and time<input name="message" placeholder="For example, 22 December at 10:00 AM" required maxLength={1000}/></label>
      <button className="button" disabled={action.busy}>Send Request</button><ActionNotice action={action}/>
    </form>}
  </article>
}

function Notifications({ bookings, preferences }) {
  const messages = bookings.flatMap(booking => {
    const label = bookingReference(booking.id)
    const confirmed = booking.bookingStatus === 'Confirmed'
    const pickupSoon = preferences?.reminders !== false && booking.status === 'Confirmed' && booking.start <= pakistanDate(1)
    return [
      ...(preferences?.bookingUpdates !== false && booking.lastVendorMessageAt ? [{ id: label + '-message', text: 'New vendor update for ' + label + '.', url: '/booking-result/' + booking.id }] : []),
      ...(preferences?.bookingUpdates !== false && booking.cancellationReason ? [{ id: label + '-canceled', text: 'The vendor declined ' + label + '.', url: '/booking-result/' + booking.id }] : []),
      ...(preferences?.refundUpdates !== false && booking.refundStatus ? [{ id: label + '-refund', text: refundLabel(booking.refundStatus) + ' for ' + label + '.' }] : []),
      ...(pickupSoon ? [{ id: label + '-pickup', text: 'Pickup for ' + label + ' is on ' + formatDate(booking.start) + ' at ' + booking.startTime + '.' }] : []),
      ...(preferences?.bookingUpdates !== false && confirmed ? [{ id: label, text: 'Vendor confirmed ' + label + (booking.paymentStatus === 'Payment pending' ? '. Payment is due on arrival.' : '.') }] : []),
    ]
  })
  return messages.length ? messages.map(item => <div className="notification" key={item.id}><Bell size={20}/>{item.url ? <Link to={item.url}>{item.text}</Link> : item.text}</div>) : <p className="empty">You have no booking notifications.</p>
}

function AccountReviews({ bookings }) {
  const reviews = useResource('/account/reviews')
  if (reviews.loading || reviews.error) return <ResourceStatus resource={reviews}/>
  if (!bookings.length) return <p className="empty">You can review a car after your rental ends.</p>
  return bookings.map(booking => <ReviewForm key={booking.id} booking={booking} review={reviews.data?.find(item => item.booking === booking.id)}/>)
}

function ReviewForm({ booking, review, onSaved }) {
  const { fleet } = useContext(SiteContext)
  const action = useAction()
  return <form className="panel review-form" onSubmit={event => submitForm(event, action, async values => {
    await api('/account/reviews/' + booking.id, { method: 'PUT', body: { rating: Number(values.rating), text: values.text } })
    fleet.refresh()
    onSaved?.()
  },
    'Your review was saved.',
  )}><strong>{booking.car.name}</strong><label>Rating<select name="rating" defaultValue={review?.rating || 5}>{[5,4,3,2,1].map(rating => <option key={rating} value={rating}>{rating} out of 5</option>)}</select></label>
    <label>Your review<textarea name="text" rows="3" defaultValue={review?.text} maxLength={1500} required/></label>
    <button className="button" disabled={action.busy}>Save Review</button><ActionNotice action={action}/>
    {(review || action.message) && <Link className="button muted" to={'/cars/' + encodeURIComponent(booking.car.id) + '?tab=reviews'}>View Review on Car Listing</Link>}
  </form>
}

function Profile() {
  const { user, session } = useContext(SiteContext)
  const [params] = useSearchParams()
  const googleStatus = params.get('google')
  const [tab, setTab] = useState(() => params.get('tab') === 'delete-account' ? 'Delete Account' : 'Personal Information')
  const tabs = ['Personal Information','Documents','Payment Methods','Notification Preferences', ...(user.hasPassword ? ['Change Password'] : []), 'Delete Account']
  return <><div className="profile-head"><span className="avatar">{user.name.split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase()}</span><div><strong>{user.name}</strong><p>{user.email}</p></div></div>
    <label className="profile-section-select">Profile section<select value={tab} onChange={event => setTab(event.target.value)}>{tabs.map(label => <option key={label}>{label}</option>)}</select></label><div className="tabs profile-tabs">{tabs.map(label => <button aria-pressed={tab === label} className={tab === label ? 'active' : ''} key={label} onClick={() => setTab(label)}>{label}</button>)}</div>
    <ProfilePanel key={tab} tab={tab}/>
    {tab === 'Personal Information' && session.data?.googleReady && <div className="profile-settings">
      {user.googleLinked ? <p className="contact-status" role="status">Google account connected.</p> : <a className="button google-button" href="/api/auth/google?link=1">Connect Google</a>}
      {googleStatus === 'mismatch' && <p className="page-error" role="alert">Choose the Google account with the same email as your DriveFlow account.</p>}
      {googleStatus === 'conflict' && <p className="page-error" role="alert">This Google account could not be linked.</p>}
    </div>}
  </>
}

function ProfilePanel({ tab }) {
  const { user, setUser } = useContext(SiteContext)
  const action = useAction()
  if (tab === 'Documents') return <DocumentPrivacy/>
  if (tab === 'Delete Account') return <DeleteAccount/>
  if (tab === 'Payment Methods') return <div className="notification"><LockKeyhole size={18}/> Card payments are collected securely during Stripe Checkout.</div>
  function save(event) {
    const form = event.currentTarget
    submitForm(event, action, async values => {
      if (tab === 'Change Password') {
        await api('/account/password', { method: 'PATCH', body: values })
        form.reset()
        return
      }
      const body = tab === 'Notification Preferences' ? { preferences: { city: values.city, reminders: values.reminders === 'on', bookingUpdates: values.bookingUpdates === 'on', refundUpdates: values.refundUpdates === 'on' } } : { name: values.name }
      const result = await api('/account/profile', { method: 'PATCH', body })
      setUser(result.user)
    }, 'Changes saved.')
  }
  return <form className="profile-fields profile-settings" onSubmit={save}>
    {tab === 'Personal Information' && <><label>Name<input name="name" defaultValue={user.name} maxLength={100} required/></label><label>Email<input readOnly value={user.email}/></label></>}
    {tab === 'Notification Preferences' && <><label>Preferred pickup city<select name="city" defaultValue={user.preferences?.city || cities[0]}>{cities.map(city => <option key={city}>{city}</option>)}</select></label><label className="profile-toggle"><input name="reminders" type="checkbox" defaultChecked={user.preferences?.reminders !== false}/> Show pickup reminders</label><label className="profile-toggle"><input name="bookingUpdates" type="checkbox" defaultChecked={user.preferences?.bookingUpdates !== false}/> Show in-app booking updates</label><label className="profile-toggle"><input name="refundUpdates" type="checkbox" defaultChecked={user.preferences?.refundUpdates !== false}/> Show in-app refund updates</label></>}
    {tab === 'Change Password' && <><label>Current password<input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required/></label><label>New password<input name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required/></label></>}
    <button className="button" disabled={action.busy}>Save Changes</button><ActionNotice action={action}/>
  </form>
}

function DocumentPrivacy() {
  const documents = useResource('/account/documents')
  const action = useAction()
  const files = documents.data || []
  return <div className="profile-settings">
    <div className="callout"><h3><ShieldCheck size={18}/> Document Privacy</h3><p>CNIC files are encrypted in storage. Your account can manage its own uploads. Vendors see the verification requirement during booking and cannot open your files.</p></div>
    <DocumentFiles resource={documents} saved={[]} onSaved={documents.refresh}/>
    {files.map(file => <div className="line-item" key={file.kind}><span>{documentTypes.find(([kind]) => kind === file.kind)?.[1] || file.kind} ? {file.filename}</span><button className="button muted" disabled={action.busy} onClick={() => {
      if (!window.confirm('Permanently remove this stored document?')) return
      action.run(async () => {
        await api('/account/documents/' + file.kind, { method: 'DELETE' })
        documents.refresh()
      }, 'Document removed.')
    }}>Remove</button></div>)}
    <ActionNotice action={action}/>
  </div>
}

function DeleteAccount() {
  const { user, session, clearDeletedAccount } = useContext(SiteContext)
  const navigate = useNavigate()
  const action = useAction()
  const [confirmation, setConfirmation] = useState('')
  return <form className="profile-fields profile-settings" onSubmit={event => submitForm(event, action, async values => {
    await api('/account', { method: 'DELETE', body: values })
    clearDeletedAccount()
    navigate('/', { replace: true })
  })}>
    <h3>Permanently delete your account</h3>
    <p>This removes your profile, CNIC uploads, reviews and issue reports. DriveFlow keeps booking and payment records without your account link. Finish any open booking or pending refund first.</p>
    {user.hasPassword ? <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required/></label>
      : <p>A recent Google sign-in is required. {session.data?.googleReady && <a href={'/api/auth/google?next=' + encodeURIComponent('/account/profile?tab=delete-account')}>Continue with Google</a>}</p>}
    <label>Type DELETE to confirm<input name="confirmation" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" required/></label>
    <button className="button account-delete" disabled={confirmation.trim().toUpperCase() !== 'DELETE' || action.busy}>Permanently Delete Account</button>
    <ActionNotice action={action}/>
    {action.blockingBookings?.length > 0 && <ul>{action.blockingBookings.map(booking => <li key={booking.id}>
      <strong>{bookingReference(booking.id)}</strong> {booking.car} ({booking.status}){' '}
      <Link to={'/booking-result/' + booking.id + (booking.canCancel ? '?cancel=1' : '')}>{booking.canCancel ? 'Cancel Booking' : 'View Booking'}</Link>
      {!booking.canCancel && <> ? <Link to="/contact">Contact Support</Link></>}
    </li>)}</ul>}
    {/pending refunds/i.test(action.error) && <Link to="/account/refunds">Open Refund History</Link>}
  </form>
}

function AuthHero() {
  return <div className="auth-image auth-visual">
    <div className="auth-visual-copy"><h2>Find your<br/> next <em>drive.</em></h2><p>Explore car rentals from local vendors across Pakistan.</p></div>
    <div className="auth-visual-benefits">{[[ShieldCheck,'Verified Vendors'],[Zap,'Quick Booking'],[Headset,'Booking Support']].map(([Icon,label])=><div key={label}><span><Icon size={23}/></span><small>{label}</small></div>)}</div>
  </div>
}

function AuthField({ icon: Icon, label, name, type = 'text', placeholder, autoComplete, maxLength, minLength }) {
  const [visible,setVisible]=useState(false)
  const password=type==='password'
  const ToggleIcon=visible?EyeOff:Eye
  return <div className="auth-field">
    <label htmlFor={'auth-'+name}><Icon size={18}/>{label}</label>
    <div className="auth-field-control">
      <input id={'auth-'+name} name={name} type={password && visible?'text':type} placeholder={placeholder} autoComplete={autoComplete} maxLength={maxLength} minLength={minLength} required/>
      {password && <button type="button" aria-label={(visible?'Hide ':'Show ')+label.toLowerCase()} aria-pressed={visible} onClick={()=>setVisible(value=>!value)}><ToggleIcon size={19} aria-hidden="true"/></button>}
    </div>
  </div>
}


export function Auth({ mode }) {
  const signup = mode === 'signup'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user, setUser, session } = useContext(SiteContext)
  const action = useAction()
  const next = safeNext(params.get('next'))
  const nextQuery = '?next=' + encodeURIComponent(next)
  if (user) return <Navigate replace to={next === '/account/profile' && user.vendorSlug ? '/vendor' : next}/>
  const googleError = params.get('google')
  const googleMessages = {
    existing: 'Sign in with your password once, then connect Google in your profile.',
    conflict: 'This DriveFlow account is linked to a different Google account.',
  }
  const verified = params.get('verified') === '1'
  const passwordReset = params.get('reset') === '1'
  function authenticate(event) {
    submitForm(event, action, async values => {
      if (signup && values.password !== values.confirmPassword) throw new Error('Passwords do not match.')
      const result = await api('/auth/' + mode, { method: 'POST', body: values })
      if (result.verificationRequired) {
        navigate('/verify-email', { state: { ...result, next, mode } })
        return
      }
      setUser(result.user)
      navigate(next === '/account/profile' && result.user.vendorSlug ? '/vendor' : next, { replace: true })
    })
  }
  return <main className="auth-surface"><div className={'auth-page auth-redesign'+(signup?' auth-signup':'')}>
    <AuthHero/>
    <section className="auth-form" aria-labelledby="auth-title">
      <form key={mode} onSubmit={authenticate}>
        <h1 id="auth-title">{signup ? 'Create Your Account' : 'Welcome Back'}</h1>
        <p className="auth-intro">{signup ? 'Sign up to start booking with DriveFlow.' : 'Log in to manage your rentals and bookings.'}</p>
        {session.data?.googleReady
          ? <a className="button google-button full auth-google" href={'/api/auth/google' + nextQuery}><span className="auth-google-mark" aria-hidden="true">G</span> Continue with Google</a>
          : <><button type="button" className="button google-button full auth-google" disabled><span className="auth-google-mark" aria-hidden="true">G</span> Continue with Google</button>
            <small>{session.loading ? 'Checking Google sign-in availability...' : session.error || 'Google sign-in is currently unavailable.'}</small></>}
        <div className="auth-divider"><span>or</span></div>
        {passwordReset && <p className="contact-status" role="status">Password updated. Sign in with your new password.</p>}
        {verified && <p className="contact-status" role="status">Email verified. You can now log in.</p>}
        {googleError && <p className="page-error" role="alert">{Object.hasOwn(googleMessages, googleError) ? googleMessages[googleError] : 'Google sign-in could not be completed. Try again.'}</p>}
        {signup && <AuthField icon={UserRound} label="Full Name" name="name" placeholder="Enter your full name" autoComplete="name" maxLength={100}/>}
        <AuthField icon={Mail} label="Email Address" name="email" type="email" placeholder="you@example.com" autoComplete="email"/>
        <AuthField icon={LockKeyhole} label="Password" name="password" type="password" placeholder="Enter your password" autoComplete={signup?'new-password':'current-password'} minLength={signup?8:undefined} maxLength={128}/>
        {signup && <AuthField icon={LockKeyhole} label="Confirm Password" name="confirmPassword" type="password" placeholder="Re-enter your password" autoComplete="new-password" minLength={8} maxLength={128}/>}
        {!signup && <p className="auth-forgot"><Link to={'/forgot-password' + nextQuery}>Forgot password?</Link></p>}
        <ActionNotice action={action}/>
        <button className="button full auth-primary" disabled={action.busy}><LogIn size={19}/>{signup ? 'Send Verification Code' : 'Login'}</button>
        <p className="auth-switch">{signup ? 'Already have an account?' : "Don't have an account?"} <Link to={(signup?'/login':'/signup')+nextQuery}>{signup?'Login':'Sign up'} <ArrowRight size={15}/></Link></p>
      </form>
    </section>
  </div></main>
}



const publicPages = {
  vendors: ['Rental Vendors', 'Find rental cars offered by local vendors in Lahore, Islamabad, and Karachi.', Store],
  pricing: ['Rental Pricing', 'Compare daily rates in PKR and review your full booking total before checkout.', CarFront],
  contact: ['Contact Us', 'Get help with pickup, documents, or your rental booking.', Headset],
  'how-it-works': ['How DriveFlow Works', 'From finding a car to returning it, see what happens at each step.', ShieldCheck],
  reviews: ['Customer Reviews', 'Read what customers say about vehicle condition, pickup, and booking.', Star],
}

export function Info({ section }) {
  const { cars, fleet } = useContext(SiteContext)
  const action = useAction()
  const [heading, description, Icon] = publicPages[section]
  if (section === 'vendors') return <VendorDirectory/>

  return <main>
    <section className="inner-hero">
      <div className="wrap">
        <span className="inner-hero-icon"><Icon size={23}/></span>
        <h1>{heading}</h1>
        <p>{description}</p>
      </div>
    </section>
    <div className="wrap page public-body">
      {section === 'pricing' && (fleet.loading || fleet.error ? <ResourceStatus resource={fleet}/> : <div className="car-grid public-pricing">{cars.map(car => <Card key={car.id} car={car}/>)}</div>)}
      {section === 'how-it-works' && <section className="panel public-steps">
        <HowSteps/>
        <div className="public-actions"><Link className="button" to="/cars">Find a Car</Link><Link className="button muted" to="/#rental-faqs">Rental FAQs</Link></div>
      </section>}
      {section === 'reviews' && <section className="panel public-reviews"><Testimonials showLink={false}/></section>}
      {section === 'contact' && <div className="contact-layout">
        <section className="panel"><h2>Send a Message</h2><form className="contact-form" onSubmit={event => submitForm(event, action, values => api('/contact', { method: 'POST', body: values }), 'Your message was received.')}>
          <label>Name<input name="name" autoComplete="name" required/></label>
          <label>Email<input name="email" type="email" autoComplete="email" required/></label>
          <label>Message<textarea name="message" rows="5" required/></label>
          <button className="button" disabled={action.busy}>Send Message</button>
          <ActionNotice action={action}/>
        </form></section>
        <aside className="panel contact-help"><span className="destination-icon"><Headset size={21}/></span><h2>Rental Help</h2><p>For questions about pickup, documents, or rates, visit the rental FAQs.</p><Link className="back-link" to="/#rental-faqs">Read Rental FAQs <ArrowRight size={15}/></Link></aside>
      </div>}
    </div>
  </main>
}



export function PasswordRecovery({ reset = false }) {
  const { hash, search } = useLocation()
  const { setUser } = useContext(SiteContext)
  const navigate = useNavigate()
  const action = useAction()
  const [sent, setSent] = useState(false)
  const params = new URLSearchParams(reset ? hash.slice(1) : search)
  const token = params.get('token')
  const address = params.get('email')
  const nextQuery = '?next=' + encodeURIComponent(safeNext(params.get('next')))
  const validLink = Boolean(token && address)

  function submit(event) {
    submitForm(event, action, async values => {
      if (!reset) {
        await api('/auth/forgot-password', { method:'POST', body:{ email:values.email, next:params.get('next') } })
        setSent(true)
        return
      }
      if (values.password !== values.confirmPassword) throw new Error('Passwords do not match.')
      await api('/auth/reset-password', { method:'POST', body:{ ...values, email:address, token } })
      setUser(null)
      navigate('/login' + nextQuery + '&reset=1', { replace:true })
    })
  }

  return <main className="auth-surface"><div className="auth-page auth-redesign">
    <AuthHero/>
    <section className="auth-form" aria-labelledby="recovery-title"><form onSubmit={submit}>
      <h1 id="recovery-title">{reset ? 'Set a New Password' : 'Forgot Your Password?'}</h1>
      {reset && !validLink ? <p role="alert">This password reset link is incomplete. Request a new link below.</p>
        : sent ? <p className="contact-status" role="status">If your email is linked to a verified password account, check your inbox and spam folder for a reset link. The link expires in 15 minutes. Google-only accounts can continue with Google.</p>
        : <>
          <p className="auth-intro">{reset ? 'Enter and confirm your new password.' : 'Enter your account email to request a password reset link.'}</p>
          {reset ? <>
            <AuthField icon={LockKeyhole} label="New Password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128}/>
            <AuthField icon={LockKeyhole} label="Confirm Password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128}/>
          </> : <AuthField icon={Mail} label="Email Address" name="email" type="email" autoComplete="email" placeholder="you@example.com"/>}
          <ActionNotice action={action}/>
          <button className="button full auth-primary" disabled={action.busy}>{reset ? 'Update Password' : 'Send Reset Link'}</button>
        </>}
      <p className="auth-switch">{reset && <><Link to={'/forgot-password' + nextQuery}>Request a New Link</Link>{' ? '}</>}<Link to={'/login' + nextQuery}>Back to Login</Link></p>
    </form></section>
  </div></main>
}

export function VerifyEmail() {
  const { state } = useLocation()
  const [params] = useSearchParams()
  if (params.get('google') === '1') return <Navigate replace to="/login"/>
  if (!state?.challengeId) return <Navigate replace to="/signup"/>
  return <VerificationForm key={state.challengeId} challenge={state}/>
}

function VerificationForm({ challenge: state }) {
  const navigate = useNavigate()
  const action = useAction()
  const [resendAt, setResendAt] = useState(() => Date.now() + (state?.retryAfter || 0) * 1000)
  const [clock, setClock] = useState(Date.now)
  const remaining = Math.max(0, Math.ceil((resendAt - clock) / 1000))
  useEffect(() => {
    if (!remaining) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [resendAt, Boolean(remaining)])
  const next = safeNext(state.next)
  const nextQuery = '?next=' + encodeURIComponent(next)
  function verify(event) {
    submitForm(event, action, async ({ code }) => {
      await api('/auth/verify-email', { method: 'POST', body: { challengeId: state.challengeId, code } })
      navigate('/login' + nextQuery + '&verified=1', { replace: true })
    })
  }
  function resend() {
    action.run(async () => {
      const result = await api('/auth/resend-code', { method: 'POST', body: { challengeId: state.challengeId } })
      const now = Date.now()
      setClock(now)
      setResendAt(now + result.retryAfter * 1000)
    }, 'A new verification code was sent.')
  }
  return <main className="auth-surface"><div className="auth-page auth-redesign">
    <AuthHero/>
    <section className="auth-form"><form onSubmit={verify}>
      <h1>Verify your email</h1>
      <p>Enter the six-digit code sent to <strong>{state.email}</strong>. The code expires after 10 minutes.</p>
      <label>Verification code<input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus/></label>
      <ActionNotice action={action}/>
      <button className="button full" disabled={action.busy}>Verify Email</button>
      <button className="button muted full" type="button" onClick={resend} disabled={action.busy || remaining > 0}>{remaining ? 'Resend code in ' + remaining + 's' : 'Resend Code'}</button>
      <p className="auth-switch"><Link to={(state.mode === 'signup' ? '/signup' : '/login') + nextQuery}>Start Again</Link></p>
    </form></section>
  </div></main>
}

function VendorHero({ vendor }) {
  return <section className="vendor-public-hero"><div className="wrap vendor-public-content">
    {vendor ? <Link className="vendor-hero-label" to="/vendors"><ArrowLeft size={16}/> All Vendors</Link> : <span className="vendor-hero-label"><CarFront size={17}/> Car Rental Marketplace</span>}
    <h1>{vendor ? vendor.name : 'Rental Vendors'}</h1>
    <p>{vendor ? [vendor.area,vendor.city].filter(Boolean).join(', ') : 'Find car rental vendors in Lahore, Islamabad, and Karachi.'}</p>
    <div className="vendor-hero-features">
      {vendor ? <>
        {vendor.verifiedAt && !vendor.demo && <span><ShieldCheck size={21}/> Verified Vendor</span>}
        {vendor.tripTypes?.map(type=><span key={type}><CarFront size={20}/>{tripLabels[type]}</span>)}
        <a href="#vendor-contact"><Headset size={20}/> Contact Vendor</a>
      </> : [[ShieldCheck,'Verified Vendors'],[CarFront,'Wide Vehicle Range'],[Zap,'Quick Booking'],[Headset,'Booking Support']].map(([Icon,label])=><span key={label}><Icon size={22}/>{label}</span>)}
    </div>
  </div></section>
}

const vendorFilters = { query:'', city:'', tripType:'', category:'' }
function VendorDirectory() {
  const resource = useResource('/vendors')
  const { cars, fleet } = useContext(SiteContext)
  const [draft, setDraft] = useState(vendorFilters)
  const [filters, setFilters] = useState(vendorFilters)
  const [activeCity,setActiveCity] = useState(cities[0])
  const [saved,setSaved] = useState(() => {
    try { const value=JSON.parse(localStorage.getItem('driveflow-saved-vendors') || '[]'); return Array.isArray(value) ? value : [] } catch {return []}
  })
  const categories = [...new Set(cars.map(car => car.category).filter(Boolean))].sort()
  const carsByVendor = new Map()
  for (const car of cars) {
    const group=carsByVendor.get(car.vendor) || []
    group.push(car)
    carsByVendor.set(car.vendor,group)
  }
  const matches = (resource.data || []).filter(vendor => {
    const list = carsByVendor.get(vendor.slug) || []
    return (!filters.query || vendor.name.toLowerCase().includes(filters.query)) &&
      (!filters.tripType || vendor.tripTypes?.includes(filters.tripType)) &&
      (!filters.category || list.some(car=>car.category===filters.category && (!filters.tripType || car.tripTypes?.includes(filters.tripType))))
  })
  const shown = matches.filter(vendor=>!activeCity || vendor.city===activeCity)
  function field(name,event) {setDraft(previous=>({...previous,[name]:event.target.value}))}
  function submit(event) {
    event.preventDefault()
    const query=draft.query.trim().toLowerCase()
    setFilters({...draft,query})
    setActiveCity(draft.city || (query || draft.tripType || draft.category ? '' : cities[0]))
  }
  function favorite(slug) {
    const next=saved.includes(slug)?saved.filter(item=>item!==slug):[...saved,slug]
    setSaved(next)
    try{localStorage.setItem('driveflow-saved-vendors',JSON.stringify(next))}catch{}
  }
  return <main className="vendor-public-page">
    <VendorHero/>
    <div className="wrap vendor-public-content vendor-directory-body">
      <form className="vendor-searchbar" aria-label="Search rental vendors" onSubmit={submit}>
        <label><Search size={19}/><input type="search" aria-label="Search vendor name" placeholder="Search vendor or company name…" value={draft.query} onChange={event=>field('query',event)}/></label>
        <label><MapPin size={18}/><select aria-label="City" value={draft.city} onChange={event=>field('city',event)}><option value="">All Cities</option>{cities.map(city=><option key={city}>{city}</option>)}</select></label>
        <label><CarFront size={19}/><select aria-label="Trip type" value={draft.tripType} onChange={event=>field('tripType',event)}><option value="">All Trip Types</option>{Object.entries(tripLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label><Tag size={18}/><select aria-label="Vehicle type" value={draft.category} onChange={event=>field('category',event)}><option value="">All Vehicle Types</option>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
        <button className="button"><Search size={17}/> Search</button>
      </form>
      {resource.loading || resource.error || fleet.loading || fleet.error ? <ResourceStatus resource={resource.loading || resource.error ? resource : fleet}/> : <>
        <div className="vendor-city-tabs" aria-label="Vendor cities">{cities.map((city,index)=>{
          const Icon=[Building2,MapPin,Building][index]
          return <button type="button" key={city} aria-pressed={activeCity===city} onClick={()=>{setActiveCity(city);setDraft(previous=>({...previous,city}))}}><Icon size={21}/>{city} ({matches.filter(vendor=>vendor.city===city).length})</button>
        })}</div>
        {shown.length ? <div className="vendor-directory-grid">{shown.map(vendor=><VendorListing key={vendor.slug} vendor={vendor} fleet={carsByVendor.get(vendor.slug) || []} filters={filters} saved={saved.includes(vendor.slug)} onSave={()=>favorite(vendor.slug)}/>)}</div> : <p className="panel">No vendors match the selected filters.</p>}
      </>}
    </div>
  </main>
}

function VendorListing({ vendor, fleet, filters, saved, onSave }) {
  const inventory=fleet.filter(car=>(!filters.category || car.category===filters.category) && (!filters.tripType || car.tripTypes?.includes(filters.tripType)))
  const photo=inventory[0] || fleet[0]
  const reviews=fleet.reduce((sum,car)=>sum + (car.reviews || 0),0)
  const rating=reviews ? fleet.reduce((sum,car)=>sum + (car.rating || 0)*(car.reviews || 0),0)/reviews : null
  const bookings=fleet.reduce((sum,car)=>sum + (car.bookings || 0),0)
  const query=new URLSearchParams()
  if (filters.tripType) query.set('tripType',filters.tripType)
  if (filters.category) query.set('category',filters.category)
  const profile='/vendors/'+encodeURIComponent(vendor.slug)+(query.size?'?'+query:'')
  const count=filters.category || filters.tripType ? inventory.length : vendor.carCount || 0
  return <article className="vendor-listing">
    <div className="vendor-listing-top">
      <span className="vendor-listing-mark" aria-hidden="true"><Store size={26}/></span>
      <div className="vendor-listing-name"><h2><Link to={profile}>{vendor.name}</Link>{vendor.verifiedAt && !vendor.demo && <ShieldCheck size={17} aria-label="Verified Vendor"/>}</h2>
        {rating !== null ? <p><Star size={15} fill="currentColor"/><strong>{rating.toFixed(1)}</strong><span>{bookings ? '('+bookings+' bookings)' : '('+reviews+' reviews)'}</span></p> : bookings > 0 ? <p>{bookings} bookings</p> : null}
      </div>
      <div className="vendor-listing-photo">{photo && <CarPhoto car={photo} loading="lazy"/>}<button type="button" aria-pressed={saved} aria-label={saved ? 'Remove saved vendor' : 'Save vendor'} onClick={onSave}><Heart size={17} fill={saved?'currentColor':'none'}/></button></div>
    </div>
    <div className="vendor-listing-facts"><span><MapPin size={15}/>{[vendor.area,vendor.city].filter(Boolean).join(', ')}</span><span><CarFront size={16}/><strong>{count} {count===1?'Car':'Cars'}</strong></span>
      {!!vendor.tripTypes?.length && <span><Tag size={15}/>{vendor.tripTypes.map(type=>tripLabels[type]).join(' · ')}</span>}
    </div>
    <div className="vendor-listing-actions"><Link className="button" to={profile}>View Profile <ArrowRight size={16}/></Link><Link className="button muted" to={profile+'#vendor-fleet'}><CarFront size={17}/> View Cars ({count})</Link></div>
  </article>
}

export function VendorProfile() {
  const { slug } = useParams()
  const { hash } = useLocation()
  const [params,setParams] = useSearchParams()
  const profile = useResource('/vendors/' + encodeURIComponent(slug))
  const supported = profile.data?.tripTypes || []
  const selected = supported.includes(params.get('tripType')) ? params.get('tripType') : ''
  const fleet = useResource(profile.data ? '/cars?vendor=' + encodeURIComponent(slug) + (selected?'&tripType='+selected:'') : null)
  const action = useAction()
  useEffect(()=>{
    if (['#vendor-fleet','#vendor-contact'].includes(hash) && profile.data && !fleet.loading) {
      document.getElementById(hash.slice(1))?.scrollIntoView({block:'start'})
    }
  },[hash,profile.data,fleet.loading])
  if (profile.loading || profile.error) return <main className="wrap page"><ResourceStatus resource={profile}/></main>
  const vendor = profile.data
  if (!vendor) return null
  const category=params.get('category')
  const cars=(fleet.data || []).filter(car=>!category||car.category===category)
  const destination = selected === 'between' ? cities.find(city => city !== vendor.city) : vendor.city
  const tripSearch = '?' + new URLSearchParams({ pickup:vendor.city, return:destination, pickupArea:vendor.area || '' })
  return <main className="vendor-public-page">
    <VendorHero vendor={vendor}/>
    <div className="wrap vendor-public-content vendor-profile-body">
      <section className="panel vendor-public-profile">
        <div className="vendor-profile-heading"><span className="vendor-listing-mark"><Store size={27}/></span><div><h2>About {vendor.name}</h2><p><MapPin size={16}/> {[vendor.area,vendor.city].filter(Boolean).join(', ')}</p></div><a className="button" href="#vendor-contact">Send an Inquiry <ArrowRight size={15}/></a></div>
        {vendor.description && <p>{vendor.description.replace(/self-drive rentals/gi,'rentals with a driver')}</p>}
        {vendor.demo && <small>Vendor details are illustrative.</small>}
        <dl className="vendor-details">
          {vendor.phone && <div><dt>Phone</dt><dd><a href={'tel:'+vendor.phone.replace(/[^+\d]/g,'')}>{vendor.phone}</a></dd></div>}
          {vendor.contactEmail && <div><dt>Email</dt><dd><a href={'mailto:'+vendor.contactEmail}>{vendor.contactEmail}</a></dd></div>}
          {vendor.officeHours && <div><dt>Office Hours</dt><dd>{vendor.officeHours}</dd></div>}
          {!!vendor.serviceAreas?.length && <div><dt>Service Areas</dt><dd>{vendor.serviceAreas.join(', ')}</dd></div>}
          {!!vendor.rentalOptions?.length && <div><dt>Rental Options</dt><dd>{vendor.rentalOptions.filter(option=>!/self.drive/i.test(option)).join(', ')}</dd></div>}
          {vendor.pickupDetails && <div><dt>Pickup and Return</dt><dd>{vendor.pickupDetails}</dd></div>}
        </dl>
      </section>
      <section className="vendor-public-fleet" id="vendor-fleet">
        <div className="vendor-section-heading"><h2>Vendor Fleet</h2>{category && <button className="button muted small" type="button" onClick={()=>setParams(previous=>{const next=new URLSearchParams(previous);next.delete('category');return next})}>Clear {category} filter</button>}</div>
        <div className="vendor-city-tabs" aria-label="Fleet trip type">{['',...supported].map(type=><button type="button" key={type} aria-pressed={selected===type} onClick={()=>setParams(previous=>{const next=new URLSearchParams(previous);if(type)next.set('tripType',type);else next.delete('tripType');return next})}><CarFront size={19}/>{type?tripLabels[type]:'All Trips'}</button>)}</div>
        {fleet.loading||fleet.error ? <ResourceStatus resource={fleet}/> : cars.length ? <div className="car-grid">{cars.map(car=><Card key={car.id} car={car} tripSearch={tripSearch}/>)}</div> : <p className="panel">No cars are listed for this selection.</p>}
      </section>
      <section className="panel vendor-public-profile contact-form" id="vendor-contact">
        <div className="vendor-section-heading"><h2>Contact {vendor.name}</h2></div>
        <form onSubmit={event=>submitForm(event,action,values=>api('/contact',{method:'POST',body:{...values,vendor:vendor.slug}}),'Your inquiry was sent.')}>
          <label>Name<input name="name" required autoComplete="name"/></label>
          <label>Email<input name="email" type="email" required autoComplete="email"/></label>
          <label>Message<textarea name="message" rows={4} required maxLength={3000}/></label>
          <button className="button" disabled={action.busy}>Send Inquiry <ArrowRight size={16}/></button><ActionNotice action={action}/>
        </form>
      </section>
    </div>
  </main>
}


export function VendorBookings({ embedded = false }) {
  const { user } = useContext(SiteContext)
  const [params] = useSearchParams()
  const selected = params.get('booking')
  const selectedBooking = useResource(user.vendorSlug && selected ? '/vendor/bookings/' + encodeURIComponent(selected) : null)
  const queue = useResource(user.vendorSlug && !selected ? '/vendor-bookings' : null)
  const list = selected ? selectedBooking : queue
  const bookings = selected ? (list.data ? [list.data] : []) : list.data
  if (!user.vendorSlug) return <main className="wrap page"><h1>Vendor Bookings</h1><p>This page requires an authorized vendor account.</p></main>
  return <section className={embedded ? undefined : "wrap page"}>
    <div className="account-heading">{!embedded && <h1>Vendor Bookings</h1>}{selected && <Link to="/vendor/bookings">Back to booking queue</Link>}<button className="button muted" onClick={list.refresh}>Refresh</button></div>
    {list.loading || list.error ? <ResourceStatus resource={list}/> : bookings?.length
      ? <div className={selected ? undefined : "public-grid"}>{bookings.map(booking => <VendorBookingCard key={booking.id} booking={booking} refresh={list.refresh} selected={Boolean(selected)}/>)}</div>
      : <p className="empty">No requests for your vendor account yet.</p>}
  </section>
}

function VendorBookingCard({ booking, refresh, selected }) {
  const action = useAction()
  const next = vendorRideActions[booking.rideStage]
  const pendingReschedule = booking.reschedule?.status === 'requested'
  async function perform(operation, body) {
    await api('/vendor-bookings/' + booking.id + '/' + operation, { method: 'POST', body })
    refresh()
  }
  return <article className="panel vendor-card">
    <h2>{bookingReference(booking.id)}</h2>
    <p><span className="status">{booking.status}</span></p>
    <Rental booking={booking}/>
    <p>PKR {money(booking.amount)} · {booking.paymentMethod === 'arrival' ? booking.paymentStatus + ' (Pay on arrival)' : booking.paymentStatus}</p>
    {booking.specialRequests && <p><strong>Special Requests</strong><br/>{booking.specialRequests}</p>}
    {pendingReschedule && <div className="callout"><p>Requested pickup: {formatDate(booking.reschedule.start)} at {booking.reschedule.startTime} PKT</p><div className="checkout-actions">
      <button className="button muted" disabled={action.busy} onClick={()=>action.run(()=>perform('reschedule',{decision:'decline'}))}>Decline</button>
      <button className="button" disabled={action.busy} onClick={()=>action.run(()=>perform('reschedule',{decision:'approve'}))}>Approve Reschedule</button>
    </div></div>}
    {!pendingReschedule && booking.status === 'Awaiting vendor' && <button className="button" disabled={action.busy} onClick={() => action.run(()=>perform('confirm'))}>Confirm Ride</button>}
    {!pendingReschedule && booking.bookingStatus === 'Confirmed' && next && (next[0] === 'otp_verified'
      ? <form className="profile-fields" onSubmit={event=>submitForm(event,action,values=>perform('ride-stage',{stage:next[0],code:values.code}))}>
        <label>Customer ride OTP<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
        <button className="button" disabled={action.busy}>{next[1]}</button>
      </form>
      : <button className="button" disabled={action.busy} onClick={()=>action.run(()=>perform('ride-stage',{stage:next[0]}))}>{next[0] === 'settled' && booking.paymentMethod === 'arrival' ? 'Mark Payment Collected' : next[1]}</button>)}
    <ActionNotice action={action}/>
    <VendorRideControls booking={booking} refresh={refresh}/>
    <VendorBookingTools booking={booking} refresh={refresh} showChat={selected}/>
  </article>
}

function RideTimeline({ booking }) {
  if (booking.bookingStatus === 'Canceled') return null
  const count = rideTimeline.length
  const completed = Math.max(0, Math.min(count, booking.ratedAt ? count : (booking.timelineStep || 1) - 1))
  const icons = [Check, Hourglass, CarFront, UserRound, MapPin, ShieldCheck, Play, Check, Wallet, Star]
  return <section className="ride-timeline" aria-label="Ride status"><header><h2>Ride Status</h2><div><span>Booking progress: {completed} of {count}</span><progress aria-label="Booking progress" value={completed} max={count}/></div></header>
    <ol>{rideTimeline.map((label,index) => {
      const current = index === completed && completed < count
      const Icon = index < completed ? Check : icons[index]
      return <li key={label} className={index<completed?'done':current?'current':''} aria-current={current?'step':undefined}><span><Icon size={19}/></span>{label}</li>
    })}</ol>
  </section>
}

function RescheduleForm({ booking, refresh }) {
  const [open, setOpen] = useState(false)
  const action = useAction()
  const request = booking.reschedule
  return <section className="ride-reschedule">
    {request && <p role="status"><strong>Reschedule {request.status === 'requested' ? 'awaiting vendor approval' : request.status}</strong><br/>{formatDate(request.start)} at {request.startTime} PKT</p>}
    {booking.canReschedule && <>
      <button className="button muted" type="button" onClick={()=>setOpen(value=>!value)}>{open ? 'Close Reschedule' : 'Reschedule Booking'}</button>
      {open && <form className="profile-fields" onSubmit={event=>submitForm(event,action,async values=>{
        await api('/bookings/'+booking.id+'/reschedule',{method:'POST',body:values})
        setOpen(false)
        refresh()
      })}>
        <p>Request the change at least 30 minutes before both pickup times. The vendor must approve it before your schedule changes.</p>
        <label>New pickup date<input name="start" type="date" min={pakistanDate()} defaultValue={booking.start} required/></label>
        <label>New pickup time (PKT)<input name="startTime" type="time" defaultValue={booking.startTime} required/></label>
        <button className="button" disabled={action.busy}>Request Reschedule</button>
        <ActionNotice action={action}/>
      </form>}
    </>}
  </section>
}
