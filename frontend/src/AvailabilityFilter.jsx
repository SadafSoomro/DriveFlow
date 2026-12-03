import React, { useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react'
import { pakistanDate } from '../../shared/rental.js'

const displayDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const displayMonth = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateKey = date => date.toISOString().slice(0, 10)
const formatTime = time => {
  const [hours, minutes] = time.split(':').map(Number)
  return (hours % 12 || 12) + ':' + String(minutes).padStart(2, '0') + (hours < 12 ? ' AM' : ' PM')
}

function DateCalendar({ month, minDate, changeMonth, selectedDate, onSelect }) {
  const [year, monthNumber] = month.split('-').map(Number)
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1))
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return <>
            <div className="availability-month">
              <button type="button" aria-label="Previous month" disabled={month <= minDate.slice(0, 7)} onClick={() => changeMonth(-1)}><ChevronLeft size={19}/></button>
              <strong aria-live="polite">{displayMonth.format(firstDay)}</strong>
              <button type="button" aria-label="Next month" onClick={() => changeMonth(1)}><ChevronRight size={19}/></button>
            </div>
            <div className="availability-calendar">
              {['Su','Mo','Tu','We','Th','Fr','Sa'].map(day => <span key={day}>{day}</span>)}
              {Array.from({ length: firstDay.getUTCDay() }, (_, index) => <span key={'gap-' + index} aria-hidden="true"/>)}
              {Array.from({ length: dayCount }, (_, index) => {
                const day = new Date(Date.UTC(year, monthNumber - 1, index + 1))
                const key = dateKey(day)
                return <button key={key} type="button" aria-label={displayDate.format(day)} aria-pressed={key === selectedDate} disabled={key < minDate} onClick={() => {
                  onSelect(key)
                }}>{index + 1}</button>
              })}
            </div>
  </>
}

export function PickupDateField({ value, onChange, className = '' }) {
  const dialog = useRef(null)
  const minDate = pakistanDate()
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value))
  const formatted = valid ? displayDate.format(new Date(value + 'T00:00:00Z')) : 'Select date'
  const [month, setMonth] = useState(minDate.slice(0, 7))
  function move(by) {
    const [year, current] = month.split('-').map(Number)
    setMonth(dateKey(new Date(Date.UTC(year,current - 1 + by,1))).slice(0,7))
  }
  return <div className={'pickup-date-field ' + className}>
    <span className="trip-field-label"><CalendarDays size={15} aria-hidden="true"/> Pickup Date</span>
    <button className="pickup-date-trigger" type="button" aria-label={'Pickup Date: ' + formatted} aria-haspopup="dialog" onClick={() => {
      setMonth((valid && value >= minDate ? value : minDate).slice(0,7))
      dialog.current.showModal()
    }}><span>{formatted}</span><ChevronRight size={15} aria-hidden="true"/></button>
    <dialog className="availability-picker" aria-label="Choose pickup date" ref={dialog} onClick={event => {
      if (event.target === event.currentTarget) dialog.current.close()
    }}>
      <div className="availability-picker-body">
        <header><strong>Pickup Date</strong><button type="button" aria-label="Close picker" onClick={() => dialog.current.close()}><X size={20}/></button></header>
        <DateCalendar month={month} minDate={minDate} changeMonth={move} selectedDate={value} onSelect={date => { onChange(date); dialog.current.close() }}/>
      </div>
    </dialog>
  </div>
}

export function AvailabilityFilter({ date, time, onApply }) {
  const minDate = pakistanDate()
  const [selectedDate, setSelectedDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(date)) && date >= minDate ? date : pakistanDate(1))
  const [selectedTime, setSelectedTime] = useState(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time || '') ? time : '10:00')
  const [picker, setPicker] = useState('date')
  const [month, setMonth] = useState(() => selectedDate.slice(0, 7))
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const dialog = useRef(null)
  const validTime = /^\d{1,2}$/.test(hours) && /^\d{1,2}$/.test(minutes) && Number(hours) < 24 && Number(minutes) < 60

  function openPicker(kind) {
    setPicker(kind)
    setMonth(selectedDate.slice(0, 7))
    const [hour, minute] = selectedTime.split(':')
    setHours(hour)
    setMinutes(minute)
    dialog.current.showModal()
  }

  function changeMonth(by) {
    setMonth(dateKey(new Date(Date.UTC(year, monthNumber - 1 + by, 1))).slice(0, 7))
  }

  return <details className="panel listing-availability" open={Boolean(date && time) || undefined}>
    <summary><CalendarDays size={19}/> <span>{date && time ? 'Availability: ' + date + ' at ' + time + ' PKT' : 'Check Availability'}</span><ChevronRight size={17}/></summary>
    <form className="availability-filter" onSubmit={event => { event.preventDefault(); if (!dialog.current.open) onApply(selectedDate, selectedTime) }}>
      <small>Checks a 24-hour window from your selected pickup time (PKT).</small>
      <div className="availability-picker-field"><strong>Pickup date</strong><button type="button" aria-haspopup="dialog" aria-label={'Pickup date: ' + selectedDate} onClick={() => openPicker('date')}>{displayDate.format(new Date(selectedDate + 'T00:00:00Z'))}<CalendarDays size={16}/></button></div>
      <div className="availability-picker-field"><strong>Pickup time</strong><button type="button" aria-haspopup="dialog" aria-label={'Pickup time: ' + formatTime(selectedTime)} onClick={() => openPicker('time')}>{formatTime(selectedTime)}<Clock size={16}/></button></div>
      <button className="button">Check Cars</button>
      <dialog className="availability-picker" aria-label={picker === 'date' ? 'Choose pickup date' : 'Choose pickup time'} ref={dialog} onClick={event => {
        if (event.target === event.currentTarget) dialog.current.close()
      }}>
        <div className="availability-picker-body">
          <header><strong>{picker === 'date' ? 'Pickup date' : 'Pickup time (PKT)'}</strong><button type="button" aria-label="Close picker" onClick={() => dialog.current.close()}><X size={20}/></button></header>
          {picker === 'date' ? <>
            <DateCalendar {...{month, minDate, changeMonth}} selectedDate={selectedDate} onSelect={key => { setSelectedDate(key); dialog.current.close() }}/>
          </> : <>
            <div className="availability-time">
              <label>Hour (0–23)<input type="text" inputMode="numeric" maxLength={2} value={hours} onChange={event => setHours(event.target.value.replace(/\D/g, ''))}/></label>
              <label>Minute (0–59)<input type="text" inputMode="numeric" maxLength={2} value={minutes} onChange={event => setMinutes(event.target.value.replace(/\D/g, ''))}/></label>
            </div>
            <button type="button" className="button full" disabled={!validTime} onClick={() => {
              setSelectedTime(hours.padStart(2, '0') + ':' + minutes.padStart(2, '0'))
              dialog.current.close()
            }}>Set Time</button>
          </>}
        </div>
      </dialog>
    </form>
  </details>
}
