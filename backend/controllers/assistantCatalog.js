import { Vendor } from '../models/vendor.js'
import { publicInventory } from './cars.js'
import { cities, money } from '../../shared/data.js'
import { availabilityWindow, rentalAreas } from '../../shared/rental.js'

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const has = (value, phrase) => (' ' + value + ' ').includes(' ' + normalize(phrase) + ' ')
const roman = value => /\b(kya|kaunsi|kon|konsi|kahan|kitne|kitni|hai|hain|chahiye|dikhao|wali|ka|ki|mai|mein|batao|gari|gaari|sasti|sasta)\b/i.test(value)
const catalogQuestion = /\b(cars?|vehicles?|gaari|gari|fleet|vendors?|motors|dealers?|suv|sedans?|hatchbacks?|hybrid|electric|economy|luxury|vans?|mpv|budget|passengers?|reviews?|ratings?|seats?|areas?|lahore|karachi|islamabad|toyota|honda|suzuki|bmw|kia|hyundai|mg|changan|corolla|yaris|civic|alto|fortuner)\b/i
const followup = /\b(what about|how about|and|aur|uska|uski|unka|unki|it|those|them)\b/i
const vendorQuestion = /\b(vendors?|companies|company|contact|phone|number|office hours|timings?|rental providers|verified|rabta)\b/i
const categories = ['Economy','Sedan','SUV','Luxury','Hatchback','Hybrid / Electric','Van / MPV']

export async function liveCatalogReply(question, previous = '') {
  const current = normalize(question)
  const recent = normalize(previous)
  const useRecent = followup.test(question)
  const lang = roman(question) || (useRecent && roman(previous))
  const choose = (english, urdu) => lang ? urdu : english
  const mentionedCities = cities.filter(city => has(current,city)).sort((a,b) => current.indexOf(normalize(a)) - current.indexOf(normalize(b)))
  const places = mentionedCities.length ? mentionedCities : useRecent ? cities.filter(city => has(recent,city)) : []
  const pickup = places[0]
  const tripType = /\b(city to city|intercity|between cities)\b/.test(current) || places.length > 1 ? 'between'
    : /\b(within city|local rides?)\b/.test(current) ? 'within' : undefined
  if (pickup && /\b(areas?|neighbou?rhoods?|pickup points?|drop off points?)\b/.test(current)) {
    return { text: pickup + ': ' + rentalAreas[pickup].join(', ') + '.', link: ['/cars','Browse Cars'] }
  }

  const date = question.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
  const time = question.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/)?.[0]
  const availability = date && time ? availabilityWindow(date,time) : null
  const [vendors, inventory] = await Promise.all([
    Vendor.find({ archivedAt: null }).select('slug name city area phone contactEmail officeHours tripTypes verifiedAt demo -_id').sort({name:1}).lean(),
    publicInventory({ tripType, ...availability }),
  ])
  const namedVendors = value => vendors.filter(vendor => has(value,vendor.name) || has(value,vendor.slug))
  const vendorMatches = namedVendors(current)
  const selectedVendors = vendorMatches.length ? vendorMatches : useRecent ? namedVendors(recent) : []
  const namedCars = value => inventory.filter(car => {
    const name = normalize(car.name)
    const model = name.split(' ').slice(0,2).join(' ')
    return has(value,name) || has(value,model) || (model.split(' ')[1]?.length >= 4 && !['city','series','cross'].includes(model.split(' ')[1]) && has(value,model.split(' ')[1]))
  })
  const carMatches = namedCars(current)
  const selectedCars = carMatches.length ? carMatches : useRecent ? namedCars(recent) : []
  const wantsVendors = vendorQuestion.test(question)
  const wantsCars = /\b(cars?|vehicles?|fleet|gari|gaari)\b/i.test(question)
  if (wantsVendors && (!wantsCars || !selectedVendors.length) && !selectedCars.length || selectedVendors.length && !wantsCars && !selectedCars.length) {
    const matching = (selectedVendors.length ? selectedVendors : vendors)
      .filter(vendor => (!pickup || vendor.city === pickup) && (!tripType || vendor.tripTypes?.includes(tripType)) &&
        (!/\bverified\b/.test(current) || (vendor.verifiedAt && !vendor.demo)))
    return {
      text: matching.length ? choose(`${matching.length} matching vendors in the directory.`, `Directory mein ${matching.length} matching vendors hain.`)
        : choose('No vendors matched those details.', 'In details ke mutabiq koi vendor nahi mila.'),
      results: matching.slice(0,5).map(vendor => ({
        title: vendor.name, path: '/vendors/' + vendor.slug,
        detail: [vendor.area, vendor.city, vendor.verifiedAt && !vendor.demo && 'Verified Vendor', ...(selectedVendors.length ? [vendor.phone, vendor.contactEmail, vendor.officeHours] : [])].filter(Boolean).join(' · '),
      })),
      link: ['/vendors','Browse Vendors'],
    }
  }

  const category = categories.find(item => has(current,item)) || ({ hybrid:'Hybrid / Electric', electric:'Hybrid / Electric', van:'Van / MPV', mpv:'Van / MPV' })[current.match(/\b(hybrid|electric|van|mpv)\b/)?.[0]]
  const fare = question.match(/(?:\b(?:budget|under|below|max(?:imum)?|upto|up to|within|pkr|rs)\s*[:.]?\s*)(\d[\d,]*(?:\.\d+)?)\s*(k|hazaar|hazar)?\b/i)
  const maxPrice = fare ? Number(fare[1].replaceAll(',','')) * (fare[2] ? 1000 : 1) : 0
  const seats = question.match(/\b(\d{1,2})\s*[- ]?\s*(seats?|seater|passengers?|log|banday|people)\b/i)
  const minSeats = seats ? Number(seats[1]) + Number(!/^seat/i.test(seats[2])) : 0
  const transmission = current.match(/\b(automatic|manual)\b/)?.[1]
  const bags = Number(current.match(/\b(\d{1,2}) (?:bags?|suitcases?)\b/)?.[1] || 0)
  const onlyAC = has(current,'ac') || has(current,'air conditioning')
  if (!selectedCars.length && !selectedVendors.length && !catalogQuestion.test(question) && !(useRecent && (pickup || catalogQuestion.test(previous)))) return null
  if (!selectedCars.length && !selectedVendors.length && !pickup && !category && !maxPrice && !minSeats && !transmission && !bags && !onlyAC &&
      !/\b(show|find|list|which|kaunsi|konsi|cheapest|available|sasti|kitni|kitne)\b/.test(current)) return null
  const matching = (selectedCars.length ? selectedCars : inventory).filter(car => (!pickup || car.location === pickup) &&
    (!category || car.category === category) && (!selectedVendors.length || selectedVendors.some(vendor => vendor.slug === car.vendor)) &&
    (!maxPrice || car.price <= maxPrice) && (!minSeats || car.seats >= minSeats) &&
    (!transmission || car.transmission?.toLowerCase() === transmission) && (!bags || car.luggageCapacity >= bags) && (!onlyAC || car.airConditioning))
  const byRating = /\b(best|rating|rated|top)\b/.test(current)
  matching.sort((a,b) => (byRating ? (b.rating || 0) - (a.rating || 0) : 0) || a.price-b.price)
  const search = new URLSearchParams()
  if (pickup) search.set('location',pickup)
  if (availability) {
    search.set('availableDate',date)
    search.set('availableTime',time)
  }
  const link = ['/cars' + (search.size ? '?' + search : ''), 'Browse Cars']
  return {
    text: matching.length ? choose(`${matching.length} cars match in the catalog. Shown rates are per day. Check your dates and trip fare on Cars.`,
      `Catalog mein ${matching.length} cars match karti hain. Rates per day hain. Dates aur trip fare Cars page par check karein.`)
      : choose('No cars matched those details. Try changing the pickup city or filters.', 'In details ke mutabiq koi car nahi mili. Pickup city ya filters change karein.'),
    results: matching.slice(0,5).map(car => ({
      title: car.name, path: '/cars/' + car.id,
      detail: [car.location, 'PKR ' + money(car.price) + '/day', car.seats && car.seats + ' seats incl. driver',
        car.transmission, car.luggageCapacity && car.luggageCapacity + ' bags', car.rating && car.rating + '/5', vendors.find(vendor => vendor.slug === car.vendor)?.name].filter(Boolean).join(' · '),
    })),
    link,
  }
}

export const shouldSearchCatalog = (question, previous) => catalogQuestion.test(question) || (followup.test(question) && catalogQuestion.test(previous))
