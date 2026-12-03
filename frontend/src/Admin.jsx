import { DashboardNavigation } from './DashboardNavigation'
import React, { useContext, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Activity, CarFront, ClipboardList, CreditCard, Gauge, Headset, Plus, Search, Star, Store, Users } from 'lucide-react'
import { ResourceStatus, SiteContext } from './App'
import { api, useResource } from './api'
import { cities, money } from '../../shared/data.js'

export const adminSections = [
  ['overview','Overview',Gauge], ['bookings','Bookings',ClipboardList], ['fleet','Fleet & Drivers',CarFront],
  ['vendors','Vendors',Store], ['customers','Customers & Access',Users], ['payments','Payments & Refunds',CreditCard],
  ['payouts','Vendor Payouts',CreditCard], ['support','Support Tickets',Headset], ['reviews','Reviews',Star], ['audit','Audit Log',Activity],
]
const filters = { bookings: ['Payment pending','Awaiting vendor','Confirmed','Canceled'], fleet: ['Active','Archived'], vendors: ['Active','Archived'],
  payouts: ['Requested','Paid','Rejected'], customers: ['Suspended','Vendors'], payments: ['Paid','Pending','Refunds'], support: ['New','In progress','Resolved'], reviews: ['Visible','Hidden'] }
const dateLabel = date => date ? new Intl.DateTimeFormat('en-PK', { dateStyle:'medium', timeZone:'Asia/Karachi' }).format(new Date(date)) : '—'
const reference = id => 'DF-' + String(id).slice(-8).toUpperCase()
const pkr = amount => 'PKR ' + money(amount || 0)

export function Admin() {
  const { section = 'overview' } = useParams()
  const { user } = useContext(SiteContext)
  const tab = adminSections.find(([key]) => key === section)
  if (!user?.isAdmin) return <main className="wrap page"><h1>Administrator access required</h1><Link to="/">Return to DriveFlow</Link></main>
  if (!tab) return <Navigate to="/admin" replace/>
  return <main className="admin-layout">
    <DashboardNavigation basePath="/admin" title="Admin" sections={adminSections}/>
    <div className="admin-main">
      <div className="admin-heading"><h1>{tab[1]}</h1><span>{user.name}</span></div>
      {section === 'overview' ? <Overview/> : <Records key={section} section={section}/>}
    </div>
  </main>
}

function Overview() {
  const resource = useResource('/admin/overview')
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  if (!resource.data) return null
  const d = resource.data
  const cards = [
    ['Fleet',d.cars,'fleet',CarFront], ['Vendors',d.vendors,'vendors',Store], ['Verified customers',d.customers,'customers',Users],
    ['Awaiting confirmation',d.awaiting,'bookings',ClipboardList], ['Active rides',d.active,'bookings',Activity], ['Open support tickets',d.support,'support',Headset],
    ['Payments collected',pkr(d.paid),'payments',CreditCard], ['Refunds sent',pkr(d.refunded),'payments',CreditCard], ['Pending refunds',d.pendingRefunds,'payments',CreditCard], ['Customer reviews',d.reviews,'reviews',Star],
  ]
  const max = Math.max(1, ...d.daily.map(day => day.count))
  return <><div className="admin-metrics">{cards.map(([label,value,link,Icon]) => <Link key={label} className="panel admin-metric" to={'/admin/' + link}><Icon size={20}/><strong>{value}</strong><span>{label}</span></Link>)}</div>
    <div className="admin-overview-grid">
      <section className="panel admin-card"><h2>Bookings over the last 14 days</h2>{d.daily.length ? <div className="admin-chart">{d.daily.map(day => <div key={day._id} className="admin-chart-day"><span>{day.count}</span><i style={{ height: (day.count / max * 100) + '%' }}/><time dateTime={day._id}>{day._id.slice(5)}</time></div>)}</div> : <p>No bookings in this period.</p>}</section>
      <section className="panel admin-card"><h2>Bookings by status</h2>{d.statuses.length ? d.statuses.map(item => <div className="line-item" key={item._id}><span>{item._id}</span><strong>{item.count}</strong></div>) : <p>No bookings yet.</p>}</section>
    </div></>
}

function Records({ section }) {
  const [page, setPage] = useState(1)
  const [q, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [pickupDate, setPickupDate] = useState('')
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const resource = useResource('/admin/records/' + section + '?' + new URLSearchParams({ page, q, status, ...(section === 'bookings' ? { pickupDate } : {}) }))
  const options = useResource(['fleet','customers'].includes(section) ? '/admin/options' : null)
  const editable = ['fleet','vendors'].includes(section)
  async function run(callback, close = true) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await callback()
      setMessage('Changes saved.')
      if (close) setEditor(null)
      resource.refresh()
      options.refresh()
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  const rows = resource.data?.items || []
  const columns = {
    fleet: ['Car','Vendor / City','Daily rate','Driver','Status'],
    vendors: ['Vendor','City','Trip types','Contact','Status'],
    bookings: ['Booking','Customer','Trip','Amount','Status'],
    customers: ['Name','Email','Access','Created','Status'],
    payments: ['Booking','Customer','Amount','Payment','Refund'],
    support: ['Ticket','Customer','Category','Received','Status'],
    reviews: ['Car','Vendor','Author','Rating','Date','Status'],
    payouts: ['Vendor','Amount','Status','Reference','Requested'],
    audit: ['Action','Target','Administrator','Date'],
  }[section]
  return <>
    <div className="admin-toolbar">
      <label className="admin-search"><Search size={17}/><input type="search" value={q} placeholder="Search records" aria-label="Search records" onChange={event => { setQuery(event.target.value); setPage(1) }}/></label>
      {filters[section] && <select value={status} aria-label="Filter by status" onChange={event => { setStatus(event.target.value); setPage(1) }}><option value="">All statuses</option>{filters[section].map(label => <option key={label}>{label}</option>)}</select>}
      {section === 'bookings' && <label className="admin-date">Pickup date<input type="date" value={pickupDate} onChange={event => { setPickupDate(event.target.value); setPage(1) }}/></label>}
      {['fleet','vendors','bookings','payments'].includes(section) && <a className="button muted small" href={'/api/admin/exports/'+section}>Download CSV</a>}
      {editable && <button className="button" onClick={() => { setEditor({}); setError(''); setMessage('') }}><Plus size={17}/>{section === 'fleet' ? 'Add Car' : 'Add Vendor'}</button>}
    </div>
    {message && <p className="contact-status" role="status">{message}</p>}
    {error && <p className="page-error" role="alert">{error}</p>}
    {editor && <section className="panel admin-card admin-editor"><div className="admin-editor-heading"><h2>{editable ? (editor._id ? 'Edit' : 'Add') + (section === 'fleet' ? ' car' : ' vendor') : 'Manage record'}</h2><button className="button muted small" onClick={() => { setEditor(null); setError('') }}>Close</button></div>
      {editable && editor._id && <div className="admin-actions admin-record-controls">
        <button className="button muted small" disabled={busy} onClick={() => {
          if (editor.archivedAt || window.confirm('Archive this listing from public search?')) run(() => api('/admin/records/' + section + '/' + editor._id, { method:'PATCH', body:{action:editor.archivedAt ? 'restore' : 'archive'} }))
        }}>{editor.archivedAt ? 'Restore Listing' : section === 'fleet' ? 'Remove Car' : 'Remove Vendor'}</button>
        {editor.archivedAt && <button className="button muted small" disabled={busy} onClick={()=>{
          if(window.confirm('Permanently delete this archived listing?'))run(()=>api('/admin/'+section+'/'+editor._id,{method:'DELETE'}))
        }}>Delete Permanently</button>}
        {section === 'vendors' && <button className="button muted small" disabled={busy} onClick={() => run(() => api('/admin/records/vendors/' + editor._id, { method:'PATCH', body:{action:editor.verifiedAt ? 'unverify' : 'verify'} }))}>{editor.verifiedAt ? 'Remove Verification' : 'Verify Vendor'}</button>}
      </div>}
      {editable ? <CatalogForm key={editor._id || 'new'} section={section} item={editor} options={options.data?.vendors || []} busy={busy || options.loading} onSave={values => run(() => api('/admin/' + section + (editor._id ? '/' + editor._id : ''), { method: editor._id ? 'PUT' : 'POST', body: values }))}/>
        : <RecordActions key={editor.id || editor._id} section={section} item={editor} options={options.data?.vendors || []} busy={busy} run={run}/>}
      {section === 'fleet' && editor._id && <AdminCarPhotos key={editor._id} car={editor}/>}
    </section>}
    <section className="panel admin-card">
      {(resource.loading || resource.error) && <ResourceStatus resource={resource}/>}
      {!resource.loading && !resource.error && (rows.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table"><thead><tr>{columns.map(column => <th key={column}>{column}</th>)}{section !== 'audit' && <th>Action</th>}</tr></thead><tbody>{rows.map(item => <tr key={item.id || item._id}>{cells(section,item).map((cell,index) => <td key={index}>{cell}</td>)}{section !== 'audit' && <td><button className="button muted small" onClick={() => { setEditor(item); setError(''); setMessage(''); window.scrollTo(0, 0) }}>{editable ? 'Edit' : 'View'}</button></td>}</tr>)}</tbody></table></div> : <p>No matching records.</p>)}
      {resource.data && <div className="admin-pagination"><span>{resource.data.total} records · Page {page} of {Math.max(1, Math.ceil(resource.data.total / 25))}</span><button className="button muted small" type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className="button muted small" type="button" disabled={page * 25 >= resource.data.total} onClick={() => setPage(value => value + 1)}>Next</button></div>}
    </section>
  </>
}

function cells(section, item) {
  const status = label => <span className="status">{label}</span>
  switch (section) {
    case 'fleet': return [item.name, [item.vendor,item.location].filter(Boolean).join(' · '), pkr(item.price), item.driver?.name || 'Unassigned', status(item.archivedAt ? 'Archived' : 'Active')]
    case 'vendors': return [item.name,item.city,(item.tripTypes || []).map(value => value === 'within' ? 'Within city' : 'City to city').join(' · '),item.phone || item.contactEmail || '—',status(item.archivedAt ? 'Archived' : item.verifiedAt ? 'Verified' : 'Active')]
    case 'customers': return [item.name,item.email,item.isAdmin ? 'Administrator' : item.vendorSlug || 'Customer',dateLabel(item.createdAt),status(item.suspendedAt ? 'Suspended' : item.emailVerifiedAt ? 'Verified' : 'Unverified')]
    case 'bookings': return [reference(item.id) + ' · ' + item.car?.name,item.customer?.name || 'Deleted account',[item.pickup,item.dropoff].filter(Boolean).join(' → '),pkr(item.amount),status(item.status)]
    case 'payments': return [reference(item.id),item.customer?.name || 'Deleted account',pkr(item.amount),item.paidAt ? 'Paid' : item.paymentStatus,item.refundStatus ? item.refundStatus.replaceAll('_',' ') + ' · ' + pkr(item.refundAmount) : '—']
    case 'payouts': return [item.vendor,pkr(item.amount),status(item.status),item.reference || '?',dateLabel(item.createdAt)]
    case 'support': return ['DF-ISS-' + String(item._id).slice(-8).toUpperCase(),item.name || item.email,item.category || 'General',dateLabel(item.createdAt),status(item.status || 'New')]
    case 'reviews': return [item.carName,item.vendor || '?',item.author,item.rating + ' / 5',dateLabel(item.createdAt),status(item.hiddenAt ? 'Hidden' : 'Visible')]
    default: return [item.action,item.target,String(item.actor),dateLabel(item.createdAt)]
  }
}

const catalogFields = {
  fleet: [
    ['id','Car ID'],['name','Car name'],['vendor','Vendor','vendor'],['year','Model year','number'],
    ['category','Category',['Economy','Sedan','SUV','Luxury','Hatchback','Hybrid / Electric','Van / MPV']],
    ['price','Daily rate (PKR)','number'],['driverDailyRate','Driver rate (PKR)','number'],
    ['seats','Seats including driver','number'],['luggageCapacity','Luggage capacity','number'],
    ['transmission','Transmission',['Automatic','Manual']],['fuel','Fuel',['Petrol','Diesel','Hybrid','Electric','Plug-in Hybrid']],
    ['photo','Image filename without .jpg'],['photoUrl','Hosted image URL','url'],['badge','Listing badge'],
    ['driverId','Driver ID'],['driverName','Driver name'],['vehicleReference','Vehicle reference'],
  ],
  vendors: [
    ['slug','Vendor ID'],['name','Vendor name'],['city','City',cities],['area','Area'],['phone','Telephone','tel'],
    ['contactEmail','Public contact email','email'],['accountEmail','Vendor sign-in email','email'],['officeHours','Office hours'],['serviceAreas','Service areas (comma separated)'],
    ['rentalOptions','Rental options (comma separated)'],['pickupDetails','Pickup details'],['description','Description','textarea'],
  ],
}
const optionalFields = ['area','officeHours','phone','contactEmail','accountEmail','serviceAreas','rentalOptions','pickupDetails','description','photo','photoUrl','badge','vehicleReference']
export function CatalogForm({ section, item, options, busy, onSave, vendorMode = false, children }) {
  const fleet = section === 'fleet'
  const fields = vendorMode ? catalogFields[section].filter(([name]) => !['vendor','slug','city','accountEmail'].includes(name)) : catalogFields[section]
  const valueOf = name => {
    const driver = { driverId:item.driver?.id, driverName:item.driver?.name, vehicleReference:item.driver?.vehicleReference }
    const value = driver[name] ?? item[name]
    return Array.isArray(value) ? value.join(', ') : value ?? (name === 'luggageCapacity' ? 0 : '')
  }
  function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    for (const [name,,type] of fields) if (type === 'number') values[name] = Number(values[name])
    if (fleet) values.airConditioning = values.airConditioning === 'on'
    else {
      values.tripTypes = ['within','between'].filter(type => values[type])
      for (const field of ['rentalOptions','serviceAreas']) values[field] = values[field].split(',').map(value => value.trim()).filter(Boolean)
    }
    onSave(values)
  }
  return <form className="admin-form" onSubmit={submit}>
    {fields.map(([name,label,type]) => <label key={name}>{label}
      {type === 'vendor' ? <select name={name} defaultValue={valueOf(name)} required><option value="">Select a vendor</option>{item.vendor && !options.some(vendor => vendor.slug === item.vendor) && <option value={item.vendor}>{item.vendor}</option>}{options.map(vendor => <option key={vendor.slug} value={vendor.slug}>{vendor.name} · {vendor.city}</option>)}</select>
        : Array.isArray(type) ? <select name={name} defaultValue={valueOf(name)} required><option value="">Select {label.toLowerCase()}</option>{type.map(value => <option key={value}>{value}</option>)}</select>
        : type === 'textarea' ? <textarea name={name} rows={3} defaultValue={valueOf(name)}/>
        : <input name={name} type={type || 'text'} defaultValue={valueOf(name)} readOnly={Boolean(item._id && ['id','slug'].includes(name))} required={!optionalFields.includes(name)}/>}
    </label>)}
    {!fleet && !vendorMode && <p className="admin-actions">The verified account with this sign-in email gets access to this vendor?s bookings. Leave blank to remove the email assignment.</p>}
    {fleet ? <label className="admin-check"><input type="checkbox" name="airConditioning" defaultChecked={item.airConditioning}/> Air conditioning</label>
      : <fieldset className="admin-checks"><legend>Supported trips</legend><label className="admin-check"><input type="checkbox" name="within" defaultChecked={item.tripTypes?.includes('within')}/> Within city</label><label className="admin-check"><input type="checkbox" name="between" defaultChecked={item.tripTypes?.includes('between')}/> City to city</label></fieldset>}
    {children}
    <div className="admin-actions"><button className="button" disabled={busy}>Save Changes</button></div>
  </form>
}

const nextStage = {
  confirmed: ['en_route','Dispatch Driver'], en_route: ['arrived','Mark Driver Arrived'],
  arrived: ['otp_verified','Verify Ride OTP'], otp_verified: ['in_progress','Start Ride'],
  in_progress: ['completed','Complete Ride'], completed: ['settled','Settle Payment'],
}
function RecordActions({ section, item, options, busy, run }) {
  const booking = ['bookings','payments'].includes(section)
  const update = (action, value, note) => run(() => api('/admin/records/' + section + '/' + item._id, { method:'PATCH', body:{action,value,note} }))
  const bookingUpdate = (action, body) => run(() => api('/admin/bookings/' + item.id + '/' + action, { method:'POST', body:body || {} }))
  const confirmed = (prompt, callback) => { if (window.confirm(prompt)) callback() }
  const [stage, label] = nextStage[item.rideStage || (item.status === 'Confirmed' ? 'confirmed' : '')] || []
  if (booking) return <div className="admin-detail">
    <h3>{reference(item.id)} · {item.car?.name}</h3>
    <p>{item.customer ? item.customer.name + ' · ' + item.customer.email : 'Customer account removed'} · {pkr(item.amount)}</p>
    <p>{item.status} · {item.paidAt ? 'Paid' : item.paymentStatus} · {item.paymentMethod === 'arrival' ? 'Pay on arrival' : 'Card'}</p>
    {section === 'bookings' && <>
      <p>{item.pickupArea || item.pickup} → {item.dropoffArea || item.dropoff} · {item.start} {item.startTime}</p>
      {item.driver?.name && <p>Driver · {item.driver.name}</p>}{item.specialRequests && <p>Special requests · {item.specialRequests}</p>}
      {item.rideStage && <p>Ride stage · {item.rideStage.replaceAll('_',' ')}</p>}
      {item.reschedule?.status === 'requested' && <div className="callout"><p>Requested pickup · {item.reschedule.start} {item.reschedule.startTime}</p><div className="admin-actions"><button className="button" disabled={busy} onClick={() => bookingUpdate('reschedule',{decision:'approve'})}>Approve Reschedule</button><button className="button muted" disabled={busy} onClick={() => bookingUpdate('reschedule',{decision:'decline'})}>Decline</button></div></div>}
    </>}
    {item.refundStatus && <p>Refund · {item.refundStatus.replaceAll('_',' ')} · {pkr(item.refundAmount)}</p>}
    <div className="admin-actions">
      {section === 'bookings' && item.bookingStatus === 'Awaiting vendor' && <p>Waiting for the vendor to confirm this booking.</p>}
      {section === 'bookings' && item.reschedule?.status !== 'requested' && item.bookingStatus === 'Confirmed' && item.status !== 'Completed' && stage && stage !== 'otp_verified' && <button className="button" disabled={busy} onClick={() => bookingUpdate('stage',{stage})}>{label}</button>}
      {section === 'bookings' && item.bookingStatus === 'Confirmed' && item.rideStage === 'completed' && <button className="button" disabled={busy} onClick={() => confirmed('Confirm the payment was collected?',() => bookingUpdate('stage',{stage:'settled'}))}>Settle Payment</button>}
      {section === 'bookings' && item.bookingStatus === 'Confirmed' && stage === 'otp_verified' && <form className="admin-actions" onSubmit={event => {event.preventDefault();bookingUpdate('stage',{stage,code:new FormData(event.currentTarget).get('code')})}}><label>Customer ride OTP<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/></label><button className="button" disabled={busy}>{label}</button></form>}
      {section === 'bookings' && item.canCancel && <button className="button muted" disabled={busy} onClick={() => confirmed('Cancel this booking and request an eligible refund?',() => bookingUpdate('cancel'))}>Cancel Booking</button>}
      {item.canRetryRefund && <button className="button muted" disabled={busy} onClick={() => bookingUpdate('cancel')}>Retry Refund</button>}
    </div>
  </div>
  if (section === 'payouts') return <div className="admin-detail"><h3>{item.vendor} ? {pkr(item.amount)}</h3><p>{item.status}{item.reference && ' ? ' + item.reference}</p>{item.status === 'Requested' && <form className="admin-form" onSubmit={event => {
    event.preventDefault(); const values = new FormData(event.currentTarget)
    confirmed('Save this payout decision?',() => update(values.get('decision'),values.get('reference')))
  }}><label>Decision<select name="decision"><option value="pay">Record completed transfer</option><option value="reject">Reject request</option></select></label><label>Transfer reference or reason<input name="reference" required maxLength={120}/></label><div className="admin-actions"><button className="button" disabled={busy}>Save Decision</button></div></form>}</div>
  if (section === 'support') return <form className="admin-form" onSubmit={event => {
    event.preventDefault(); const values = new FormData(event.currentTarget); run(() => api('/admin/records/support/' + item._id, { method:'PATCH', body:{ action:'update-status',value:values.get('status'),note:values.get('note'),publicResolution:values.get('publicResolution') } }))
  }}>
    <div className="admin-detail"><h3>{item.name || item.email || 'Support request'}</h3><p>{item.email}</p><p>{item.message}</p>{item.booking && <p>Booking {reference(item.booking)}</p>}</div>
    <label>Ticket status<select name="status" defaultValue={item.status || 'New'}>{filters.support.map(status => <option key={status}>{status}</option>)}</select></label>
    {item.vendorReply && <div className="callout"><strong>Vendor response</strong><p>{item.vendorReply}</p></div>}
    <label>Resolution visible to customer<textarea name="publicResolution" rows={3} defaultValue={item.publicResolution} maxLength={2000}/></label>
    <label>Internal note<textarea name="note" rows={3} defaultValue={item.internalNote} maxLength={2000}/></label>
    <div className="admin-actions"><button className="button" disabled={busy}>Save Ticket</button></div>
  </form>
  if (section === 'reviews') return <div className="admin-detail"><h3>{item.carName}</h3><p>{item.author} · {item.rating} / 5</p><p>{item.text}</p><button className="button muted" disabled={busy} onClick={() => update(item.hiddenAt ? 'restore' : 'hide')}>{item.hiddenAt ? 'Restore Review' : 'Hide Review'}</button></div>
  if (item.isAdmin) return <p>Administrator access is managed through the server command.</p>
  return <div className="admin-detail"><h3>{item.name}</h3><p>{item.email}</p><div className="admin-actions">
    <button className="button muted" disabled={busy} onClick={() => confirmed(item.suspendedAt ? 'Restore this account?' : 'Suspend this account and sign it out?',() => update(item.suspendedAt ? 'restore' : 'suspend'))}>{item.suspendedAt ? 'Restore Account' : 'Suspend Account'}</button>
    <form className="admin-actions" onSubmit={event => {event.preventDefault();update('assign-vendor',new FormData(event.currentTarget).get('vendor'))}}>
      <label>Vendor access<select name="vendor" defaultValue={item.vendorSlug || ''}><option value="">Customer only</option>{options.map(option => <option key={option.slug} value={option.slug}>{option.name}</option>)}</select></label>
      <button className="button muted" disabled={busy}>Save Access</button>
    </form>
  </div></div>
}


function AdminCarPhotos({ car }) {
  const path='/admin/fleet/'+car._id+'/assets'
  const photos=useResource(path)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function change(operation) {
    setBusy(true);setError('')
    try { await operation() } catch(error){setError(error.message)}
    finally{setBusy(false);photos.refresh()}
  }
  function upload(event) {
    const files=Array.from(event.currentTarget.files)
    event.currentTarget.value=''
    if(!files.length)return
    change(async()=>{
      for(const file of files){
        if(file.size>3*1024*1024)throw new Error('Choose images up to 3 MB.')
        const response=await fetch('/api'+path+'/image',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file})
        if(!response.ok)throw new Error((await response.json().catch(()=>null))?.error || 'Could not upload photo.')
      }
    })
  }
  return <section className="admin-photo-controls">
    <h3>Public car photos</h3>
    <label className="vendor-upload">{busy?'Working...':'Upload photos'}<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={upload}/></label>
    {error&&<p className="page-error" role="alert">{error}</p>}
    {photos.loading||photos.error?<ResourceStatus resource={photos}/>:<div className="admin-photo-grid">
      {(photos.data||[]).map(item=><div key={item._id}><img src={item.url} alt={item.filename} loading="lazy"/><button type="button" className="button muted small" disabled={busy} onClick={()=>{
        if(window.confirm('Remove this photo from the public listing?'))change(()=>api(path+'/'+item._id,{method:'DELETE'}))
      }}>Remove Photo</button></div>)}
    </div>}
  </section>
}

