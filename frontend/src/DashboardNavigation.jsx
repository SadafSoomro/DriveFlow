import React, { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { ArrowLeft, Menu, X } from 'lucide-react'
import { imageUrl } from './images'

export function DashboardNavigation({ basePath, title, sections, accountLink }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const drawer = useRef(null)
  const id = useId()
  const close = () => setOpen(false)

  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    const dialog = drawer.current
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)')
    const onResize = event => { if (event.matches) setOpen(false) }
    desktop.addEventListener('change', onResize)
    return () => desktop.removeEventListener('change', onResize)
  }, [])

  const logo = <Link to="/" className="admin-logo" onClick={close}><img src={imageUrl('driveflow-logo.svg')} alt="DriveFlow" width="142"/></Link>
  const links = <>
    <nav aria-label={title + ' navigation'}>{sections.map(([key, label, Icon]) =>
      <NavLink key={key} to={key === 'overview' ? basePath : basePath + '/' + key} end onClick={close}><Icon size={18} aria-hidden="true"/>{label}</NavLink>
    )}</nav>
    {accountLink && <Link to="/account/profile" onClick={close}>My Account</Link>}
    <Link className="admin-return" to="/" onClick={close}><ArrowLeft size={16} aria-hidden="true"/> Back to website</Link>
  </>

  return <>
    <aside className="admin-sidebar dashboard-desktop-sidebar">{logo}{links}</aside>
    <div className="dashboard-mobile-bar">
      {logo}
      <button type="button" className="mobile-menu-toggle" aria-label={'Open ' + title + ' navigation'} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => setOpen(true)}><Menu size={24}/></button>
    </div>
    <dialog id={id} ref={drawer} className="mobile-nav-drawer dashboard-drawer" aria-label={title + ' menu'} onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="mobile-nav-content admin-sidebar">
        <div className="mobile-nav-heading">{logo}<button type="button" aria-label="Close navigation" onClick={close}><X size={22}/></button></div>
        {links}
      </div>
    </dialog>
  </>
}
