import { cities } from '../../shared/data.js'
import { fail, text, email } from '../http.js'

export const one = (value, name, options) => {
  if (!options.includes(value)) fail(400, 'Select a valid ' + name + '.')
  return value
}
export const integer = (value, name, min, max) => {
  if (!Number.isInteger(value) || value < min || value > max) fail(400, 'Enter a valid ' + name + '.')
  return value
}
export const slug = (value, name) => {
  const id = text(value, name, 80)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) fail(400, 'Use lowercase letters, numbers and hyphens for ' + name + '.')
  return id
}
export const optional = (value, name, max) => !value ? '' : text(value, name, max)
const list = (value, name) => {
  if (!Array.isArray(value) || value.length > 15) fail(400, 'Enter a valid ' + name + '.')
  return value.map(item => text(item, name, 80))
}

export function carValues(body, vendor, { allowNoPhoto = false } = {}) {
  const photo = optional(body.photo, 'image filename', 100)
  const photoUrl = optional(body.photoUrl, 'image URL', 500)
  if (photoUrl) {
    let url
    try { url = new URL(photoUrl) } catch {}
    if (url?.protocol !== 'https:' || url.username || url.password) fail(400, 'Enter a valid HTTPS image URL.')
  }
  if (!allowNoPhoto && !photo && !photoUrl) fail(400, 'Provide an image filename or hosted image URL.')
  if (photo && !/^[a-z0-9][a-z0-9_-]*$/i.test(photo)) fail(400, 'Enter the image filename without .jpg.')
  return {
    name: text(body.name, 'car name', 100), year: integer(body.year, 'model year', 1980, 2100), vendor: vendor.slug, location: vendor.city, photo, photoUrl,
    category: one(body.category, 'category', ['Economy','Sedan','SUV','Luxury','Hatchback','Hybrid / Electric','Van / MPV']),
    price: integer(body.price, 'daily rate', 1, 10000000), driverDailyRate: integer(body.driverDailyRate, 'driver rate', 1, 10000000),
    seats: integer(body.seats, 'number of seats', 2, 30), luggageCapacity: integer(body.luggageCapacity, 'luggage capacity', 0, 30),
    transmission: one(body.transmission, 'transmission', ['Automatic','Manual']), fuel: one(body.fuel, 'fuel type', ['Petrol','Diesel','Hybrid','Electric','Plug-in Hybrid']),
    airConditioning: body.airConditioning === true,
    badge: optional(body.badge, 'badge', 30), tone: 'blue',
    driver: { id: slug(body.driverId, 'driver ID'), name: text(body.driverName, 'driver name', 100), vehicleReference: optional(body.vehicleReference, 'vehicle reference', 50), illustrative: false },
  }
}

export function vendorProfileValues(body, city) {
  const { name, area, description, officeHours, phone, contactEmail, pickupDetails, rentalOptions, serviceAreas, tripTypes } = body
  const types = [...new Set(list(tripTypes, 'trip types'))]
  if (!types.length || types.some(type => !['within','between'].includes(type))) fail(400, 'Select at least one valid trip type.')
  if (phone && (typeof phone !== 'string' || !/^[+\d][\d ()-]{5,29}$/.test(phone))) fail(400, 'Enter a valid phone number.')
  return { name: text(name, 'vendor name', 120), city: one(city, 'city', cities), area: optional(area, 'area', 100),
    description: optional(description, 'description', 2000), officeHours: optional(officeHours, 'office hours', 120), phone: phone || '',
    contactEmail: contactEmail ? email(contactEmail) : '', pickupDetails: optional(pickupDetails, 'pickup details', 500),
    serviceAreas: list(serviceAreas, 'service areas'), rentalOptions: list(rentalOptions, 'rental options'), tripTypes: types,
  }
}
