import { Vendor } from './models/vendor.js'
import { Car } from './models/car.js'

import { rentalAreas } from '../shared/rental.js'
const names = ['Cityline', 'Roadside', 'Metro Mile', 'Daytrip', 'Open Road', 'CrossTown', 'Easy Mile']
const specialties = ['daily city travel', 'business and airport trips', 'weekly rentals', 'weekend and family trips', 'long-distance journeys', 'multi-day rentals', 'everyday rentals with a driver']
const schedules = ['Daily, 9:00 AM–8:00 PM', 'Mon–Sat, 8:00 AM–7:00 PM', 'Mon–Sat, 9:00 AM–8:00 PM', 'Daily, 8:00 AM–8:00 PM', 'Daily, 9:00 AM–7:00 PM', 'Mon–Sat, 9:00 AM–7:00 PM', 'Daily, 10:00 AM–8:00 PM']

export async function seedVendors(seedCars) {
  await Vendor.init()
  const updates = []
  for (const [city, neighborhoods] of Object.entries(rentalAreas)) {
    const vendors = neighborhoods.map((area, index) => ({
      slug: city.toLowerCase() + '-' + (index + 1),
      name: city + ' ' + names[index] + ' Rentals',
      city, area, demo: true,
      description: 'Based in ' + area + ', ' + city + ', ' + names[index] + ' Rentals offers cars for ' + specialties[index] + '. Check the fleet for daily rates and available driving options.',
      officeHours: schedules[index] + ' PKT',
      serviceAreas: [area, neighborhoods[(index + 1) % neighborhoods.length], neighborhoods[(index + 2) % neighborhoods.length]],
      rentalOptions: ['Daily car rentals', 'Multi-day bookings', 'With driver on eligible cars'],
      tripTypes: index < 3 ? ['within', 'between'] : index < 5 ? ['within'] : ['between'],
      pickupDetails: 'Select pickup and return locations during booking. Use the inquiry form for questions about pickup in ' + area + '.',
    }))
    await Vendor.bulkWrite(vendors.map(vendor => ({
      updateOne: { filter: { slug: vendor.slug }, update: { $setOnInsert: vendor }, upsert: true },
    })))
    await Vendor.bulkWrite(vendors.map(({ slug, tripTypes }) => ({
      updateOne: { filter: { slug, demo: true, tripTypes: { $exists: false } }, update: { $set: { tripTypes } } },
    })))
    await Vendor.bulkWrite(vendors.map(({ slug, description, officeHours, serviceAreas, rentalOptions, pickupDetails }) => ({
      updateOne: { filter: { slug, demo: true, officeHours: { $exists: false } }, update: { $set: { description, officeHours, serviceAreas, rentalOptions, pickupDetails } } },
    })))
    seedCars.filter(car => car.location === city).forEach((car, index) => {
      updates.push({
        updateOne: { filter: { id: car.id, location: city, vendor: null }, update: { $set: { vendor: vendors[index % vendors.length].slug } } },
      })
    })
  }
  await Car.bulkWrite(updates)
}
