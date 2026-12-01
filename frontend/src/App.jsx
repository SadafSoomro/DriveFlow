import { imageUrl } from './images'
import { VehicleDetails } from './VehicleDetails'
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams, useParams } from 'react-router-dom'
import { ArrowRight, Bell, ChevronDown, CircleHelp, Handshake, House, Mail, CalendarDays, CarFront, CheckCircle2, ChevronLeft, ChevronRight, Crown, Fuel, Headset, Heart, MapPin, Menu, Search, ShieldCheck, Store, Tag, UserRound, BusFront, X, Zap } from 'lucide-react'
import { cities, money } from '../../shared/data.js'
import { api, useResource } from './api'
import { pakistanDate, rentalAreas, rentalLocation, tripSchedule, availabilityWindow } from '../../shared/rental.js'
import { Booking, BookingResult, Account, Auth, Info, PasswordRecovery, VerifyEmail, VendorProfile } from './views'
import { HomeSections, HomeFooter } from './HomeSections'
import { Admin } from './Admin'
import { VendorDashboard } from './VendorDashboard'
import { HomeChatWidget } from './Assistant'
import { PhotoCredits } from './PhotoCredits'

export const SiteContext = createContext()
const categories = [['All Cars', CarFront], ['Economy', CarFront], ['Sedan', CarFront], ['SUV', CarFront], ['Luxury', Crown], ['Hatchback', CarFront], ['Hybrid / Electric', Zap], ['Van / MPV', BusFront]]
const benefits = [[CarFront,'Wide Car Selection','Economy to Luxury'],[Tag,'Transparent Pricing','No hidden charges'],[CalendarDays,'Flexible Rentals','Hourly, Daily, Weekly & Monthly'],[ShieldCheck,'Secure & Safe','Secure booking and document handling'],[MapPin,'Multiple Locations','Pick up & drop off anywhere']]
const steps = [[Search,'Search & Compare','Find the right car from multiple vendors.'],[CalendarDays,'Book Instantly','Choose dates and pickup and drop-off locations.'],[CarFront,'Pick Up & Drive','Collect your car or get it delivered to you.'],[CheckCircle2,'Return & Review','Return the car and share your experience.']]
export function Logo() {
  return <Link className="logo" to="/" aria-label="DriveFlow home"><img src={imageUrl('driveflow-logo.svg')} width="184" height="39" alt=""/></Link>
}
const mainLinks = [['Home','/',House],['Cars','/cars',CarFront],['Vendors','/vendors',Handshake],['How It Works','/how-it-works',CircleHelp],['Pricing','/pricing',Tag],['Contact','/contact',Mail]]

function Header() {
  const { user, signOut } = useContext(SiteContext)
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const drawer = React.useRef(null)
  const accountPath = user?.vendorSlug ? '/vendor' : '/account/profile'
  const accountLabel = user?.vendorSlug ? 'Vendor Dashboard' : 'My Account'
  const statusPage = pathname.startsWith('/booking-result/')
  const vendorPage = pathname === '/vendors' || pathname.startsWith('/vendors/')

  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => {
    const dialog = drawer.current
    if (menuOpen && !dialog.open) dialog.showModal()
    else if (!menuOpen && dialog.open) dialog.close()
  }, [menuOpen])
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)')
    function closeOnDesktop(event) { if (event.matches) setMenuOpen(false) }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const navigation = mainLinks.map(([name,to,Icon]) => <NavLink key={to} to={to} end={to !== '/vendors'} onClick={() => setMenuOpen(false)}><Icon size={15} aria-hidden="true"/>{name}</NavLink>)
  const accountActions = user ? <>
    {user.isAdmin && <Link className="button outline" to="/admin">Admin Panel</Link>}
    <Link className="button outline" to={accountPath}>{accountLabel}</Link>
    <button className="button" onClick={() => { setMenuOpen(false); signOut() }}>Log Out</button>
  </> : <><Link className="button outline" to="/login">Login</Link><Link className="button" to="/signup">Sign Up</Link></>

  return <header className={'header' + (statusPage ? ' booking-status-navbar' : vendorPage ? ' vendor-nav' : '')}>
    <div className="wrap navbar">
      <Logo/>
      <button className="mobile-menu-toggle" type="button" aria-label="Open navigation" aria-haspopup="dialog" aria-controls="mobile-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={24}/></button>
      <nav aria-label="Main navigation">{navigation}</nav>
      <div className="nav-actions">{user && statusPage ? <>
        <Link className="booking-navbar-bell" to="/account/notifications" aria-label="Notifications"><Bell size={22}/></Link>
        <details className="booking-navbar-account"><summary><span><UserRound size={20}/></span>My Account <ChevronDown size={15}/></summary><div>
          <Link to={accountPath}>{user.vendorSlug ? accountLabel : 'Profile'}</Link>
          {user.isAdmin && <Link to="/admin">Admin Panel</Link>}
          <button type="button" onClick={() => signOut()}>Log Out</button>
        </div></details>
      </> : accountActions}</div>
    </div>
    <dialog id="mobile-navigation" className="mobile-nav-drawer" aria-label="Site menu" ref={drawer} onCancel={event => { event.preventDefault(); setMenuOpen(false) }} onClick={event => { if (event.target === event.currentTarget) setMenuOpen(false) }}>
      <div className="mobile-nav-content">
        <div className="mobile-nav-heading" onClick={event => { if (event.target.closest('a')) setMenuOpen(false) }}><Logo/><button type="button" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={22}/></button></div>
        <nav aria-label="Mobile navigation">{navigation}</nav>
        <div className="mobile-nav-actions" onClick={event => { if (event.target.closest('a')) setMenuOpen(false) }}>
          {user && statusPage && <Link className="button outline" to="/account/notifications"><Bell size={16}/> Notifications</Link>}
          {accountActions}
        </div>
      </div>
    </dialog>
  </header>
}
export function CarPhoto({ car, className = '', loading = 'eager' }) {
  return <img className={'car-photo ' + className} src={car.images?.[0] || car.photoUrl || imageUrl(car.photo ? car.photo + '.jpg' : 'driveflow-logo.svg')} referrerPolicy="no-referrer" alt={car.name} loading={loading} decoding="async"/>
}
export function Card({ car, tripSearch, comparison }) {
  const { user, toggleFavorite } = useContext(SiteContext)
  const { search: currentSearch } = useLocation()
  const search = tripSearch || currentSearch
  const [error, setError] = useState('')
  const saved = Boolean(user?.favorites.includes(car.id))
  return <article className="car-card"><div className="card-media"><Link to={'/cars/' + car.id + search}><CarPhoto car={car} loading="lazy"/></Link><span className={'badge ' + car.tone}>{car.badge}</span><button className={'favorite ' + (saved ? 'saved' : '')} aria-label={saved ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={saved} onClick={()=>{setError('');toggleFavorite(car.id, !saved).catch(error=>setError(error.message))}}><Heart size={20}/></button></div><div className="card-body"><div><Link className="car-name" to={'/cars/' + car.id + search}>{car.name}</Link><div className="rating">{car.reviews ? <><b>★</b> {car.rating} <span>({car.reviews} reviews)</span></> : <span>No reviews yet</span>}</div><div className="specs"><span><UserRound/> {car.seats} Seats</span><span><CarFront/> {car.transmission || 'Transmission unlisted'}</span><span><Fuel/> {car.fuel}</span></div></div><div className="card-action"><div>PKR <strong>{money(car.price)}</strong> /day</div><Link className="button small" to={'/booking/' + car.id + search}>Book Now <ArrowRight size={14}/></Link></div></div>{car.vendorVerified && <span className="verified-vendor"><ShieldCheck size={15}/> Verified Vendor</span>}{comparison && <label className="compare-option"><input type="checkbox" checked={comparison.ids.includes(car.id)} disabled={comparison.ids.length >= 3 && !comparison.ids.includes(car.id)} onChange={()=>comparison.toggle(car.id)}/> Compare</label>}{error && <p className="card-error" role="alert">{error}</p>}</article>
}
function SearchBox({ onTripChange }) {
  const navigate = useNavigate()
  const [within, setWithin] = useState(false)
  const [pickup, setPickup] = useState('Lahore')
  const [dropoff, setDropoff] = useState('Islamabad')
  const [pickupArea, setPickupArea] = useState('')
  const [dropoffArea, setDropoffArea] = useState('')
  const [edited, setEdited] = useState(false)
  const [pickupDate, setPickupDate] = useState(() => pakistanDate(1))
  const returnCity = within ? pickup : dropoff
  const trip = '?' + new URLSearchParams({ location: pickup, pickup, return: returnCity, pickupArea, dropoffArea, ...(!within ? { start: pickupDate } : {}), mode: 'With Driver' })
  useEffect(() => { onTripChange(edited ? trip : '') }, [edited, trip, onTripChange])
  function chooseTrip(next) {
    if (next === within) { setEdited(true); return }
    setEdited(true)
    setWithin(next)
    setDropoffArea('')
    if (!next && dropoff === pickup) setDropoff(cities.find(city => city !== pickup))
  }
  function changePickup(city) {
    setPickup(city)
    setPickupArea('')
    setDropoffArea('')
    if (city === dropoff) setDropoff(cities.find(item => item !== city))
  }
  return <form className="search-box" onChange={()=>setEdited(true)} onSubmit={event=>{event.preventDefault(); navigate('/cars' + trip)}}>
    <div className="search-tabs"><button type="button" className={within ? 'button' : 'button muted'} aria-pressed={within} onClick={()=>chooseTrip(true)}><MapPin size={22}/>Within City</button><button type="button" className={within ? 'button muted' : 'button'} aria-pressed={!within} onClick={()=>chooseTrip(false)}><CarFront size={22}/>City to City</button></div>
    <div className="search-panel"><div className="vendor-note"><UserRound size={17}/> All rentals include a driver</div><div className="search-fields trip-locations">
      <label className="search-field"><MapPin/><span>Pickup City<select name="location" value={pickup} onChange={e=>changePickup(e.target.value)}>{cities.map(city=><option key={city}>{city}</option>)}</select></span></label>
      <label className="search-field"><MapPin/><span>Pickup Area<select name="pickupArea" value={pickupArea} required onChange={e=>{setPickupArea(e.target.value);if(within&&e.target.value===dropoffArea)setDropoffArea('')}}><option value="">Select area</option>{rentalAreas[pickup].map(area=><option key={area}>{area}</option>)}</select></span></label>
      <label className="search-field"><MapPin/><span>Drop-off City<select value={returnCity} disabled={within} onChange={e=>{setDropoff(e.target.value);setDropoffArea('')}}>{cities.filter(city=>within ? city===pickup : city!==pickup).map(city=><option key={city}>{city}</option>)}</select></span></label>
      <label className="search-field"><MapPin/><span>Drop-off Area<select name="dropoffArea" value={dropoffArea} required onChange={e=>setDropoffArea(e.target.value)}><option value="">Select area</option>{rentalAreas[returnCity].filter(area=>!within||area!==pickupArea).map(area=><option key={area}>{area}</option>)}</select></span></label>
    </div><div className="search-fields">
      {!within && <label className="search-field"><CalendarDays/><span>Pickup Date<input name="start" type="date" min={pakistanDate()} value={pickupDate} onChange={event=>setPickupDate(event.target.value)} required/></span></label>}
      <button className="button search-button"><Search size={19}/>Search Cars</button></div></div>
  </form>
}
function CategoryButtons({ selected, onSelect }) {
  return <div className="categories">{categories.map(([name,Icon])=><button key={name} className={selected===name ? 'selected' : ''} onClick={()=>onSelect(name)}><Icon size={21}/>{name}</button>)}</div>
}
function SortControls({ location, setLocation, sort, setSort }) {
  return <div className="sorts"><label><MapPin size={15}/><select aria-label="Filter by location" value={location} onChange={e=>setLocation(e.target.value)}><option value="">All Locations</option>{cities.map(city=><option key={city}>{city}</option>)}</select></label><label>Sort by: <select aria-label="Sort cars" value={sort} onChange={e=>setSort(e.target.value)}><option value="popular">Popular</option><option value="low">Price: Low to High</option><option value="high">Price: High to Low</option><option value="rating">Top Rated</option></select></label></div>
}
export function filterCars(cars, { category, location, sort, fuel = [], maxPrice = 50000, seats = 0, transmission = '', ac = false, bags = 0 }) {
  const results = cars.filter(car=>(category==='All Cars'||car.category===category)&&(!location||car.location===location)&&(!fuel.length||fuel.includes(car.fuel))&&car.price<=maxPrice)
  const matches = results.filter(car => (!seats || car.seats >= seats) && (!transmission || car.transmission === transmission) && (!ac || car.airConditioning === true) && (!bags || car.luggageCapacity >= bags))
  if (sort==='low') matches.sort((a,b)=>a.price-b.price)
  if (sort==='high') matches.sort((a,b)=>b.price-a.price)
  if (sort==='rating') matches.sort((a,b)=>(b.rating ?? -1)-(a.rating ?? -1)||b.reviews-a.reviews)
  if (sort==='popular') matches.sort((a,b)=>(b.bookings || 0)-(a.bookings || 0)||b.reviews-a.reviews)
  return matches
}
function Grid({ inventory, tripSearch, comparison }) {
  return inventory.length ? <div className="car-grid">{inventory.map(car=><Card key={car.id} car={car} tripSearch={tripSearch} comparison={comparison}/>)}</div> : <p className="empty">No cars match these filters.</p>
}
export function HowSteps() {
  return <div className="how-steps">{steps.map(([Icon,name,description],index)=><div className="how-step" key={name}><span className="step-icon"><Icon size={22}/></span><strong>{index+1}. {name}</strong><p>{description}</p>{index<steps.length-1&&<ArrowRight className="step-arrow" size={20}/>}</div>)}</div>
}
export function ResourceStatus({ resource }) {
  return resource.error
    ? <div className="empty" role="alert"><p>{resource.error}</p><button className="button muted" onClick={resource.refresh}>Retry</button></div>
    : <p className="empty" role="status">Loading…</p>
}

export function CustomerReviews({ carId }) {
  const { user } = useContext(SiteContext)
  const resource = useResource('/reviews' + (carId ? '?car=' + encodeURIComponent(carId) : ''))
  const privateReviews = useResource(user && carId ? '/account/reviews?car=' + encodeURIComponent(carId) + '&hidden=1' : null)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const reviews = [...(privateReviews.data || []), ...(resource.data || [])]
  if (!reviews.length) return privateReviews.loading ? <ResourceStatus resource={privateReviews}/> : <p className="empty">No customer reviews yet.</p>
  return <div className="customer-reviews">{reviews.map(review => <article className="panel car-review" key={review._id || review.booking}>
    <header><strong>{review.author || user?.name}</strong><span className="stars" aria-label={review.rating + ' out of 5'}>{'\u2605'.repeat(review.rating)}</span></header>
    {review.testReview && <small className="status">Test review</small>}
    {review.hiddenAt && <small className="status">Your review &middot; only visible to you here</small>}
    <p>{review.text}</p><small>{review.carName}{review.createdAt && ' \u00b7 ' + new Date(review.createdAt).toLocaleDateString('en-GB',{dateStyle:'medium'})}</small>
  </article>)}</div>
}

export function Testimonials({ showLink = true }) {
  return <div className="testimonials"><div className="section-heading"><h2>What Our Customers Say</h2>{showLink && <Link to="/reviews">View All Reviews <ArrowRight size={15}/></Link>}</div><CustomerReviews/></div>
}
function Home() {
  const [tripSearch, setTripSearch] = useState('')
  const { cars, fleet } = useContext(SiteContext)
  const localCars = cars.filter(car => ['suzuki-alto', 'suzuki-cultus', 'toyota-yaris', 'kia-sportage'].includes(car.id))
  const [category,setCategory]=useState('All Cars'), [location,setLocation]=useState(''), [sort,setSort]=useState('popular')
  return <><main><section className="hero"><div className="hero-photo"/><div className="wrap hero-content"><h1>Rent the Perfect Car<br/> for Any Journey</h1><p>Compare cars from trusted rental companies, book instantly,<br className="desktop"/> and drive with confidence.</p><div className="trust">{[[ShieldCheck,'Local Rental Vendors'],[CalendarDays,'Instant Booking'],[Headset,'24/7 Support']].map(([Icon,label])=><span key={label}><Icon size={27}/>{label}</span>)}</div><SearchBox onTripChange={setTripSearch}/><div className="benefits">{benefits.map(([Icon,title,description])=><div key={title}><Icon size={34}/><span><strong>{title}</strong><small>{description}</small></span></div>)}</div></div></section><section className="wrap inventory"><div className="section-heading"><h2>Browse by Category</h2><Link to={'/cars' + tripSearch}>View All Categories <ArrowRight size={15}/></Link></div><CategoryButtons selected={category} onSelect={setCategory}/><div className="section-heading featured-heading"><h2>{category === 'All Cars' ? 'Featured Cars' : category}</h2><SortControls {...{location,setLocation,sort,setSort}}/></div>{fleet.loading || fleet.error ? <ResourceStatus resource={fleet}/> : <Grid tripSearch={tripSearch} inventory={filterCars(cars,{category,location,sort}).slice(0,category==='All Cars'?4:6)}/>}</section><section className="home-bottom"><div className="wrap bottom-grid"><div><h2>How <em>DriveFlow</em> Works</h2><p>Renting a car is simple, fast, and fully online.</p><HowSteps/></div><Testimonials/></div></section>{localCars.length > 0 && <section className="wrap home-section" aria-labelledby="pakistani-fleet"><div className="section-heading"><h2 id="pakistani-fleet">Popular Cars in Pakistan</h2><Link to={'/cars' + tripSearch}>Browse Full Fleet <ArrowRight size={15}/></Link></div><Grid tripSearch={tripSearch} inventory={localCars}/></section>}<HomeSections/></main><HomeChatWidget/></>
}
function Listing() {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const { cars, recentlyViewed } = useContext(SiteContext)
  const [compareIds, setCompareIds] = useState([])
  const comparison = {
    ids: compareIds,
    toggle: id => setCompareIds(current => current.includes(id) ? current.filter(item => item !== id) : current.length < 3 ? [...current, id] : current),
  }
  const [params,setParams]=useSearchParams()
  const category=params.get('category')||'All Cars', location=params.get('location')||'', sort=params.get('sort')||'popular', fuel=params.getAll('fuel'), maxPrice=Number(params.get('maxPrice'))||50000
  const update=(key,value)=>setParams(previous=>{const next=new URLSearchParams(previous);next.delete(key);for(const item of [].concat(value).filter(Boolean)) next.append(key,item);return next})
  const tripPickup = params.get('pickup')
  const tripReturn = params.get('return')
  const hasTrip = cities.includes(tripPickup) && cities.includes(tripReturn)
  function resetFilters() {
    const next = new URLSearchParams(params)
    for (const key of ['category', 'location', 'sort', 'fuel', 'maxPrice', 'seats', 'transmission', 'ac', 'bags', 'availableDate', 'availableTime']) next.delete(key)
    if (hasTrip) next.set('location', tripPickup)
    setParams(next)
  }
  const query = new URLSearchParams()
  if (hasTrip) query.set('tripType', tripPickup === tripReturn ? 'within' : 'between')
  for (const key of ['start','end','startTime','endTime','mode']) {
    if (params.has(key)) query.set(key, params.get(key))
  }
  if (hasTrip) for (const [key, value] of Object.entries(tripSchedule(tripPickup === tripReturn ? undefined : params.get('start')))) query.set(key, value)
  const availabilityDate = params.get('availableDate')
  const availabilityTime = params.get('availableTime')
  const availability = availabilityWindow(availabilityDate, availabilityTime)
  if (availability) for (const [key, value] of Object.entries(availability)) query.set(key, value)
  const fleet = useResource('/cars?' + query)
  const inventory=filterCars(fleet.data || [], {category,location,sort,fuel,maxPrice,seats:Number(params.get('seats')),transmission:params.get('transmission'),ac:params.get('ac')==='1',bags:Number(params.get('bags'))})
  return <main className="wrap page listing"><div className="browse-heading"><h1>Find a Rental Car</h1><p>Compare cars by location, category, and daily rate.</p>{hasTrip && <p className="trip-summary"><strong>{tripPickup === tripReturn ? 'Within City' : 'City to City'}</strong> · {rentalLocation(tripPickup, params.get('pickupArea'))} <ArrowRight size={15}/> {rentalLocation(tripReturn, params.get('dropoffArea'))}</p>}</div><aside className="panel filters"><div className="section-heading"><h3 className="filters-desktop-title">Filters</h3><button type="button" className="filters-toggle" aria-expanded={filtersOpen} aria-controls="listing-filter-options" onClick={() => setFiltersOpen(open => !open)}>Filters <ChevronDown size={17}/></button><button type="button" className="text-button" onClick={resetFilters}>Reset</button></div><div className="listing-filter-options" id="listing-filter-options" data-expanded={filtersOpen}><fieldset><legend>Car Type</legend>{categories.map(([label])=><label key={label}><input type="radio" name="category" checked={category===label} onChange={()=>update('category',label==='All Cars'?'':label)}/> {label}</label>)}</fieldset><fieldset><legend>Price per day</legend><label>Up to PKR {money(maxPrice)}<input className="price-filter" aria-label="Maximum daily price" type="range" min="1000" max="50000" step="500" value={maxPrice} onChange={e=>update("maxPrice",e.target.value)}/></label></fieldset><AdvancedCarFilters params={params} update={update}/><fieldset><legend>Fuel Type</legend>{['Petrol','Diesel','Hybrid','Electric'].map(type=><label key={type}><input type="checkbox" checked={fuel.includes(type)} onChange={()=>update('fuel',fuel.includes(type)?fuel.filter(item=>item!==type):[...fuel,type])}/> {type}</label>)}</fieldset><button type="button" className="button filters-done" onClick={() => setFiltersOpen(false)}>Show {inventory.length} Cars</button></div></aside><section><AvailabilityFilter key={availabilityDate + '/' + availabilityTime} date={availabilityDate} time={availabilityTime} onApply={(date,time)=>setParams(previous=>{const next=new URLSearchParams(previous);next.set('availableDate',date);next.set('availableTime',time);return next})}/>{compareIds.length > 0 && <CompareCars cars={compareIds.map(id=>cars.find(car=>car.id===id)).filter(Boolean)} remove={comparison.toggle}/>}<div className="section-heading listing-title"><h2>Available Cars ({inventory.length})</h2><SortControls {...{location,sort,setLocation:value=>update('location',value),setSort:value=>update('sort',value)}}/></div>{fleet.loading || fleet.error ? <ResourceStatus resource={fleet}/> : <Grid inventory={inventory} comparison={comparison}/>}<RecentlyViewed ids={recentlyViewed} cars={cars}/></section></main>
}
function CarDetails() {
  const { id } = useParams()
  const { cars, fleet, recordViewed } = useContext(SiteContext)
  const [params] = useSearchParams()
  const car = cars.find(item => item.id === id)
  useEffect(() => { if (car) recordViewed(car.id) }, [car, recordViewed])
  if (fleet.loading || fleet.error) return <main className="wrap page"><ResourceStatus resource={fleet}/></main>
  if (!car) return <Missing/>
  return <VehicleDetails key={car.id + params.toString()} car={car} cars={cars} params={params}/>
}
function Missing(){return <main className="wrap page"><h1>Page not found</h1><Link className="button" to="/">Back to Home</Link></main>}
export function App() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash === "#rental-faqs") document.getElementById("rental-faqs")?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  const fleet = useResource('/cars')
  const session = useResource('/auth/session')
  const [override, setOverride] = useState(undefined)
  const [notice, setNotice] = useState('')
  const [recentlyViewed, setRecentlyViewed] = useState(() => {
    try {
      const ids = JSON.parse(localStorage.getItem('driveflow-recent-cars') || '[]')
      return Array.isArray(ids) ? ids.filter(id => typeof id === 'string').slice(0, 6) : []
    } catch { return [] }
  })
  const recordViewed = useCallback(id => setRecentlyViewed(previous => previous[0] === id ? previous : [id, ...previous.filter(item => item !== id)].slice(0, 6)), [])
  useEffect(() => {
    try { localStorage.setItem('driveflow-recent-cars', JSON.stringify(recentlyViewed)) } catch {}
  }, [recentlyViewed])
  const clearAccountState = useCallback(() => {
    setOverride(null)
    setRecentlyViewed([])
    try { localStorage.removeItem('driveflow-recent-cars') } catch {}
  }, [])
  useEffect(() => {
    function onAccountDeleted(event) {
      if (event.key === 'driveflow-account-deleted' && event.newValue) clearAccountState()
    }
    window.addEventListener('storage', onAccountDeleted)
    return () => window.removeEventListener('storage', onAccountDeleted)
  }, [clearAccountState])
  function clearDeletedAccount() {
    clearAccountState()
    try {
      localStorage.setItem('driveflow-account-deleted', String(Date.now()))
      localStorage.removeItem('driveflow-account-deleted')
    } catch {}
  }
  const navigate = useNavigate()
  const user = override === undefined ? session.data?.user : override
  async function toggleFavorite(id, saved) {
    if (!user) {
      navigate('/login?next=' + encodeURIComponent(pathname + window.location.search))
      return
    }
    const result = await api('/account/favorites/' + encodeURIComponent(id), { method: 'PUT', body: { saved } })
    setOverride(current => current === null ? null : ({ ...(current || user), favorites: result.favorites }))
  }
  async function signOut(destination = '/') {
    try {
      await api('/auth/logout', { method: 'POST' })
      setOverride(null)
      navigate(destination, { replace: true })
    } catch (error) { setNotice(error.message) }
  }
  return <SiteContext.Provider value={{ cars: fleet.data || [], fleet, session, user, setUser: setOverride, clearDeletedAccount, toggleFavorite, signOut, recentlyViewed, recordViewed }}>{!/^\/(?:admin|vendor)(?:\/|$)/.test(pathname) && <Header/>}{notice && <p className="wrap page-error" role="alert">{notice}</p>}<div className="route-content"><Routes><Route path="/" element={<Home/>}/><Route path="/admin/:section?" element={<RequireAccount><Admin/></RequireAccount>}/><Route path="/assistant" element={<Navigate replace to="/?chat=open"/>}/><Route path="/cars" element={<Listing/>}/><Route path="/cars/:id" element={<CarDetails/>}/><Route path="/booking/:id" element={<RequireAccount customerBooking><Booking/></RequireAccount>}/><Route path="/booking-result/:id" element={<RequireAccount><BookingResult/></RequireAccount>}/><Route path="/account/:section" element={<RequireAccount><Account/></RequireAccount>}/><Route path="/login" element={<Auth mode="login"/>}/><Route path="/signup" element={<Auth mode="signup"/>}/><Route path="/vendor/:section?" element={<RequireAccount><VendorDashboard/></RequireAccount>}/><Route path="/vendors/:slug" element={<VendorProfile/>}/><Route path="/verify-email" element={<VerifyEmail/>}/><Route path="/forgot-password" element={<PasswordRecovery key="forgot"/>}/><Route path="/reset-password" element={<PasswordRecovery key="reset" reset/>}/><Route path="/photo-credits" element={<PhotoCredits/>}/>{['vendors','pricing','contact','how-it-works','reviews'].map(section=><Route key={section} path={'/'+section} element={<Info section={section}/>}/>)}<Route path="*" element={<Missing/>}/></Routes></div>{!/^\/(?:admin|vendor)(?:\/|$)/.test(pathname) && <HomeFooter><Logo/></HomeFooter>}</SiteContext.Provider>
}

function RequireAccount({ children, customerBooking = false }) {
  const { user, session, signOut } = useContext(SiteContext)
  const { pathname, search } = useLocation()
  if (customerBooking && user?.vendorSlug) return <main className="wrap page">
    <section className="panel vendor-booking-notice">
      <h1>Please log in as a user to book a ride.</h1>
      <p>Switch to a customer account to continue with your selected car and trip.</p>
      <div className="checkout-actions">
        <button className="button" onClick={() => signOut('/login?next=' + encodeURIComponent(pathname + search))}>Sign in as a Customer</button>
        <Link className="button muted" to="/cars">Browse Cars</Link>
      </div>
    </section>
  </main>
  if (user) return children
  if (session.loading || session.error) return <main className="wrap page"><ResourceStatus resource={session}/></main>
  return <Navigate replace to={'/login?next=' + encodeURIComponent(pathname + search)}/>
}

function AdvancedCarFilters({ params, update }) {
  return <fieldset className="advanced-car-filters"><legend>Vehicle Features</legend>
    <label>Minimum seats<select value={params.get('seats') || ''} onChange={event=>update('seats',event.target.value)}><option value="">Any</option>{[4,5,7,8,12].map(seats=><option key={seats}>{seats}</option>)}</select></label>
    <label>Transmission<select value={params.get('transmission') || ''} onChange={event=>update('transmission',event.target.value)}><option value="">Any</option><option>Automatic</option><option>Manual</option></select></label>
    <label>Minimum bags<select value={params.get('bags') || ''} onChange={event=>update('bags',event.target.value)}><option value="">Any</option>{[1,2,3,4].map(bags=><option key={bags}>{bags}</option>)}</select></label>
    <label><input type="checkbox" checked={params.get('ac') === '1'} onChange={event=>update('ac',event.target.checked ? '1' : '')}/> Air conditioning</label>
  </fieldset>
}

function AvailabilityFilter({ date, time, onApply }) {
  return <form className="panel availability-filter" onSubmit={event=>{
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    onApply(fields.get('date'), fields.get('time'))
  }}>
    <div><h3>Check Availability</h3><small>Checks a 24-hour window from your selected time (PKT).</small></div>
    <label>Pickup date<input name="date" type="date" min={pakistanDate()} defaultValue={date || pakistanDate(1)} required/></label>
    <label>Pickup time<input name="time" type="time" defaultValue={time || '10:00'} required/></label>
    <button className="button">Check</button>
    {date && time && <p className="availability-result" role="status">Showing availability for {date} at {time} PKT.</p>}
  </form>
}

function CompareCars({ cars, remove }) {
  const rows = [
    ['Base daily rate', car => 'PKR ' + money(car.price)],
    ['Rating', car => car.reviews ? car.rating + ' (' + car.reviews + ' reviews)' : 'No reviews yet'],
    ['Seats', car => car.seats],
    ['Transmission', car => car.transmission],
    ['Air conditioning', car => car.airConditioning === true ? 'Yes' : car.airConditioning === false ? 'No' : null],
    ['Luggage', car => Number.isInteger(car.luggageCapacity) ? car.luggageCapacity + ' bags' : null],
    ['Fuel', car => car.fuel],
  ]
  return <section className="panel compare-panel" aria-labelledby="comparison-title">
    <h3 id="comparison-title">Compare Cars ({cars.length}/3)</h3>
    {cars.length < 2 && <p>Select at least two cars to compare.</p>}
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table><thead><tr><th scope="col">Feature</th>{cars.map(car=><th scope="col" key={car.id}>{car.name}<button className="text-button" type="button" aria-label={'Remove ' + car.name + ' from comparison'} onClick={()=>remove(car.id)}>Remove</button></th>)}</tr></thead>
    {cars.length >= 2 && <tbody>{rows.map(([label,value])=><tr key={label}><th scope="row">{label}</th>{cars.map(car=><td key={car.id}>{value(car) ?? 'Unlisted'}</td>)}</tr>)}</tbody>}</table></div>
  </section>
}

function RecentlyViewed({ ids, cars }) {
  const recent = ids.map(id=>cars.find(car=>car.id===id)).filter(Boolean)
  if (!recent.length) return null
  return <section className="recently-viewed" aria-labelledby="recent-cars"><h2 id="recent-cars">Recently Viewed Cars</h2><Grid inventory={recent}/></section>
}
