import React from 'react'
import credits from './photoCredits.json'

export function PhotoCredits() {
  return <main className="wrap page photo-credits">
    <h1>Car Photo Credits</h1>
    <p>Fleet photos are provided by Wikimedia Commons contributors. Photos illustrate the model. Exact trims and model years may vary.</p>
    <ul className="photo-credit-list">
      {credits.map(({ id, name, author, license, licenseUrl, source }) => <li className="panel" key={id}>
        <strong>{name}</strong>
        <span>{author}</span>
        <a href={source}>Original photo</a>
        {licenseUrl ? <a href={licenseUrl}>{license}</a> : <span>{license}</span>}
      </li>)}
    </ul>
  </main>
}
