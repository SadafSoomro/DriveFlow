import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CarFront, ChevronDown, Headset, MapPin } from 'lucide-react'

const destinations = [
  { city: 'Lahore', description: 'A car for city errands, family visits, and weekend drives.' },
  { city: 'Islamabad', description: 'Explore the capital or plan a trip into the surrounding hills.' },
  { city: 'Karachi', description: 'Get around the city at your own pace, from business districts to the coast.' },
]

const questions = [
  ['Can I book a car with a driver?', 'Yes. Every rental requires a driver. The booking summary shows the driver charge before payment.'],
  ['What documents do I need to rent a car?', 'Have your CNIC and valid driving licence ready. The booking flow also includes a selfie with your CNIC for identity verification.'],
  ['Can I return the car to a different city?', 'Select your pickup and return cities separately. Confirm the drop-off arrangements with the rental vendor before pickup.'],
  ['Where can I see the rental price?', 'Each listing shows a daily rate in PKR. The booking summary shows the rental charges and service fee before payment.'],
]

const footerGroups = [
  { title: 'Explore', links: [['Browse Cars', '/cars'], ['Rental Vendors', '/vendors'], ['Pricing', '/pricing']] },
  { title: 'Help', links: [['How It Works', '/how-it-works'], ['Rental FAQs', '/#rental-faqs'], ['Contact Support', '/contact'], ['Photo Credits', '/photo-credits']] },
  { title: 'Account', links: [['Login', '/login'], ['Sign Up', '/signup'], ['Booking History', '/account/history']] },
]

export function HomeSections() {
  return <>
    <section className="wrap home-section" aria-labelledby="destinations-title">
      <div className="section-heading">
        <h2 id="destinations-title">Popular Rental Destinations</h2>
        <Link to="/cars">View All Cars <ArrowRight size={15}/></Link>
      </div>
      <div className="destinations-grid">
        {destinations.map(({ city, description }) =>
          <Link className="panel destination-card" key={city} to={'/cars?location=' + city}>
            <span className="destination-icon"><MapPin size={21}/></span>
            <div><h3>{city}</h3><p>{description}</p></div>
            <ArrowRight className="destination-arrow" size={17}/>
          </Link>
        )}
      </div>
    </section>
    <section className="home-faq" id="rental-faqs" aria-labelledby="faq-title">
      <div className="wrap home-section faq-layout">
        <div>
          <h2 id="faq-title">Frequently Asked Questions</h2>
          <p>Have a question about your rental?</p>
          <Link className="faq-contact" to="/contact"><Headset size={17}/> Contact Support</Link>
        </div>
        <div className="faq-list">
          {questions.map(([question, answer]) =>
            <details key={question}>
              <summary>{question}<ChevronDown size={17}/></summary>
              <p>{answer}</p>
            </details>
          )}
        </div>
      </div>
    </section>
    <section className="wrap home-section">
      <div className="rental-cta">
        <div>
          <h2>Ready to Hit the Road?</h2>
          <p>Compare daily rates and find a car that fits your trip.</p>
        </div>
        <Link className="button" to="/cars"><CarFront size={19}/> Browse Cars</Link>
      </div>
    </section>
  </>
}

export function HomeFooter({ children }) {
  return <footer className="site-footer">
    <div className="wrap">
      <div className="footer-grid">
        <div className="footer-brand">{children}<p>Compare car rentals from trusted vendors across Pakistan.</p></div>
        {footerGroups.map(({ title, links }) =>
          <nav key={title} aria-label={'Footer ' + title}>
            <h3>{title}</h3>
            {links.map(([label, path]) => <Link key={path} to={path}>{label}</Link>)}
          </nav>
        )}
      </div>
      <div className="footer-bottom"><small>© {new Date().getFullYear()} DriveFlow. All rights reserved.</small><small><MapPin size={14}/> Pakistan</small></div>
    </div>
  </footer>
}
