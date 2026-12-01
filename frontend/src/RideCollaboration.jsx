import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { CarPhoto, ResourceStatus } from './App'
import { api, useResource } from './api'
import { money } from '../../shared/data.js'
import { rentalAreas } from '../../shared/rental.js'

const pkr = amount => 'PKR ' + money(amount || 0)
const early = b => ['Confirmed','Awaiting vendor'].includes(b.bookingStatus) && (!b.rideStage || b.rideStage==='confirmed')
const active = b => b.bookingStatus==='Confirmed' && b.rideStage==='in_progress'
const totalExtras = b => (b.approvedChanges || []).reduce((sum,item)=>sum + (item.amount || 0),0)

function useAction(refresh) {
  const [busy,setBusy]=useState(false), [error,setError]=useState(''), [saved,setSaved]=useState(false)
  async function run(path, method, body) {
    setError('');setSaved(false);setBusy(true)
    try{await api(path,{method,body});setSaved(true);refresh()}
    catch(error){setError(error.message)}
    finally{setBusy(false)}
  }
  return {run,busy,error,saved}
}
function Feedback({ action }) {
  return <>{action.error && <p className="page-error" role="alert">{action.error}</p>}{action.saved && <p className="contact-status" role="status">Saved.</p>}</>
}
function values(event) { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)) }

function Extras({ booking }) {
  if (!booking.approvedChanges?.length) return null
  return <div className="callout"><strong>Approved extras</strong>
    <ul>{booking.approvedChanges.map((item,index)=><li key={item._id || index}>{item.kind} · {item.details} · {pkr(item.amount)}{item.note && ' · ' + item.note}</li>)}</ul>
    {!!totalExtras(booking) && <p>{pkr(totalExtras(booking))} · {booking.changePaymentAt?'Payment recorded':'Pay the vendor separately'}</p>}
  </div>
}

export function CustomerRideUpdates({ booking, refresh }) {
  const action=useAction(refresh)
  const [kind,setKind]=useState('Extra stop')
  const [surchargeConsent,setSurchargeConsent]=useState('')
  const base='/bookings/'+booking.id
  const {replacement,specialDecision,pickupUpdate,tripChange}=booking
  const canRequest=active(booking) && !['requested','quoted'].includes(tripChange?.status)
  const pickup=pickupUpdate && booking.bookingStatus==='Confirmed'
  const visible=pickup || replacement || specialDecision || tripChange || active(booking) || booking.approvedChanges?.length
  if (!visible) return null
  function buttons(path,quote) {
    return <div className="checkout-actions">{[['accept','Accept'],['decline','Decline']].map(([decision,label])=>
      <button key={decision} type="button" className={'button '+(decision==='decline'?'muted':'')} disabled={action.busy || (decision==='accept' && quote===replacement && quote.amount>0 && surchargeConsent!==quote.id)} onClick={()=>action.run(path,'POST',{id:quote.id,decision,approveExtra:quote===replacement && surchargeConsent===quote.id})}>{label}</button>)}</div>
  }
  return <section className="panel admin-card ride-collaboration">
    <h2>Booking updates</h2>
    {pickup && <div className="callout"><strong>Driver ETA · {pickupUpdate.eta===0?'At pickup':pickupUpdate.eta+' min when updated'}</strong>
      {booking.driver?.name && <p>{booking.driver.name}</p>}
      {pickupUpdate.plate && <p>Vehicle plate · {pickupUpdate.plate}</p>}{pickupUpdate.landmark && <p>Meeting point · {pickupUpdate.landmark}</p>}
      {pickupUpdate.instructions && <p>{pickupUpdate.instructions}</p>}<small>Updated {new Date(pickupUpdate.at).toLocaleString('en-GB',{timeZone:'Asia/Karachi'})} PKT</small>
    </div>}
    {replacement && <div className="callout"><strong>Replacement · {replacement.status}</strong>
      {replacement.car && <div className="vehicle-mini"><CarPhoto car={replacement.car}/><div><strong>{replacement.car.name}</strong><p>{replacement.car.seats} seats · {replacement.car.transmission || replacement.car.fuel}</p></div></div>}
      {replacement.driverName && <p>Driver · {replacement.driverName}</p>}{replacement.note && <p>{replacement.note}</p>}
      {replacement.amount > 0 ? <><p>Replacement surcharge ? {pkr(replacement.amount)} payable separately to the vendor after approval.</p>
        {early(booking) && replacement.status==='pending' && <label className="admin-check"><input type="checkbox" checked={surchargeConsent===replacement.id} onChange={event=>setSurchargeConsent(event.target.checked?replacement.id:'')}/> I approve the extra charge.</label>}</> : <p>Your original fare stays the same.</p>}
      {early(booking) && replacement.status==='pending' && buttons(base+'/replacement/decision',replacement)}
    </div>}
    {specialDecision && <div className="callout"><strong>Special request · {specialDecision.status}</strong>
      {specialDecision.note && <p>{specialDecision.note}</p>}
      {specialDecision.status==='quoted' && <><p>{pkr(specialDecision.amount)} extra, payable to the vendor if accepted.</p>{early(booking) && buttons(base+'/quotes/specialDecision',specialDecision)}</>}
    </div>}
    {tripChange && <div className="callout"><strong>{tripChange.kind} · {tripChange.status}</strong><p>{tripChange.details}</p>
      {tripChange.note && <p>{tripChange.note}</p>}
      {tripChange.status==='quoted' && <><p>{pkr(tripChange.amount)} extra{tripChange.amount>0?' · pay the vendor separately':''}</p>{active(booking) && buttons(base+'/quotes/tripChange',tripChange)}</>}
    </div>}
    {canRequest && <form className="admin-form" onSubmit={event=>{
      const body=values(event)
      action.run(base+'/trip-change','POST',{...body,minutes:Number(body.minutes)})
    }}>
      <label>Request a trip change<select name="kind" value={kind} onChange={event=>setKind(event.target.value)}>
        <option>Extra stop</option><option>Waiting time</option><option>Drop-off change</option>
      </select></label>
      {kind==='Extra stop' && <label>Stop location<input name="details" maxLength={250} required/></label>}
      {kind==='Waiting time' && <label>Additional minutes<input name="minutes" type="number" min={5} max={180} required/></label>}
      {kind==='Drop-off change' && <label>New drop-off area<select name="dropoffArea" required defaultValue=""><option value="">Choose an area</option>{(rentalAreas[booking.dropoff] || []).filter(area=>area!==booking.dropoffArea).map(area=><option key={area}>{area}</option>)}</select></label>}
      <div className="admin-actions"><button className="button" disabled={action.busy}>Send Trip Change Request</button></div>
    </form>}
    <Extras booking={booking}/><Feedback action={action}/>
  </section>
}

export function VendorRideControls({ booking, refresh }) {
  const action=useAction(refresh)
  const [specialAction,setSpecialAction]=useState('approve')
  const [tripAction,setTripAction]=useState('quote')
  const base='/vendor/bookings/'+booking.id
  const {replacement,specialDecision,pickupUpdate,tripChange}=booking
  const canSpecial=early(booking) && booking.specialRequests && !['approved','accepted'].includes(specialDecision?.status)
  const canPickup=booking.bookingStatus==='Confirmed' && ['confirmed','en_route','arrived',undefined,null].includes(booking.rideStage)
  return <div className="ride-collaboration">
    {replacement && <div className="callout"><strong>Replacement · {replacement.status}</strong><p>{replacement.car?.name} {replacement.driverName && '· '+replacement.driverName}</p>
      {replacement.status==='pending' && <button className="button muted small" disabled={action.busy} onClick={()=>action.run(base+'/replacement/withdraw','POST',{id:replacement.id})}>Withdraw Proposal</button>}
    </div>}
    {specialDecision && <p>Special request · {specialDecision.status}</p>}
    {canSpecial && <form className="admin-form vendor-form" onSubmit={event=>{
      const body=values(event);action.run(base+'/special-request','PUT',{...body,amount:Number(body.amount||0)})
    }}><h3 className="admin-actions">Special request response</h3>
      <label>Decision<select name="action" value={specialAction} onChange={event=>setSpecialAction(event.target.value)}><option value="approve">Approve at no extra cost</option><option value="decline">Decline</option><option value="quote">Send price quote</option></select></label>
      {specialAction==='quote' && <label>Extra amount (PKR)<input type="number" name="amount" min={1} max={1000000} required/></label>}
      <label>Note<input name="note" maxLength={300}/></label><div className="admin-actions"><button className="button small" disabled={action.busy}>Send Decision</button></div>
    </form>}
    {canPickup && <form className="admin-form vendor-form" onSubmit={event=>{
      const body=values(event);action.run(base+'/pickup','PUT',{...body,eta:Number(body.eta)})
    }}><h3 className="admin-actions">Pickup update</h3>
      <label>ETA (minutes)<input type="number" name="eta" min={0} max={360} defaultValue={pickupUpdate?.eta} required/></label>
      <label>Vehicle plate<input name="plate" maxLength={35} defaultValue={pickupUpdate?.plate}/></label>
      <label>Meeting point<input name="landmark" maxLength={150} defaultValue={pickupUpdate?.landmark}/></label>
      <label>Instructions<input name="instructions" maxLength={300} defaultValue={pickupUpdate?.instructions}/></label>
      <div className="admin-actions"><button className="button small" disabled={action.busy}>Update Pickup</button></div>
    </form>}
    {tripChange && <div className="callout"><strong>{tripChange.kind} · {tripChange.status}</strong><p>{tripChange.details}</p>
      {active(booking) && tripChange.status==='requested' && <form className="admin-form" onSubmit={event=>{
        const body=values(event);action.run(base+'/trip-change','PUT',{...body,amount:Number(body.amount||0),id:tripChange.id})
      }}>
        <label>Response<select name="action" value={tripAction} onChange={event=>setTripAction(event.target.value)}><option value="quote">Send quote</option><option value="decline">Decline</option></select></label>
        {tripAction==='quote' && <label>Extra amount (PKR)<input type="number" name="amount" min={0} max={1000000} defaultValue={0} required/></label>}
        <label>Note<input name="note" maxLength={300}/></label><div className="admin-actions"><button className="button small" disabled={action.busy}>Send Response</button></div>
      </form>}
    </div>}
    <Extras booking={booking}/>
    {booking.bookingStatus==='Confirmed' && ['completed','settled'].includes(booking.rideStage) && totalExtras(booking)>0 && !booking.changePaymentAt &&
      <button className="button small" disabled={action.busy} onClick={()=>{if(window.confirm('Confirm the vendor collected all approved extras?'))action.run(base+'/extras/paid','POST')}}>Record Extras Payment</button>}
    <Feedback action={action}/>
  </div>
}

export function VendorComplaints() {
  const resource=useResource('/vendor/complaints')
  const action=useAction(resource.refresh)
  if (resource.loading || resource.error) return <ResourceStatus resource={resource}/>
  return <><Feedback action={action}/>{resource.data?.length ? resource.data.map(item=>
    <section className="panel admin-card ride-collaboration" key={item._id}>
      <h2>DF-ISS-{String(item._id).slice(-8).toUpperCase()}</h2>
      <p>{item.category} · {item.status || 'New'} · <Link to={'/vendor/bookings?booking='+item.booking}>View booking</Link></p>
      <p>{item.message}</p>{item.publicResolution && <p><strong>Resolution</strong> {item.publicResolution}</p>}
      {item.status==='Resolved' ? item.vendorReply && <p>{item.vendorReply}</p> : <form className="admin-form" onSubmit={event=>action.run('/vendor/complaints/'+item._id,'PUT',values(event))}>
        <label>Response visible to customer<textarea name="reply" rows={3} maxLength={1500} defaultValue={item.vendorReply} required/></label>
        <div className="admin-actions"><button className="button" disabled={action.busy}>Save Response</button></div>
      </form>}
    </section>,
  ) : <p>No booking complaints yet.</p>}</>
}

