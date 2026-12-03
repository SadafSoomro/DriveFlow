import React from 'react'
import { Link, NavLink } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function DashboardLinks({ basePath, title, sections, onNavigate }) {
  return <nav aria-label={title + ' navigation'}>{sections.map(([key, label, Icon]) =>
    <NavLink key={key} to={key === 'overview' ? basePath : basePath + '/' + key} end onClick={onNavigate}><Icon size={18} aria-hidden="true"/>{label}</NavLink>
  )}</nav>
}

export function DashboardNavigation({ basePath, title, sections, accountLink }) {
  return <aside className="admin-sidebar dashboard-desktop-sidebar">
    <strong className="dashboard-sidebar-title">{title} Dashboard</strong>
    <DashboardLinks {...{ basePath, title, sections }}/>
    {accountLink && <Link to="/account/profile">My Account</Link>}
    <Link className="admin-return" to="/"><ArrowLeft size={16} aria-hidden="true"/> Back to website</Link>
  </aside>
}
