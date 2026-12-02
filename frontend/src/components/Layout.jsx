import React from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Building2, LayoutDashboard, PlusCircle, List } from 'lucide-react'

const navItems = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard', end: true },
  { to: '/submit', icon: PlusCircle, label: 'Submit Vendor' },
  { to: '/vendors', icon: List, label: 'All Vendors' },
]

const pageTitles = {
  '/': 'Dashboard',
  '/submit': 'Submit Vendor',
  '/vendors': 'All Vendors',
}

function getPageTitle(pathname) {
  if (pathname.includes('/workflow')) return 'Workflow Details'
  return pageTitles[pathname] || 'VendorFlow AI'
}

export default function Layout() {
  const location = useLocation()
  const pageTitle = getPageTitle(location.pathname)

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar */}
      <aside className="w-60 flex-shrink-0 flex flex-col" style={{ backgroundColor: '#1e3a5f' }}>
        {/* Logo */}
        <div className="p-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/10 rounded-lg">
              <Building2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-white font-bold text-base leading-tight">VendorFlow AI</div>
              <div className="text-white/50 text-xs leading-tight mt-0.5">Vendor Onboarding</div>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1">
          {navItems.map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-2 px-3 py-2 bg-white/10 rounded-lg">
            <div className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0"></div>
            <span className="text-white/70 text-xs">Powered by Gemini AI</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="bg-white border-b border-gray-200 px-6 py-4 flex-shrink-0">
          <div>
            <h1 className="text-lg font-semibold text-gray-800">{pageTitle}</h1>
            <p className="text-xs text-gray-400 mt-0.5">
              VendorFlow AI &rsaquo; {pageTitle}
            </p>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto p-6" style={{ backgroundColor: '#f8fafc' }}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
