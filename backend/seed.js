import './env.js'
import mongoose from 'mongoose'
import { cars } from '../shared/data.js'
import { Car } from './models/car.js'
import { seedVendors } from './vendorSeed.js'

if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI before seeding the fleet.')
await mongoose.connect(process.env.MONGODB_URI)
try {
  await Car.init()
  await Car.bulkWrite(cars.map(car => ({
    updateOne: { filter: { id: car.id }, update: { $setOnInsert: { ...car, driverDailyRate: 1800 } }, upsert: true },
  })))
  await Car.updateMany({ id: { $in: cars.map(car => car.id) }, driverDailyRate: { $exists: false } }, { $set: { driverDailyRate: 1800 } })
  const carIds = cars.map(car => car.id)
  await Car.updateMany({ id: { $in: carIds }, transmission: { $exists: false } }, { $set: { transmission: 'Automatic' } })
  await Car.updateMany({ id: { $in: carIds }, airConditioning: { $exists: false } }, { $set: { airConditioning: true } })
  const largeCars = ['SUV', 'Van / MPV']
  await Car.bulkWrite(cars.map(car => ({ updateOne: {
    filter: { id: car.id, luggageCapacity: { $exists: false } },
    update: { $set: { luggageCapacity: largeCars.includes(car.category) ? 4 : ['Economy', 'Hatchback'].includes(car.category) ? 2 : 3 } },
  } })))
  const driverNames = ['Ali Raza', 'Hamza Malik', 'Usman Khan', 'Bilal Ahmed', 'Saad Qureshi', 'Fahad Iqbal', 'Hassan Shah']
  await Car.bulkWrite(cars.map((car, index) => ({ updateOne: {
    filter: { id: car.id, 'driver.id': { $exists: false } },
    update: { $set: { driver: { id: 'driver-' + car.id, name: driverNames[index % driverNames.length], vehicleReference: 'DF-VEH-' + (index + 1), illustrative: true } } },
  } })))
  console.log('Fleet seed complete.')
  await seedVendors(cars)
  console.log('Vendor seed complete.')
} finally {
  await mongoose.disconnect()
}
