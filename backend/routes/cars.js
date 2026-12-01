import { Router } from 'express'
import { listCars } from '../controllers/cars.js'

export const carRoutes = Router()
carRoutes.get('/', listCars)
