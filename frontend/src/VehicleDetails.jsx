import React, { useContext, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, CalendarDays, CarFront, Check, Heart, ChevronLeft, ChevronRight, FileText, Fuel, Headset, House, Images, Info, LockKeyhole, Luggage, MapPin, Maximize, MessageCircle, Settings, ShieldCheck, Star, Store, Users } from 'lucide-react'
import { CustomerReviews, SiteContext } from './App'
import { useResource } from './api'
import { imageUrl } from './images'
import { cities, money } from '../../shared/data.js'
import { pakistanDate, rentalAreas, tripFare, tripSchedule } from '../../shared/rental.js'

const detailTabs = [['Overview',Info],['Features',Star],['Rental Terms',FileText],['Reviews',MessageCircle]]
const photoSource = car => car.photoUrl || imageUrl(car.photo ? car.photo + '.jpg' : 'driveflow-logo.svg')

export function VehicleDetails({ car, params }) {
  const [tab, setTab] = useState(() => params.get('tab') === 'reviews' ? 'Reviews' : 'Overview')
  const vendor = useResource(car.vendor ? '/vendors/' + encodeURIComponent(car.vendor) : null).data
  const otherParams = new URLSearchParams(params)
  otherParams.delete('tab')
  const search = otherParams.size ? '?' + otherParams.toString() : ''
  const specifications = [
    [Users, car.seats && car.seats + ' Seats'],[Fuel,car.fuel],[Settings,car.transmission],[CarFront,car.category],
    [Luggage, Number.isInteger(car.luggageCapacity) && car.luggageCapacity + (car.luggageCapacity === 1 ? ' Bag' : ' Bags')],
  ].filter(([,label])=>label)
  return <main className="vehicle-page"><div className="wrap vehicle-layout">
    <div className="vehicle-content">
      <nav className="vehicle-crumbs" aria-label="Breadcrumb"><Link className="vehicle-desktop-crumb" to="/"><House size={15}/> Home</Link><ChevronRight className="vehicle-desktop-crumb" size={14}/><Link to={'/cars' + search} className="vehicle-list-back"><ArrowLeft size={15} aria-hidden="true"/> Rental Cars</Link><ChevronRight className="vehicle-desktop-crumb" size={14}/><span className="vehicle-desktop-crumb" aria-current="page">{car.name}</span></nav>
      <div className="vehicle-title"><div><h1>{car.name} {car.year && !car.name.endsWith(String(car.year)) ? car.year : null}</h1><p>{[car.category, car.location && car.location + ', Pakistan'].filter(Boolean).join(' · ')}</p></div>
        {car.reviews > 0 && <span className="vehicle-rating"><Star size={17} fill="currentColor"/><strong>{car.rating}</strong> ({car.reviews} reviews)</span>}
      </div>
      <VehicleGallery car={car}/>
      <ul className="vehicle-specs">{specifications.map(([Icon,label])=><li key={label} className={Icon === CarFront || Icon === Luggage ? 'vehicle-secondary-spec' : undefined}><Icon size={23}/>{label}</li>)}</ul>
      {car.vendor && <section className="vehicle-vendor">
        <span className="vehicle-vendor-icon" aria-hidden="true"><Store size={28}/></span>
        <div><h2>{vendor?.name || 'Rental Vendor'} {car.vendorVerified && <ShieldCheck size={19}/>}</h2>
          {vendor?.city && <p>{vendor.city}{vendor.area && ' · ' + vendor.area}</p>}
          {car.vendorVerified && <span className="vehicle-verified"><ShieldCheck size={15}/> Verified Vendor</span>}
        </div>
        <Link className="vehicle-vendor-link" aria-label="View vendor profile" to={'/vendors/' + car.vendor}><span>View Profile</span><ArrowRight size={16}/></Link>
      </section>}
      <div className="vehicle-info">
        <section>
          <div className="vehicle-tabs" aria-label="Vehicle information">{detailTabs.map(([label,Icon])=><button type="button" key={label} aria-pressed={tab===label} onClick={()=>setTab(label)}><Icon size={19}/>{label === 'Rental Terms' ? <><span className="vehicle-terms-full">Rental Terms</span><span className="vehicle-terms-short">Terms</span></> : label}</button>)}</div>
          <div className="vehicle-tab-content">
            {tab==='Overview' && <><h2>About this vehicle</h2><p>{car.name}{car.category ? ' is listed in the ' + car.category + ' category' : ' is available to browse'}{car.location ? ' in ' + car.location : ''}.{car.tripTypes?.length ? ' Trip options include ' + car.tripTypes.map(type=>type==='within'?'within-city':'city-to-city').join(' and ') + ' rides.' : ''}</p></>}
            {tab==='Features' && <><h2>Vehicle features</h2><ul>{specifications.map(([,label])=><li key={label}>{label}</li>)}{car.airConditioning === true && <li>Air conditioning</li>}</ul></>}
            {tab==='Rental Terms' && <><h2>Rental terms</h2><p>Bookings include a driver and require vendor confirmation. City-to-city rides require CNIC verification. Cancellation and refund eligibility is shown in your booking.</p><Link className="vehicle-terms-support" to="/contact"><Headset size={16}/> Contact Booking Support</Link></>}
            {tab==='Reviews' && <CustomerReviews carId={car.id}/>}
          </div>
        </section>
        <aside className="vehicle-perks">
          <Link className="vehicle-perk-secondary" to="/contact"><Headset size={17}/> Booking support</Link>
          <button className="vehicle-perk-secondary" type="button" onClick={()=>setTab('Rental Terms')}><ShieldCheck size={17}/> Rental and cancellation terms</button>
        </aside>
      </div>
    </div>
    <BookingPanel car={car} params={params}/>
  </div></main>
}

function VehicleGallery({ car }) {
  const { user, toggleFavorite } = useContext(SiteContext)
  const [favoriteError, setFavoriteError] = useState('')
  const saved = Boolean(user?.favorites?.includes(car.id))
  const photos = car.images?.length ? [...new Set(car.images)] : [photoSource(car)]
  const [selected,setSelected] = useState(0)
  const dialog = useRef(null)
  const index = selected % photos.length
  const go = by => setSelected(current=>(current + by + photos.length) % photos.length)
  const move = event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      go(event.key==='ArrowLeft'?-1:1)
    }
  }
  return <div className={'vehicle-gallery' + (photos.length > 1 ? ' has-thumbnails' : '')}>
    <div className="vehicle-primary-photo">
      <img src={photos[index]} alt={car.name + ', photo ' + (index+1)} referrerPolicy="no-referrer"/>
      <button type="button" className={'favorite vehicle-gallery-favorite' + (saved ? ' saved' : '')} aria-pressed={saved} aria-label={saved ? 'Remove from favorites' : 'Add to favorites'} onClick={() => {
        setFavoriteError('')
        toggleFavorite(car.id, !saved).catch(error => setFavoriteError(error.message))
      }}><Heart size={23}/></button>
      {photos.length > 1 && <span className="vehicle-photo-count"><Images size={18}/> {index+1} / {photos.length}</span>}
      <button className="vehicle-expand" type="button" aria-label="View full-size photo" onClick={()=>dialog.current?.showModal()}><Maximize size={19}/></button>
      {photos.length > 1 && <><button className="vehicle-gallery-arrow previous" type="button" onClick={()=>go(-1)} aria-label="Previous photo"><ChevronLeft/></button><button className="vehicle-gallery-arrow next" type="button" onClick={()=>go(1)} aria-label="Next photo"><ChevronRight/></button></>}
    </div>
    {photos.length > 1 && <div className="vehicle-thumbnails">{photos.map((source,i)=><button type="button" key={source} aria-label={'Show photo ' + (i+1)} aria-pressed={index===i} onClick={()=>setSelected(i)}><img src={source} alt="" loading="lazy" referrerPolicy="no-referrer"/></button>)}</div>}
    {favoriteError && <p className="page-error" role="alert">{favoriteError}</p>}
    <dialog className="vehicle-photo-dialog" ref={dialog} onKeyDown={move} aria-label={car.name + ' photos'}>
      <img src={photos[index]} alt={car.name + ', photo ' + (index+1)} loading="lazy"/>
      <div>{photos.length>1 && <button type="button" className="button muted" onClick={()=>go(-1)}>Previous</button>}
        <button type="button" className="button" onClick={()=>dialog.current?.close()}>Close</button>
        {photos.length>1 && <button type="button" className="button muted" onClick={()=>go(1)}>Next</button>}
      </div>
    </dialog>
  </div>
}

function BookingPanel({ car, params }) {
  const navigate = useNavigate()
  const supported = car.tripTypes || []
  const withinOnly = params.get('tripType') === 'within'
  const initial = params.get('pickup') || params.get('location')
  const initialReturn = params.get('return') || params.get('returnLocation')
  const preferredTrip = cities.includes(initial) && cities.includes(initialReturn) && initial !== initialReturn ? 'between' : 'within'
  const [trip,setTrip] = useState(withinOnly ? 'within' : supported.includes(preferredTrip) ? preferredTrip : supported[0] || 'within')
  const [pickup,setPickup] = useState(cities.includes(initial) ? initial : cities.includes(car.location) ? car.location : cities[0])
  const [dropoff,setDropoff] = useState(trip === 'between' && cities.includes(initialReturn) && initialReturn !== pickup ? initialReturn : cities.find(city=>city!==pickup))
  const destination = trip === 'within' ? pickup : dropoff
  const [pickupArea,setPickupArea] = useState(rentalAreas[pickup]?.includes(params.get('pickupArea')) ? params.get('pickupArea') : '')
  const [dropoffArea,setDropoffArea] = useState(rentalAreas[destination]?.includes(params.get('dropoffArea')) && (trip !== 'within' || params.get('dropoffArea') !== pickupArea) ? params.get('dropoffArea') : '')
  const [date,setDate] = useState(params.get('start') || pakistanDate(1))
  const [bookingOpen, setBookingOpen] = useState(false)
  const booking = useRef(null)
  const [feedback,setFeedback] = useState('')
  const ready = car.driverDailyRate > 0 && supported.includes(trip)
  const estimate = ready && pickupArea && dropoffArea ? tripFare({ pickup, dropoff:destination,pickupArea,dropoffArea,car,...tripSchedule(trip==='between'?date:undefined) }).amount : null
  function submit(event) {
    event.preventDefault()
    if (!ready || !pickupArea || !dropoffArea) {
      setFeedback('Choose your pickup and drop-off areas to continue.')
      return
    }
    const next = new URLSearchParams({ pickup, return:destination, pickupArea, dropoffArea, ...(trip==='between'?{start:date}:withinOnly?{tripType:'within'}:{}) })
    navigate('/booking/'+car.id+'?'+next)
  }
  function openBooking() {
    setBookingOpen(true)
    requestAnimationFrame(() => {
      booking.current?.focus({ preventScroll: true })
      booking.current?.scrollIntoView({ block: 'start' })
    })
  }
  return <>
    <aside className="vehicle-booking" id="vehicle-booking" ref={booking} tabIndex={-1} data-expanded={bookingOpen}>
    <div className="vehicle-booking-banner"><CalendarDays size={20}/> Book This Car</div>
    <form onSubmit={submit} className="vehicle-booking-form">
      <p className="vehicle-rate-label">Starting from</p><p className="vehicle-rate"><strong>PKR {money(car.price)}</strong> / day</p>
      {withinOnly ? <p className="locked-trip-type"><CarFront size={18}/> Within City</p> : <div className="vehicle-trip-toggle" aria-label="Trip type">{[['within','Within City',Building2],['between','City to City',MapPin]].map(([type,label,Icon])=><button type="button" key={type} disabled={!supported.includes(type)} aria-pressed={trip===type} onClick={()=>{
        if (trip !== type) {setTrip(type);setDropoffArea('');setFeedback('')}
      }}><Icon size={21}/>{label}</button>)}</div>}
      <label><span><Building2 size={18}/>Pickup City</span><select name="pickup" value={pickup} onChange={event=>{
        const city=event.target.value;setPickup(city);setPickupArea('');setDropoffArea('');if (city===dropoff) setDropoff(pickup)
      }}>{cities.map(city=><option key={city}>{city}</option>)}</select></label>
      {trip==='between' && <label><span><Building2 size={18}/>Drop-off City</span><select value={dropoff} onChange={event=>{setDropoff(event.target.value);setDropoffArea('')}}>{cities.filter(city=>city!==pickup).map(city=><option key={city}>{city}</option>)}</select></label>}
      <label><span><MapPin size={18}/>Pickup Location</span><select value={pickupArea} required onChange={event=>{
        const area=event.target.value;setPickupArea(area);if(trip==='within' && area===dropoffArea)setDropoffArea('')
      }}><option value="">Select pickup area</option>{rentalAreas[pickup]?.map(area=><option key={area}>{area}</option>)}</select></label>
      <label><span><MapPin size={18}/>Drop-off Location</span><select value={dropoffArea} required onChange={event=>setDropoffArea(event.target.value)}><option value="">Select destination area</option>{rentalAreas[destination]?.filter(area=>trip!=='within'||area!==pickupArea).map(area=><option key={area}>{area}</option>)}</select></label>
      {trip==='between' && <label><span><CalendarDays size={18}/>Pickup Date</span><input type="date" value={date} min={pakistanDate()} required onChange={event=>setDate(event.target.value)}/></label>}
      <div className={'vehicle-driver'+(ready?'':' unavailable')}>{ready?<Check size={17}/>:<Info size={17}/>} {ready ? 'Driver included in all bookings' : 'This trip is currently unavailable'}</div>
      <div className="vehicle-estimate"><span>{estimate===null?'Daily rate':'Estimated trip fare'}</span><span><strong>PKR {money(estimate ?? car.price)}</strong>{estimate===null?' / day':''}</span></div>
      {feedback && <p className="page-error" role="alert">{feedback}</p>}
      <button className="button vehicle-continue" disabled={!ready}>Continue to Booking <ArrowRight size={20}/></button>
      <p className="vehicle-booking-footer"><LockKeyhole size={16}/> Secure checkout</p>
    </form>
    </aside>
    {!bookingOpen && <div className="vehicle-mobile-booking">
      <span><strong>PKR {money(car.price)}</strong> / day</span>
      <button type="button" className="button" aria-controls="vehicle-booking" aria-expanded={bookingOpen} disabled={!ready} onClick={openBooking}>Book Now <ArrowRight size={18}/></button>
    </div>}
  </>
}

