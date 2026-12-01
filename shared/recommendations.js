import { tripFare } from './rental.js'

export function findTripCars(cars, trip) {
  const type = trip.pickup === trip.dropoff ? 'within' : 'between'
  return cars.filter(car => car.location === trip.pickup && car.tripTypes?.includes(type) &&
    car.driverDailyRate > 0 && car.seats - 1 >= trip.passengers)
    .map(car => ({ car, fare: tripFare({ ...trip, car }) }))
    .sort((a, b) => a.fare.amount - b.fare.amount || (b.car.rating || 0) - (a.car.rating || 0))
}

export function recommendFromHistory(cars, history) {
  const recommendations = cars.filter(car => car.driverDailyRate > 0 && car.tripTypes?.length).map(car => {
    const score = history.reduce((total, ride, index) => {
      const match = (car.id === ride.id ? 5 : car.category === ride.category ? 3 : 0) + (car.location === ride.city ? 2 : 0)
      return total + match * (history.length - index)
    }, 0)
    return { car, score }
  })
  return recommendations.filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.car.rating || 0) - (a.car.rating || 0) || a.car.price - b.car.price)
    .slice(0, 4).map(item => item.car)
}

