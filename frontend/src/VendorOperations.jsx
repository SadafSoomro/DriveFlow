import React, { useEffect, useRef, useState } from 'react'
import { MessageCircle, Send, X } from 'lucide-react'
import { BookingVoiceCall } from './BookingVoiceCall'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, useResource } from './api'
import { ResourceStatus } from './App'
import { money } from '../../shared/data.js'

const pkr = value => 'PKR ' + money(value || 0)
const ref = id => 'DF-' + String(id).slice(-8).toUpperCase()
const date = value => value ? new Date(value).toLocaleString('en-GB',{ timeZone:'Asia/Karachi' }) + ' PKT' : '—'
const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']

function useMutation(refresh) {
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [saved,setSaved] = useState(false)
  async function run(callback) {
    setBusy(true); setError(''); setSaved(false)
    try { await callback(); refresh?.(); setSaved(true) }
    catch(error){ setError(error.message) }
    finally{ setBusy(false) }
  }
  return {busy,error,saved,run}
}
function Notice({ action }) {
  return <>{action.error && <p className="page-error" role="alert">{action.error}</p>}{action.saved && <p className="contact-status" role="status">Changes saved.</p>}</>
}

export function DriverManager() {
  const resource = useResource('/vendor/drivers')
  const [editing,setEditing] = useState(null)
  const action = useMutation(resource.refresh)
  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget), data = Object.fromEntries(form)
    action.run(async()=> {
      await api('/vendor/drivers' + (editing._id ? '/' + editing._id : ''), { method: editing._id ? 'PUT' : 'POST',
        body:{...data,active:form.has('active'),daysOff:form.getAll('daysOff').map(Number)} })
      setEditing(null)
    })
  }
  return <section className="panel admin-card">
    <div className="admin-editor-heading"><h2>Driver profiles</h2><button className="button" onClick={()=>setEditing({})}>Add Driver</button></div>
    <Notice action={action}/>
    {editing && <form key={editing._id || 'new'} className="admin-form" onSubmit={submit}>
      {[['name','Driver name','text'],['phone','Phone','tel'],['licenseNumber','License number','text'],['licenseExpires','License expiry','date'],['shiftStart','Shift starts (PKT)','time'],['shiftEnd','Shift ends (PKT)','time']].map(([name,label,type])=>
        <label key={name}>{label}<input type={type} name={name} required={['name','shiftStart','shiftEnd'].includes(name)} defaultValue={editing[name] || ''}/></label>)}
      <fieldset className="admin-checks"><legend>Days off</legend>{days.map((day,index)=><label className="admin-check" key={day}><input type="checkbox" name="daysOff" value={index} defaultChecked={editing.daysOff?.includes(index)}/>{day}</label>)}</fieldset>
      <label className="admin-check"><input type="checkbox" name="active" defaultChecked={editing.active !== false}/> Active</label>
      <div className="admin-actions"><button className="button" disabled={action.busy}>Save Driver</button><button type="button" className="button muted" onClick={()=>setEditing(null)}>Close</button></div>
    </form>}
    {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="admin-table"><thead><tr><th>Name</th><th>Shift (PKT)</th><th>Days off</th><th>License expiry</th><th>Status</th><th>Action</th></tr></thead><tbody>
      {(resource.data || []).map(driver=><tr key={driver._id}><td>{driver.name}</td><td>{driver.shiftStart} – {driver.shiftEnd}</td><td>{driver.daysOff.map(i=>days[i]).join(', ') || '—'}</td><td>{driver.licenseExpires || '—'}</td><td>{driver.active ? 'Active' : 'Inactive'}</td><td><button className="button muted small" onClick={()=>setEditing(driver)}>Edit Driver</button></td></tr>)}
    </tbody></table></div>}
  </section>
}

export function VendorTeam() {
  const resource = useResource('/vendor/team')
  const action = useMutation(resource.refresh)
  return <section className="panel admin-card"><h2>Team access</h2><p>Use the team member’s sign-in email. Access starts after they verify it and sign in.</p>
    <form className="admin-form" onSubmit={event=>{
      event.preventDefault(); const form=event.currentTarget
      const body=Object.fromEntries(new FormData(form))
      action.run(async()=>{await api('/vendor/team',{method:'POST',body});form.reset()})
    }}><label>Email<input type="email" name="email" required/></label><label>Role<select name="role"><option value="dispatcher">Dispatcher</option><option value="fleet">Fleet manager</option></select></label>
      <div className="admin-actions"><button className="button" disabled={action.busy}>Save Team Access</button></div></form>
    <Notice action={action}/>
    {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : (resource.data || []).map(member=>
      <div className="line-item" key={member._id}><span>{member.email} · {member.role === 'fleet' ? 'Fleet manager' : 'Dispatcher'}</span>
        <button className="button muted small" disabled={action.busy} onClick={()=>{if(window.confirm('Remove this member’s vendor access?')) action.run(()=>api('/vendor/team/'+member._id,{method:'DELETE'}))}}>Remove</button></div>)}
  </section>
}

export function VendorAlerts() {
  const resource = useResource('/vendor/alerts')
  useEffect(()=>{const timer=setInterval(resource.refresh,20000);return ()=>clearInterval(timer)},[resource.refresh])
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  return <section className="panel admin-card"><div className="admin-editor-heading"><h2>Vendor notifications</h2><button className="button muted small" onClick={resource.refresh}>Refresh</button></div>
    {resource.data?.length ? resource.data.map(item=><div className="line-item" key={item.id+item.label}><span><strong>{item.label}</strong><br/>{item.car} · {date(item.date)}</span><Link to={'/vendor/bookings?booking='+item.id}>{ref(item.id)}</Link></div>) : <p>No vendor notifications yet.</p>}
  </section>
}

export function VendorPayouts() {
  const resource = useResource('/vendor/payouts')
  const action = useMutation(resource.refresh)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const {summary,items}=resource.data
  return <><section className="panel admin-card"><h2>Payout balance</h2>
    {[['Eligible card revenue',summary.collected],['Platform service fees',summary.platformFees],['Requested',summary.requested],['Paid',summary.paid],['Available to request',summary.available]].map(([label,value])=>
      <div className="line-item" key={label}><span>{label}</span><strong>{pkr(value)}</strong></div>)}
    <p>Settled card rides fund this balance. Pay-on-arrival collections are already received by the vendor. DriveFlow records transfers after they are made.</p>
    <form className="admin-form" onSubmit={event=>{
      event.preventDefault();const form=event.currentTarget
      const amount=Number(new FormData(form).get('amount'))
      action.run(async()=>{await api('/vendor/payouts',{method:'POST',body:{amount}});form.reset()})
    }}><label>Amount (PKR)<input name="amount" type="number" min="1" max={summary.available || 1} required/></label>
      <div className="admin-actions"><button className="button" disabled={action.busy || !summary.available}>Request Payout</button></div></form>
    <Notice action={action}/>
  </section><section className="panel admin-card"><div className="admin-editor-heading"><h2>Statements</h2><div className="admin-actions"><a href="/api/vendor/exports/payouts">Download payout CSV</a><a href="/api/vendor/exports/earnings">Download earnings CSV</a></div></div>
    {items.length ? items.map(item=><div className="line-item" key={item._id}><span>{date(item.createdAt)} · {item.status}{item.reference && ' · '+item.reference}</span><strong>{pkr(item.amount)}</strong></div>) : <p>No payouts yet.</p>}
  </section></>
}

export function canUseRideChat(booking) {
  return booking.bookingStatus === 'Confirmed' && !['completed','settled'].includes(booking.rideStage)
}

export function BookingConversation({ id, vendor = false, enabled }) {
  const path = (vendor ? '/vendor/bookings/' : '/bookings/') + id
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const open = enabled && hash === '#ride-chat'
  const resource = useResource(open || !enabled ? path + '/messages' : null)
  const action = useMutation(resource.refresh)
  const thread = useRef(null)
  const dialog = useRef(null)
  const trigger = useRef(null)
  const messages = resource.data || []
  const newest = messages.at(-1)?._id
  const self = vendor ? 'vendor' : 'customer'
  const other = vendor ? 'Customer' : 'Vendor'

  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') resource.refresh()
    }, 2500)
    return () => clearInterval(timer)
  }, [open, resource.refresh])
  useEffect(() => {
    const log = thread.current
    if (log) log.scrollTop = log.scrollHeight
  }, [newest, open])

  useEffect(() => {
    const panel = dialog.current
    if (!panel) return
    if (open && !panel.open) panel.showModal()
    if (!open && panel.open) {
      panel.close()
      trigger.current?.focus({ preventScroll: true })
    }
  }, [open])

  function closeChat() {
    navigate({ pathname, search }, { replace: true, preventScrollReset: true })
  }

  if (!enabled && !messages.length) return null
  const content = <section className="booking-chat" aria-label={enabled ? undefined : 'Booking message history'}>
    <header className="booking-chat-heading">
      <h3><MessageCircle size={20}/> {enabled ? 'Chat with ' + other : 'Booking Message History'}</h3>
      {open && <div className="booking-chat-header-actions">
        <BookingVoiceCall path={path + '/call'} vendor={vendor}/>
        <button type="button" className="booking-chat-close" aria-label="Close chat" onClick={closeChat}><X size={23}/></button>
      </div>}
    </header>
    {resource.loading || resource.error ? <ResourceStatus resource={resource}/> : <div className="booking-chat-thread" ref={thread} role="log" aria-label="Booking messages">
      {messages.length ? messages.map(message => <article key={message._id} data-sender={message.sender === self ? 'self' : message.sender}>
        <strong>{message.sender === 'system' ? 'DriveFlow' : message.sender === self ? 'You' : other}</strong>
        <p>{message.text}</p><time dateTime={message.at}>{new Date(message.at).toLocaleTimeString('en-PK',{ hour:'numeric', minute:'2-digit', timeZone:'Asia/Karachi' })} PKT</time>
      </article>) : <p className="booking-chat-empty">No messages yet.</p>}
    </div>}
    {enabled && <form className="booking-chat-compose" onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const text = new FormData(form).get('text').trim()
      if (text) action.run(async () => { await api(path + '/messages', { method:'POST', body:{text} }); form.reset() })
    }}>
      <textarea name="text" rows={1} maxLength={1000} aria-label="Message" placeholder="Type a message" required disabled={action.busy}/>
      <button type="submit" aria-label="Send message" disabled={action.busy}><Send size={19}/></button>
    </form>}
    {action.error && <p className="page-error" role="alert">{action.error}</p>}
  </section>
  if (!enabled) return content
  return <>
    <Link ref={trigger} className="button muted ride-chat-link" to={{ pathname, search, hash: 'ride-chat' }} preventScrollReset><MessageCircle size={16}/> Chat with {other}</Link>
    <dialog id="ride-chat" ref={dialog} className="booking-chat-dialog" aria-label={'Chat with ' + other} onCancel={event => { event.preventDefault(); closeChat() }}>
      {open && content}
    </dialog>
  </>
}

export function VendorBookingTools({ booking, refresh, showChat }) {
  const [tab,setTab]=useState('')
  const action=useMutation(refresh)
  const path='/vendor/bookings/'+booking.id
  const awaiting=booking.bookingStatus==='Awaiting vendor'
  const chatEnabled = canUseRideChat(booking)
  const canReplace=(awaiting || (booking.bookingStatus==='Confirmed' && (!booking.rideStage || booking.rideStage==='confirmed'))) && booking.reschedule?.status!=='requested' && booking.replacement?.status!=='pending'
  const controls=[...(awaiting?[['decline','Decline Booking']]:[]),...(canReplace?[['replace','Propose Car or Driver Change']]:[]),...(booking.bookingStatus==='Confirmed'?[['inspection','Inspections']]:[])]
  return <div className="vendor-booking-tools"><div className="admin-actions">{controls.map(([key,label])=><button type="button" className={'button small ' + (tab===key?'':'muted')} key={key} aria-expanded={tab===key} onClick={()=>setTab(tab===key?'':key)}>{label}</button>)}</div>
    <Notice action={action}/>
    {showChat ? <BookingConversation key={booking.id} id={booking.id} vendor enabled={chatEnabled}/> : chatEnabled && <Link className="button muted small" to={'/vendor/bookings?booking=' + booking.id + '#ride-chat'}><MessageCircle size={16}/> Chat with Customer</Link>}
    {tab==='decline' && <form className="admin-form vendor-form" onSubmit={event=>{
      event.preventDefault(); const reason=new FormData(event.currentTarget).get('reason')
      if(window.confirm('Decline this booking and request a refund if a card payment was collected?')) action.run(()=>api(path+'/decline',{method:'POST',body:{reason}}))
    }}><label>Reason shown to customer<textarea name="reason" rows={2} required maxLength={300}/></label><div className="admin-actions"><button className="button" disabled={action.busy}>Confirm Decline</button></div></form>}
    {tab==='replace' && <Replacement path={path} onSave={()=>{refresh();setTab('')}}/>}
    {tab==='inspection' && <Inspections path={path} booking={booking}/>}
  </div>
}

function Replacement({ path, onSave }) {
  const resource=useResource(path+'/replacement')
  const action=useMutation(onSave)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  const {cars,drivers}=resource.data
  return <form className="admin-form vendor-form" onSubmit={event=>{
    event.preventDefault(); const body=Object.fromEntries(new FormData(event.currentTarget))
    action.run(()=>api(path+'/replacement',{method:'PUT',body:{...body,amount:Number(body.amount || 0)}}))
  }}>
    <label>Replacement car<select name="carId"><option value="">Keep current car</option>{cars.map(car=><option key={car.id} value={car.id}>{car.name}</option>)}</select></label>
    <label>Replacement driver<select name="driverId"><option value="">Use the selected car’s driver</option>{drivers.map(driver=><option key={driver._id} value={driver._id}>{driver.name}</option>)}</select></label>
    <label>Surcharge (PKR)<input name="amount" type="number" min={0} max={1000000} defaultValue={0}/></label>
    <label>Note to customer<input name="note" maxLength={300}/></label>
    <div className="admin-actions"><button className="button" disabled={action.busy}>Send Proposal</button></div><Notice action={action}/>
  </form>
}

function Inspections({ path, booking }) {
  const resource=useResource(path+'/inspections')
  if(resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  return <div className="vendor-form">{['pickup','return'].map(phase=>
    <InspectionForm key={phase} phase={phase} path={path} item={resource.data?.find(item=>item.phase===phase)} refresh={resource.refresh}
      disabled={phase==='return' && !['in_progress','completed','settled'].includes(booking.rideStage)}/>)}</div>
}

function InspectionForm({ phase,path,item,refresh,disabled }) {
  const action=useMutation(refresh)
  return <section className="panel admin-card">
    <h3>{phase==='pickup'?'Pickup inspection':'Return inspection'}</h3>
    {disabled ? <p>Available after the ride starts.</p> : <form className="admin-form vendor-form" onSubmit={event=>{
      event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget))
      action.run(()=>api(path+'/inspections/'+phase,{method:'PUT',body:{...values,mileage:Number(values.mileage),fuel:Number(values.fuel)}}))
    }}><label>Odometer (km)<input type="number" name="mileage" min={0} max={9999999} defaultValue={item?.mileage} required/></label>
      <label>Fuel (%)<input type="number" name="fuel" min={0} max={100} defaultValue={item?.fuel} required/></label>
      <label>Damage notes<textarea name="damage" maxLength={1000} defaultValue={item?.damage}/></label>
      <div className="admin-actions"><button className="button" disabled={action.busy}>Save Inspection</button></div>
    </form>}
    {item && <><label className="vendor-upload">Inspection photos
      <input type="file" accept="image/jpeg,image/png" multiple disabled={action.busy} onChange={event=>{
        const files=Array.from(event.currentTarget.files);event.currentTarget.value=''
        action.run(async()=>{for (const file of files) {
          if (file.size>3*1024*1024) throw new Error('Choose photos up to 3 MB.')
          const response=await fetch('/api/vendor/inspection-photos/'+item._id,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file})
          if (!response.ok) throw new Error((await response.json().catch(()=>null))?.error || 'Photo upload failed.')
        }})
      }}/></label><div className="car-gallery">{item.photos.map((photo,index)=><a key={photo} href={'/api/vendor/inspection-photos/'+item._id+'/'+photo}><img src={'/api/vendor/inspection-photos/'+item._id+'/'+photo} alt={'Inspection photo '+(index+1)} loading="lazy"/></a>)}</div></>}
    <Notice action={action}/>
  </section>
}

