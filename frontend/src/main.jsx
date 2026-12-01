import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import './style.css'
import { imageUrl } from './images'

document.documentElement.style.setProperty('--hero-image', 'url(' + JSON.stringify(imageUrl('hero.jpg')) + ')')

createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>)
