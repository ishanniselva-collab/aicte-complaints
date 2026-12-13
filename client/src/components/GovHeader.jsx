import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Menu, X, ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS, COORDINATION_ROLES } from '../constants';

const NAV = [
  { to: '/dashboard', label: 'Home' },
  { to: '/complaints', label: 'All Cases' },
  { to: '/coordination', label: 'Bureau Coordination' },
  { to: '/institutions', label: 'Institutions' },
  { to: '/bureaus', label: 'Bureau Management' },
  { to: '/reports', label: 'Reports & Analytics' },
  { to: '/notifications', label: 'Notifications' },
];

const ADMIN_NAV = [
  { to: '/admin/users', label: 'User Management' },
  { to: '/admin/institutions', label: 'Institution Master' },
];

export default function GovHeader({ unread = 0 }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [fontStep, setFontStep] = useState(0);

  const applyFont = (step) => {
    setFontStep(step);
    const sizes = ['100%', '110%', '120%'];
    document.documentElement.style.fontSize = sizes[step];
  };

  const handleLogout = () => { logout(); navigate('/login'); };
  const canCoordinate = COORDINATION_ROLES.includes(user?.role);
  const nav = NAV.filter((n) => n.to !== '/coordination' || canCoordinate || user?.role === 'senior_management');

  return (
    <header className="border-b border-gov-line bg-white">
      {/* Utility strip */}
      <div className="bg-gov-navy text-white">
        <div className="gov-container flex h-8 items-center justify-between text-[11px]">
          <p className="tracking-wide">भारत सरकार &nbsp;|&nbsp; Government of India</p>
          <div className="hidden items-center gap-3 sm:flex">
            <a href="#main-content" className="text-white/90 hover:text-white">Skip to main content</a>
            <span className="text-white/30">|</span>
            <span className="text-white/80">Screen Reader Access</span>
            <span className="text-white/30">|</span>
            <span className="flex items-center gap-1">
              <button onClick={() => applyFont(0)} aria-label="Normal text size" className="px-1 hover:text-white">A-</button>
              <button onClick={() => applyFont(1)} aria-label="Larger text size" className="px-1 hover:text-white">A</button>
              <button onClick={() => applyFont(2)} aria-label="Largest text size" className="px-1 hover:text-white">A+</button>
            </span>
          </div>
        </div>
      </div>

      {/* Masthead */}
      <div className="gov-container flex items-center justify-between gap-4 py-3">
        <Link to="/dashboard" className="flex items-center gap-3 no-underline">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-gov-navy bg-gov-sky text-base font-bold text-gov-navy">
            AICTE
          </span>
          <span>
            <span className="block text-[15px] font-semibold leading-tight text-gov-navy sm:text-lg">
              AICTE Grievance &amp; Case Monitoring Portal
            </span>
            <span className="hidden text-xs text-gov-muted sm:block">
              All India Council for Technical Education · Ministry of Education, Government of India
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <Link
            to="/notifications"
            className="relative rounded-btn border border-gov-line p-2 text-gov-muted hover:bg-gov-sky hover:text-gov-navy"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
          >
            <Bell size={18} />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gov-red px-1 text-[10px] font-bold text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </Link>
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold leading-tight text-gov-navy">{user?.name}</p>
            <p className="text-[11px] text-gov-muted">
              {ROLE_LABELS[user?.role] || user?.role}
              {user?.bureau_cell ? ` · ${user.bureau_cell}` : ''}
              {user?.region ? ` · ${user.region}` : ''}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1 rounded-btn border border-gov-line px-2.5 py-2 text-xs font-medium text-gov-muted hover:border-gov-red hover:text-gov-red"
          >
            <LogOut size={14} /> <span className="hidden sm:inline">Logout</span>
          </button>
          <button
            className="rounded-btn border border-gov-line p-2 text-gov-muted lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {/* Navigation */}
      <nav className="bg-gov-blue" aria-label="Main navigation">
        <div className="gov-container">
          <ul className={`${menuOpen ? 'block' : 'hidden'} py-1 lg:flex lg:items-stretch lg:py-0`}>
            {nav.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `block border-b-2 px-3 py-2.5 text-[13px] font-medium no-underline transition-colors lg:border-b-0 lg:border-t-2 ${
                      isActive
                        ? 'border-white bg-gov-navy2 text-white'
                        : 'border-transparent text-white/90 hover:bg-gov-navy2 hover:text-white'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
            {user?.role === 'admin' && (
              <li className="relative">
                <button
                  onClick={() => setAdminOpen(!adminOpen)}
                  className="flex w-full items-center gap-1 border-t-2 border-transparent px-3 py-2.5 text-[13px] font-medium text-white/90 hover:bg-gov-navy2 hover:text-white"
                  aria-expanded={adminOpen}
                >
                  Administration <ChevronDown size={13} />
                </button>
                {adminOpen && (
                  <ul className="z-20 border border-gov-line bg-white py-1 lg:absolute lg:right-0 lg:top-full lg:min-w-[190px] lg:shadow-panel">
                    {ADMIN_NAV.map((a) => (
                      <li key={a.to}>
                        <NavLink
                          to={a.to}
                          onClick={() => { setAdminOpen(false); setMenuOpen(false); }}
                          className={({ isActive }) =>
                            `block px-3 py-2 text-[13px] no-underline ${isActive ? 'bg-gov-sky text-gov-blue' : 'text-gov-ink hover:bg-gov-mist'}`
                          }
                        >
                          {a.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </div>
      </nav>
    </header>
  );
}
