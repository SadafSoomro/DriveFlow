import { expandedFleet } from './expandedFleet.js'

export const pakistaniCars = [
  { id: 'suzuki-alto', name: 'Suzuki Alto VXL AGS', year: 2024, category: 'Economy', price: 3300, rating: 4.7, reviews: 82, seats: 4, fuel: 'Petrol', badge: 'Economy', tone: 'green', location: 'Karachi', photo: 'alto' },
  { id: 'suzuki-cultus', name: 'Suzuki Cultus AGS', year: 2023, category: 'Hatchback', price: 4200, rating: 4.6, reviews: 67, seats: 5, fuel: 'Petrol', badge: 'Hatchback', tone: 'blue', location: 'Lahore', photo: 'cultus' },
  { id: 'toyota-yaris', name: 'Toyota Yaris ATIV', year: 2024, category: 'Sedan', price: 5200, rating: 4.8, reviews: 96, seats: 5, fuel: 'Petrol', badge: 'Sedan', tone: 'blue', location: 'Islamabad', photo: 'yaris' },
  { id: 'kia-sportage', name: 'Kia Sportage', year: 2024, category: 'SUV', price: 12000, rating: 4.8, reviews: 104, seats: 5, fuel: 'Petrol', badge: 'SUV', tone: 'blue', location: 'Karachi', photo: 'sportage' },
]

export const cars = [
  { id: 'toyota-corolla', name: 'Toyota Corolla', year: 2024, category: 'Sedan', price: 6000, rating: 4.8, reviews: 320, seats: 5, fuel: 'Petrol', badge: 'Popular', tone: 'blue', location: 'Lahore', photo: 'corolla' },
  { id: 'honda-city', name: 'Honda City', year: 2024, category: 'Economy', price: 5500, rating: 4.7, reviews: 248, seats: 5, fuel: 'Petrol', badge: 'Best Value', tone: 'green', location: 'Karachi', photo: 'city' },
  { id: 'bmw-5-series', name: 'BMW 5 Series', year: 2024, category: 'Luxury', price: 28000, rating: 4.9, reviews: 186, seats: 5, fuel: 'Petrol', badge: 'Luxury', tone: 'purple', location: 'Islamabad', photo: 'bmw' },
  { id: 'toyota-fortuner', name: 'Toyota Fortuner', year: 2024, category: 'SUV', price: 18000, rating: 4.8, reviews: 210, seats: 7, fuel: 'Diesel', badge: 'SUV', tone: 'blue', location: 'Lahore', photo: 'fortuner' },
  ...pakistaniCars,
  ...expandedFleet,
]
export const cities = ['Lahore', 'Islamabad', 'Karachi']
export const money = value => value.toLocaleString('en-PK')
