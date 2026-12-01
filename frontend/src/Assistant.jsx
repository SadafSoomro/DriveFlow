import React, { useContext, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUp, CarFront, ClipboardList, MessageCircle, RotateCcw, Sparkles, Wallet, X } from 'lucide-react'
import { Card, CarPhoto, ResourceStatus, SiteContext } from './App'
import { api, useResource } from './api'
import { cities, money } from '../../shared/data.js'
import { pakistanDate, rentalAreas, tripSchedule } from '../../shared/rental.js'
import { resolveChat, unknownChatReply } from '../../shared/assistantKnowledge.js'
import { findTripCars, recommendFromHistory } from '../../shared/recommendations.js'

const quickActions = [[CarFront, 'Find a car'], [ClipboardList, 'Check my booking'], [Wallet, 'How do refunds work?'], [Sparkles, 'Recommended cars']]
const greeting = { role: 'assistant', text: "Hi! I'm the DriveFlow assistant. Ask me about a booking, payments, or finding a car." }
const resumePrompts = { booking: 'Check my booking', recommended: 'Recommended cars' }
const chatLogin = action => '/login?next=' + encodeURIComponent('/?chat=' + action)

export function HomeChatWidget() {
  const { user } = useContext(SiteContext)
  const [search, setSearch] = useSearchParams()
  const resume = search.get('chat')
  const [open, setOpen] = useState(() => Boolean(resume))
  const [chatVersion, setChatVersion] = useState(0)
  const launcher = useRef(null)
  const closeButton = useRef(null)

  useEffect(() => {
    if (open) closeButton.current?.focus()
  }, [open])

  function clearResume() {
    if (!search.has('chat')) return
    const next = new URLSearchParams(search)
    next.delete('chat')
    setSearch(next, { replace: true, preventScrollReset: true })
  }

  function close() {
    clearResume()
    setOpen(false)
    launcher.current?.focus()
  }

  return <div className="home-chat-widget" onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.stopPropagation()
      close()
    }
  }}>
    <div className="home-chat-panel" id="home-chat-panel" role="region" aria-labelledby="home-chat-title" hidden={!open}>
      <header className="home-chat-heading">
        <span className="home-chat-avatar"><Sparkles size={21} aria-hidden="true"/></span>
        <h2 id="home-chat-title">DriveFlow Assistant</h2>
        <button type="button" onClick={() => { clearResume(); setChatVersion(version => version + 1) }} aria-label="Start a new chat" title="New chat"><RotateCcw size={17} aria-hidden="true"/></button>
        <button type="button" ref={closeButton} onClick={close} aria-label="Close chat" title="Close chat"><X size={21} aria-hidden="true"/></button>
      </header>
      <AssistantChat key={(user?.id || 'guest') + ':' + chatVersion} visible={open} resume={resume}/>
    </div>
    <button type="button" className="home-chat-launcher" ref={launcher} aria-label={open ? 'Close DriveFlow chat' : 'Open DriveFlow chat'} aria-expanded={open} aria-controls="home-chat-panel" onClick={open ? close : () => setOpen(true)}>
      {open ? <X size={27} aria-hidden="true"/> : <MessageCircle size={28} aria-hidden="true"/>}
    </button>
  </div>
}

function AssistantChat({ visible, resume }) {
  const [messages, setMessages] = useState(() => {
    const prompt = Object.hasOwn(resumePrompts, resume) ? resumePrompts[resume] : null
    return prompt ? [greeting, { role: 'user', text: prompt }, { ...resolveChat(prompt), role: 'assistant' }] : [greeting]
  })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const conversation = useRef(null)
  useEffect(() => {
    if (!visible) return
    const panel = conversation.current
    panel.scrollTop = panel.scrollHeight
  }, [messages, busy, visible])

  async function send(question, bookingId) {
    const message = question.trim()
    if (!message || busy) return
    const history = messages.filter(item => item.role === 'user' && !item.private).slice(-6).map(item => item.text)
    setDraft('')
    setError('')
    setMessages(items => [...items, { role: 'user', text: message, private: Boolean(bookingId) }])
    setBusy(true)
    try {
      const reply = await api('/assistant/chat', {
        method: 'POST', body: { question: message, history, bookingId }, signal: AbortSignal.timeout(12000),
      }).catch(error => {
        if (bookingId) throw error
        return resolveChat(message, history.at(-1)) || unknownChatReply
      })
      setMessages(items => [...items, { ...reply, role: 'assistant' }])
    } catch (err) {
      setError(err.message)
      setDraft(bookingId ? '' : message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel assistant-chat">
      <div className="chat-log" ref={conversation} role="log" aria-label="Conversation">
        {messages.map((message, index) => <div className={'chat-message ' + message.role + (message.action ? ' chat-tool' : '')} key={index}>
          <p>{message.text}</p>
          {message.results?.length > 0 && <ul className="chat-catalog-results">{message.results.map(item => <li key={item.path}>
            <Link to={item.path}>{item.title}</Link><small>{item.detail}</small>
          </li>)}</ul>}
          {message.link && <Link className="chat-answer-link" to={message.link[0]}>{message.link[1]}</Link>}
          {message.action === 'finder' && <TripAssistant/>}
          {message.action === 'recommended' && <PersonalRecommendations/>}
          {message.action === 'booking' && <BookingPicker send={send} busy={busy}/>}
          {message.booking && <div className="callout">
            <strong>{message.booking.status} {'?'} {message.booking.paymentStatus}</strong>
            {message.booking.refundStatus && <p>Refund {message.booking.refundStatus.replaceAll('_', ' ')}</p>}
            <Link to={'/booking-result/' + message.booking.id}>{message.booking.canCancel ? 'View Booking and Cancellation Options' : 'View Booking'}</Link>
          </div>}
        </div>)}
        {messages.length === 1 && <div className="chat-quick-actions" aria-label="Suggested questions">{quickActions.map(([Icon, prompt]) =>
          <button type="button" key={prompt} onClick={() => send(prompt)}><Icon size={16} aria-hidden="true"/>{prompt}</button>,
        )}</div>}
        {busy && <p className="chat-message assistant chat-loading" role="status"><span aria-hidden="true"><i/><i/><i/></span>Checking?</p>}
      </div>
      <div className="chat-controls">
        {error && <p className="page-error" role="alert">{error}</p>}
        <form className="chat-compose" onSubmit={event => { event.preventDefault(); send(draft) }}>
          <input value={draft} onChange={event => setDraft(event.target.value)} maxLength={400} placeholder="Ask DriveFlow a question?" aria-label="Your message" aria-describedby="chat-privacy" required/>
          <button className="button chat-send" aria-label="Send message" disabled={busy || !draft.trim()}><ArrowUp size={19} aria-hidden="true"/></button>
        </form>
        <small id="chat-privacy">Messages may be processed by the AI provider. Keep OTPs, passwords, CNIC numbers and card details out of chat.</small>
        <div className="chat-links">
          <Link to="/contact">Contact Support</Link>
        </div>
      </div>
  </section>
}

function BookingPicker({ send, busy }) {
  const { user } = useContext(SiteContext)
  const bookings = useResource(user ? '/bookings' : null)
  if (!user) return <Link className="button small" to={chatLogin('booking')}>Sign in to check a booking</Link>
  if (bookings.loading || bookings.error) return <ResourceStatus resource={bookings}/>
  if (!bookings.data?.length) return <p>No bookings yet.</p>
  return <form className="chat-compose" onSubmit={event => {
    event.preventDefault()
    const select = event.currentTarget.elements.booking
    send('Check ' + select.selectedOptions[0].text, select.value)
  }}>
    <select aria-label="Booking to check" name="booking" defaultValue="" required>
      <option value="">Choose a booking</option>
      {bookings.data.map(item => <option key={item.id} value={item.id}>{item.car.name} ? DF-{item.id.slice(-8).toUpperCase()}</option>)}
    </select>
    <button className="button small" disabled={busy}>Check Status</button>
  </form>
}

export function PersonalRecommendations() {
  const { user, cars, fleet } = useContext(SiteContext)
  const history = useResource(user ? '/assistant/recommendations' : null)
  if (!user) return <section className="panel"><p>Sign in for car suggestions based on your bookings.</p><Link className="button" to={chatLogin('recommended')}>Sign In</Link></section>
  if (history.loading || history.error) return <ResourceStatus resource={history}/>
  if (fleet.loading || fleet.error) return <ResourceStatus resource={fleet}/>
  const recommended = recommendFromHistory(cars, history.data || [])
  if (!recommended.length) return <section className="panel"><p>Suggestions appear when your booking history matches cars in the current fleet.</p><Link className="button" to="/cars">Browse Cars</Link></section>
  return <><p>Based on cars, categories and cities from your confirmed bookings. Check availability for your next trip.</p>
    <div className="car-grid">{recommended.map(car => <Card key={car.id} car={car}/>)}</div></>
}

function TripLocation({ label, name, defaultCity, onCityChange }) {
  const [city, setCity] = useState(defaultCity)
  return <div className="assistant-location">
    <label>{label} city<select name={name} value={city} onChange={event => { setCity(event.target.value); onCityChange(event.target.value) }}>{cities.map(item => <option key={item}>{item}</option>)}</select></label>
    <label>{label} area<select name={name + 'Area'} key={city} required defaultValue=""><option value="">Select area</option>{rentalAreas[city].map(item => <option key={item}>{item}</option>)}</select></label>
  </div>
}

function TripAssistant() {
  const [pickup, setPickup] = useState(cities[0])
  const [dropoff, setDropoff] = useState(cities[1])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    const trip = { ...form, mode: 'finder', passengers: Number(form.passengers), budget: Number(form.budget || 0) }
    const within = trip.pickup === trip.dropoff
    setResult(null)
    setError('')
    if (within && trip.pickupArea === trip.dropoffArea) { setError('Choose different pickup and drop-off areas.'); return }
    setBusy(true)
    try {
      const schedule = tripSchedule(trip.start)
      const query = new URLSearchParams({ ...schedule, mode: 'With Driver', tripType: within ? 'within' : 'between' })
      const inventory = await api('/cars?' + query)
      const options = findTripCars(inventory, { ...trip, ...schedule })
      const candidateIds = options.filter(item => !trip.budget || item.fare.amount <= trip.budget).slice(0, 3).map(item => item.car.id)
      const advice = await api('/assistant/travel', { method: 'POST', body: { ...trip, candidateIds } }).catch(() => null)
      setResult({ trip, advice, options })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return <>
    <form className="panel profile-fields assistant-form" onSubmit={submit}>
      <h2>Find a Car for Your Trip</h2>
      <div className="assistant-location"><TripLocation label="Pickup" name="pickup" defaultCity={cities[0]} onCityChange={setPickup}/><TripLocation label="Drop-off" name="dropoff" defaultCity={cities[1]} onCityChange={setDropoff}/></div>
      <div className="assistant-location">
        <label>Passengers excluding driver<input name="passengers" type="number" min="1" max="20" defaultValue="2" required/></label>
        <label>Trip budget (PKR)<input name="budget" type="number" min="1" max="10000000" placeholder="Optional"/></label>
        {pickup !== dropoff && <label>Pickup date<input name="start" type="date" min={pakistanDate()} defaultValue={pakistanDate(1)} required/></label>}
      </div>
      <button className="button" disabled={busy}>{busy ? 'Checking the fleet…' : 'Find Cars'}</button>
    </form>
    {error && <p className="page-error" role="alert">{error}</p>}
    {result && <TripResult result={result}/>}
  </>
}

function TripResult({ result }) {
  const { trip, advice, options } = result
  const withinBudget = options.filter(item => !trip.budget || item.fare.amount <= trip.budget)
  const overBudget = withinBudget.length === 0 && options.length > 0
  const shown = (overBudget ? options : withinBudget).slice(0, 3)
  const query = new URLSearchParams({ pickup: trip.pickup, return: trip.dropoff, pickupArea: trip.pickupArea, dropoffArea: trip.dropoffArea })
  if (trip.start) query.set('start', trip.start)
  return <section className="panel assistant-result" aria-live="polite">
    {advice?.advice && <div className="callout"><strong>AI recommendation notes</strong><p>{advice.advice}</p></div>}
    <h3>Recommended Cars</h3>
    {!shown.length && <p>No cars fit this route and passenger count for the requested pickup window.</p>}
    {overBudget && <p>No cars fit this budget. These are the lowest fares above it.</p>}
    {!!shown.length && <p>Estimated trip fares include the driver, service fee and any listed toll allowance. Checkout shows the current fare.</p>}
    <div className="assistant-cars">{shown.map(({ car, fare }) => <article className="panel" key={car.id}>
      <CarPhoto car={car} loading="lazy"/><h3>{car.name}</h3><p>{car.seats - 1} passengers with driver · PKR {money(fare.amount)}</p>
      <Link className="button" to={'/booking/' + car.id + '?' + query}>Book This Car</Link>
    </article>)}</div>
  </section>
}

