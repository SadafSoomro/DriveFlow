import { DashboardNavigation } from './DashboardNavigation'
import React, { useContext, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { CalendarDays, CarFront, ClipboardList, CreditCard, Gauge, Mail, Plus, Store, Bell, Star, Users } from 'lucide-react'
import { ResourceStatus, SiteContext } from './App'
import { CatalogForm } from './Admin'
import { VendorComplaints } from './RideCollaboration'
import { DriverManager, VendorAlerts, VendorPayouts, VendorTeam } from './VendorOperations'
import { VendorBookings } from './views'
import { api, useResource } from './api'
import { money } from '../../shared/data.js'
import { pakistanDate } from '../../shared/rental.js'

const sections = [
  ['overview','Overview',Gauge], ['fleet','Cars & Drivers',CarFront], ['availability','Availability',CalendarDays],
  ['bookings','Bookings',ClipboardList], ['payments','Payments & History',CreditCard], ['inquiries','Inquiries',Mail], ['complaints','Complaints',Mail], ['reviews','Reviews',Star], ['drivers','Drivers',Users], ['alerts','Notifications',Bell], ['payouts','Payouts & Statements',CreditCard], ['team','Team Access',Users], ['profile','Vendor Profile',Store],
]
const sectionRoles = { fleet:'fleet', availability:'fleet', bookings:'dispatcher', inquiries:'dispatcher', complaints:'dispatcher', reviews:'dispatcher', drivers:'dispatcher', alerts:'dispatcher' }
const pkr = amount => 'PKR ' + money(amount || 0)
const reference = id => 'DF-' + String(id).slice(-8).toUpperCase()
const dateTime = value => value ? value.replace('T', ' ') : '—'

export function vendorSections(role = 'owner') {
  return sections.filter(([key]) => role === 'owner' || key === 'overview' || sectionRoles[key] === role)
}

export function VendorDashboard() {
  const { section = 'overview' } = useParams()
  const { user } = useContext(SiteContext)
  const profile = useResource(user?.vendorSlug ? '/vendor/overview' : null)
  const role = user?.vendorRole || 'owner'
  const allowed = vendorSections(role)
  const tab = allowed.find(([key]) => key === section)
  if (!user?.vendorSlug) return <main className="wrap page"><h1>Vendor access required</h1><Link to="/">Return to DriveFlow</Link></main>
  if (!tab) return <Navigate to="/vendor" replace/>
  return <main className="admin-layout">
    <DashboardNavigation basePath="/vendor" title="Vendor" sections={allowed} accountLink/>
    <div className="admin-main">
      <div className="admin-heading"><h1>{tab[1]}</h1><span>{profile.data?.profile.name || user.name}</span></div>
      {(profile.loading || profile.error) ? <ResourceStatus resource={profile}/> : <>
        {section === 'overview' && <VendorOverview data={profile.data} role={role}/>}
        {section === 'fleet' && <Fleet profile={profile} vendor={profile.data.profile}/>}
        {section === 'availability' && <Availability/>}
        {section === 'bookings' && <VendorBookings embedded/>}
        {section === 'payments' && <PaymentHistory/>}
        {section === 'inquiries' && <Inquiries profile={profile}/>}
        {section === 'drivers' && <DriverManager/>}
        {section === 'complaints' && <VendorComplaints/>}
        {section === 'reviews' && <VendorReviews/>}
        {section === 'alerts' && <VendorAlerts/>}
        {section === 'team' && <VendorTeam/>}
        {section === 'payouts' && <VendorPayouts/>}
        {section === 'profile' && <Profile profile={profile} vendor={profile.data.profile}/>}
      </>}
    </div>
  </main>
}

function VendorOverview({ data, role }) {
  const cards = [
    ['Total bookings',data.total,'payments',ClipboardList], ['Pending requests',data.awaiting,'bookings',ClipboardList],
    ['Active rides',data.live,'bookings',CalendarDays], ['Completed rides',data.completed,'payments',ClipboardList],
    ['Available cars',data.availableCars,'availability',CarFront], ['Available drivers',data.availableDrivers,'fleet',CarFront],
    ['Total revenue',pkr(data.collected - data.refunded),'payments',CreditCard],
    ['Refunds sent',pkr(data.refunded),'payments',CreditCard], ['Open inquiries',data.inquiries,'inquiries',Mail], ['Customer reviews',data.reviews,'reviews',Star],
  ]
  return <><div className="admin-metrics">{cards.filter(([, , path]) => role === 'owner' || sectionRoles[path] === role).map(([label,value,path,Icon]) => <Link key={label} className="panel admin-metric" to={'/vendor/' + path}><Icon size={20}/><strong>{value}</strong><span>{label}</span></Link>)}</div>
    {role === 'owner' && <RevenueGraph/>}
    {role !== 'fleet' && <div className="admin-overview-grid vendor-overview-details">
      <section className="panel admin-card"><h2>Upcoming bookings</h2>{data.upcoming.length ? data.upcoming.map(item => <div className="line-item" key={item._id}><span>{reference(item._id)} ? {item.car.name}</span><strong>{item.start} {item.startTime} PKT ? {item.status}</strong></div>) : <p>No upcoming bookings.</p>}</section>
      <section className="panel admin-card"><h2>Recent activity</h2>{data.recent.length ? data.recent.map(item => <div className="line-item" key={item.id + item.label}><span>{item.label} ? {reference(item.id)} ? {item.car}</span><strong>{new Date(item.date).toLocaleDateString('en-PK', {timeZone:'Asia/Karachi'})}</strong></div>) : <p>No activity yet.</p>}</section>
    </div>}
  </>
}

function useChange(refresh) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  async function run(path, method, body, onSuccess) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(path, { method, body })
      onSuccess?.()
      refresh()
      setMessage('Changes saved.')
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return { busy, error, message, run, reset: () => { setError(''); setMessage('') } }
}

function Feedback({ action }) {
  return <>{action.error && <p className="page-error" role="alert">{action.error}</p>}{action.message && <p className="contact-status" role="status">{action.message}</p>}</>
}

function Fleet({ vendor, profile }) {
  const resource = useResource('/vendor/fleet')
  const [selected, setSelected] = useState(null)
  const [managed, setManaged] = useState(null)
  const [query, setQuery] = useState('')
  const action = useChange(() => { resource.refresh(); profile.refresh() })
  const cars = (resource.data || []).filter(car => (car.name + ' ' + car.id).toLowerCase().includes(query.trim().toLowerCase()))
  function edit(car) { action.reset(); setManaged(null); setSelected(car) }
  return <>
    <div className="admin-toolbar">
      <label className="admin-search"><input type="search" placeholder="Search your fleet" aria-label="Search your fleet" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <button className="button" onClick={() => edit({})}><Plus size={17}/> Add Car</button>
    </div>
    <Feedback action={action}/>
    {selected && <section className="panel admin-card">
      <div className="admin-editor-heading"><h2>{selected._id ? 'Edit car' : 'Add car'}</h2><button className="button muted small" onClick={() => edit(null)}>Close</button></div>
      <CatalogForm key={selected._id || 'new'} section="fleet" item={selected} options={[vendor]} vendorMode busy={action.busy}
        onSave={values => action.run('/vendor/fleet' + (selected._id ? '/' + selected._id : ''), selected._id ? 'PUT' : 'POST', {
          ...values, tripTypes: (vendor.tripTypes || []).filter(type => values['car-' + type]),
          pricing: Object.fromEntries(['baseFare','perKm','hourly'].map(key => [key,Number(values[key] || 0)])),
        }, () => setSelected(null))}>
        <label>Registration number<input name="registrationNumber" maxLength={35} defaultValue={selected.registrationNumber || ''}/></label>
        <fieldset className="admin-checks"><legend>Car trip types</legend>{(vendor.tripTypes || []).map(type => <label className="admin-check" key={type}><input type="checkbox" name={'car-' + type} defaultChecked={!selected.tripTypes || selected.tripTypes.includes(type)}/>{type === 'within' ? 'Within city' : 'City to city'}</label>)}</fieldset>
        {[['baseFare','Base fare'],['perKm','Per km'],['hourly','Per hour']].map(([key,label]) => <label key={key}>{label} (PKR)<input name={key} type="number" min="0" max="1000000" defaultValue={selected.pricing?.[key] || 0}/></label>)}
        <p className="admin-actions">Leave custom rates at zero to use regular daily-rate pricing. Distance charges use the quoted route estimate. Save the car first to upload photos and registration documents.</p>
      </CatalogForm>
    </section>}
    {managed && <section className="panel admin-card"><div className="admin-editor-heading"><h2>{managed.name}</h2><button className="button muted small" onClick={() => setManaged(null)}>Close</button></div><VehicleManagement key={managed._id} car={managed} refresh={resource.refresh}/></section>}
    <section className="panel admin-card">
      {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : cars.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table">
        <thead><tr>{['Car','Category','Rate per day','Driver','Listing','Actions'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{cars.map(car => <tr key={car._id}><td>{car.name}</td><td>{car.category}</td><td>{pkr(car.price)}</td><td>{car.driver?.name || 'Unassigned'}</td><td><span className="status">{car.availability}</span></td>
          <td><div className="admin-actions"><button className="button muted small" onClick={() => edit(car)}>Edit</button>
            <button className="button muted small" onClick={() => { setSelected(null); setManaged(car); window.scrollTo(0,0) }}>Manage Car</button>
            <button className="button muted small" disabled={action.busy} onClick={() => {
              if (car.archivedAt || window.confirm('Hide this car from new customers? Existing bookings stay in place.')) action.run('/vendor/fleet/' + car._id, 'PATCH', { action: car.archivedAt ? 'restore' : 'archive' }, () => setSelected(null))
            }}>{car.archivedAt ? 'Restore' : 'Remove Car'}</button>
            {car.archivedAt && <button className="button muted small" disabled={action.busy} onClick={() => {
              if(window.confirm('Permanently delete this archived car?'))action.run('/vendor/fleet/'+car._id,'DELETE',undefined,()=>setSelected(null))
            }}>Delete Permanently</button>}</div></td></tr>)}</tbody>
      </table></div> : <p>No matching cars. Use Add Car to list a vehicle.</p>}
    </section>
  </>
}

function Availability() {
  const [date, setDate] = useState(pakistanDate)
  const [range, setRange] = useState('day')
  const resource = useResource('/vendor/availability?' + new URLSearchParams({date,range}))
  const action = useChange(resource.refresh)
  function block(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    action.run('/vendor/availability/' + form.carId, 'POST', { start: form.start, end: form.end }, () => setDate(form.start.slice(0,10)))
  }
  const cars = resource.data || []
  return <>
    <section className="panel admin-card"><h2>Block a car for maintenance or time off</h2>
      <form className="admin-form vendor-form" onSubmit={block}>
        <label>Car<select name="carId" required defaultValue=""><option value="">Choose a car</option>{cars.map(car => <option key={car.id} value={car.id}>{car.name}</option>)}</select></label>
        <label>Start (PKT)<input type="datetime-local" name="start" required/></label><label>End (PKT)<input type="datetime-local" name="end" required/></label>
        <div className="admin-actions"><button className="button" disabled={action.busy || !cars.length}>Block Dates</button></div>
      </form>
      <Feedback action={action}/>
    </section>
    <section className="panel admin-card">
      <div className="admin-editor-heading"><h2>Fleet schedule</h2><label>View <select aria-label="Calendar view" value={range} onChange={event=>setRange(event.target.value)}><option value="day">Day</option><option value="week">7 days</option><option value="month">Month</option></select></label><label className="admin-date">Date <input type="date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value) }}/></label></div>
      {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : cars.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table"><thead><tr><th>Car</th><th>Period</th><th>Reason</th><th>Action</th></tr></thead><tbody>
        {cars.flatMap(car => car.periods.length ? car.periods.map(slot => <tr key={slot.blockId || slot.booking}><td>{car.name}</td><td>{dateTime(slot.start)} → {dateTime(slot.end)}</td><td>{slot.blockId ? 'Unavailable' : 'Booking ' + reference(slot.booking)}</td><td>{slot.blockId && <button className="button muted small" disabled={action.busy} onClick={() => action.run('/vendor/availability/' + car.id + '/' + slot.blockId,'DELETE')}>Remove Block</button>}</td></tr>) : [<tr key={car.id}><td>{car.name}</td><td colSpan={3}>No reservations or blocks</td></tr>])}
      </tbody></table></div> : <p>Add a car to view its schedule.</p>}
    </section>
  </>
}

function PageControls({ page, total, setPage }) {
  return <div className="admin-pagination"><span>{total} records · Page {page} of {Math.max(1,Math.ceil(total / 20))}</span>
    <button className="button muted small" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
    <button className="button muted small" disabled={page * 20 >= total} onClick={() => setPage(value => value + 1)}>Next</button></div>
}

function PaymentHistory() {
  const [page, setPage] = useState(1)
  const resource = useResource('/vendor/history?page=' + page)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const data = resource.data
  return <section className="panel admin-card"><div className="admin-editor-heading"><h2>Reports</h2><div className="admin-actions">
    <a href="/api/vendor/exports/bookings">Bookings CSV</a><a href="/api/vendor/exports/earnings">Earnings CSV</a><a href="/api/vendor/exports/maintenance">Maintenance CSV</a>
  </div></div>{data.items.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table">
    <thead><tr>{['Booking','Route','Ride status','Method','Amount','Payment','Refund'].map(label => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{data.items.map(item => <tr key={item.id}><td>{reference(item.id)} · {item.car.name}</td><td>{item.pickup} → {item.dropoff}</td><td>{item.status}</td><td>{item.paymentMethod === 'arrival' ? 'Pay on arrival' : 'Card'}</td><td>{pkr(item.amount)}</td><td>{item.paidAt ? 'Paid' : item.paymentStatus}</td><td>{item.refundStatus ? pkr(item.refundAmount) + ' · ' + item.refundStatus.replaceAll('_',' ') : '—'}</td></tr>)}</tbody>
  </table></div> : <p>No bookings or payments yet.</p>}<PageControls page={page} total={data.total} setPage={setPage}/></section>
}

function Inquiries({ profile }) {
  const [page, setPage] = useState(1)
  const resource = useResource('/vendor/inquiries?page=' + page)
  const action = useChange(() => { resource.refresh(); profile.refresh() })
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const data = resource.data
  return <><Feedback action={action}/><div className="public-grid">{data.items.map(item => <article className="panel admin-card admin-detail" key={item._id}>
    <h2>{item.name}</h2><p><a href={'mailto:' + item.email}>{item.email}</a></p><p>{item.message}</p>
    <form className="admin-form vendor-form" onSubmit={event => { event.preventDefault(); action.run('/vendor/inquiries/' + item._id,'PATCH',{status:new FormData(event.currentTarget).get('status')}) }}>
      <label>Status<select name="status" defaultValue={item.status || 'New'}>{['New','In progress','Resolved'].map(status => <option key={status}>{status}</option>)}</select></label>
      <div className="admin-actions"><button className="button small" disabled={action.busy}>Update Inquiry</button></div>
    </form>
  </article>)}</div>{!data.items.length && <p>No customer inquiries yet.</p>}<PageControls page={page} total={data.total} setPage={setPage}/></>
}

function Profile({ vendor, profile }) {
  const action = useChange(profile.refresh)
  return <section className="panel admin-card"><div className="admin-editor-heading"><h2>{vendor.name} · {vendor.city}</h2><Link to={'/vendors/' + vendor.slug}>View Public Profile</Link></div>
    <Feedback action={action}/>
    <CatalogForm section="vendors" item={vendor} options={[]} busy={action.busy} vendorMode onSave={values => action.run('/vendor/profile','PUT',values)}/>
  </section>
}

function RevenueGraph() {
  const [period, setPeriod] = useState('daily')
  const resource = useResource('/vendor/revenue?period=' + period)
  const rows = resource.data || []
  const max = Math.max(1, ...rows.map(item => Math.abs(item.amount)))
  return <section className="panel admin-card vendor-revenue">
    <div className="admin-editor-heading"><h2>Revenue after refunds</h2><label>Period <select value={period} onChange={event => setPeriod(event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label></div>
    {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : rows.length ? <ol className="vendor-revenue-bars">
      {rows.map(item => <li key={item.label}><span>{item.label}</span><div aria-hidden="true"><i className={item.amount < 0 ? 'negative' : ''} style={{width:(Math.abs(item.amount) / max * 100) + '%'}}/></div><strong>{pkr(item.amount)}</strong></li>)}
    </ol> : <p>No collected payments or refunds in this period.</p>}
  </section>
}

async function uploadVendorFile(path, file) {
  const result = await fetch('/api' + path, { method:'POST', credentials:'same-origin', headers:{
    'Content-Type':'application/octet-stream', 'X-File-Name':encodeURIComponent(file.name),
  }, body:file })
  if (!result.ok) {
    const problem = await result.json().catch(() => null)
    throw new Error(problem?.error || 'Could not upload ' + file.name + '.')
  }
}

function VehicleManagement({ car, refresh }) {
  const path = '/vendor/fleet/' + car._id
  const assets = useResource(path + '/assets')
  const insights = useResource(path + '/insights')
  const [uploading, setUploading] = useState(false), [error, setError] = useState('')
  const action = useChange(() => { assets.refresh(); insights.refresh(); refresh() })
  async function upload(event, type) {
    const files = Array.from(event.currentTarget.files)
    event.currentTarget.value = ''
    if (!files.length) return
    setError('')
    setUploading(true)
    try {
      for (const file of files) {
        if (file.size > 3 * 1024 * 1024) throw new Error(file.name + ' exceeds the 3 MB limit.')
        await uploadVendorFile(path + '/assets/' + type, file)
      }
    } catch (error) { setError(error.message) }
    finally {
      setUploading(false)
      assets.refresh()
      refresh()
    }
  }
  const stats = insights.data
  return <>
    <Feedback action={action}/>
    {error && <p className="page-error" role="alert">{error}</p>}
    <div className="vendor-asset-grid">
      {[['image','Car photos','image/jpeg,image/png,image/webp'],['registration','Private registration documents','image/jpeg,image/png,image/webp,application/pdf']].map(([type,label,accept]) =>
        <section className="panel admin-card" key={type}><h2>{label}</h2>
          <label className="vendor-upload">{uploading ? 'Uploading…' : 'Choose files'}<input type="file" accept={accept} multiple disabled={uploading || action.busy} onChange={event => upload(event,type)}/></label>
          {assets.loading || assets.error ? <ResourceStatus resource={assets}/> : (assets.data || []).filter(item => item.type === type).map(item => <div className="vendor-asset-row" key={item._id}>
            {type === 'image' ? <a href={item.url} target="_blank" rel="noreferrer"><img src={item.url} alt={item.filename} loading="lazy"/></a> : <a href={'/api' + path + '/registration/' + item._id}>{item.filename}</a>}
            <button className="button muted small" disabled={action.busy || uploading} onClick={() => {
              if (window.confirm('Remove this file?')) action.run(path + '/assets/' + item._id,'DELETE')
            }}>Remove</button>
          </div>)}
        </section>,
      )}
    </div>
    <section className="panel admin-card"><h2>Car performance</h2>{insights.loading || insights.error ? <ResourceStatus resource={insights}/> : stats && <p>{stats.bookings} bookings{stats.revenue !== null && ' ? ' + pkr(stats.revenue) + ' net revenue'} · {stats.rating === null ? 'No ratings yet' : stats.rating.toFixed(1) + ' / 5 (' + stats.reviews + ' reviews)'}</p>}</section>
    <section className="panel admin-card"><h2>Maintenance history</h2>
      <form className="admin-form vendor-form" onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const values = Object.fromEntries(new FormData(form))
        action.run(path + '/maintenance','POST',{...values,cost:Number(values.cost)},() => form.reset())
      }}>
        <label>Service date<input type="date" name="date" max={pakistanDate()} defaultValue={pakistanDate()} required/></label>
        <label>Type<select name="kind">{['Service','Repair','Inspection','Other'].map(type => <option key={type}>{type}</option>)}</select></label>
        <label>Cost (PKR)<input type="number" name="cost" min="0" max="10000000" defaultValue="0" required/></label>
        <label>Details<textarea name="notes" maxLength={500} rows={2}/></label>
        <div className="admin-actions"><button className="button" disabled={action.busy}>Add Maintenance Record</button></div>
      </form>
      {stats?.maintenance?.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table"><thead><tr><th>Date</th><th>Type</th><th>Cost</th><th>Details</th><th>Action</th></tr></thead><tbody>{stats.maintenance.map(item => <tr key={item._id}><td>{item.date}</td><td>{item.kind}</td><td>{pkr(item.cost)}</td><td>{item.notes}</td><td><button className="button muted small" disabled={action.busy} onClick={() => {
        if (window.confirm('Remove this maintenance entry?')) action.run(path + '/maintenance/' + item._id,'DELETE')
      }}>Remove</button></td></tr>)}</tbody></table></div> : <p>No maintenance records yet.</p>}
    </section>
  </>
}


function VendorReviews() {
  const [page,setPage] = useState(1)
  const resource = useResource('/vendor/reviews?page=' + page)
  if(resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const {items,total} = resource.data
  return <section className="panel admin-card"><h2>Customer Reviews</h2>
    {items.length ? items.map(item=><article className="vendor-review-entry" key={item._id}>
      <div className="admin-editor-heading"><h3>{item.carName || 'Vehicle review'}</h3><span className="status">{item.hiddenAt?'Hidden from marketplace':'Public'}</span></div>
      <p className="vendor-review-rating"><Star size={16} fill="currentColor"/><strong>{item.rating} / 5</strong><span>{item.author} &middot; {new Date(item.createdAt).toLocaleDateString('en-PK',{timeZone:'Asia/Karachi'})}</span></p>
      <p className="vendor-review-text">{item.text}</p>
      <Link to={'/vendor/bookings?booking='+item.booking}>View booking {reference(item.booking)}</Link>
    </article>) : <p>No customer reviews yet.</p>}
    {total > 0 && <PageControls page={page} total={total} setPage={setPage}/>}
  </section>
}

