import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { Logo } from './components.jsx';

const ICONS = { home: '⌂', groups: '👥', calendar: '▦', coins: '◉', loan: '₴', chart: '▤', trophy: '★', book: '▭', flag: '⚑', check: '✓', shield: '⛨' };
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Shell() {
  const { user, nav, roles, isAdmin, logout, demoMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [online, setOnline] = useState(navigator.onLine);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const drawerRef = useRef(null);
  useEffect(() => {
    const up = () => setOnline(true); const down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  // Close the drawer whenever the route changes (e.g. after tapping a nav link).
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  // Close the drawer when the viewport grows to the desktop breakpoint.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e) => { if (e.matches) setMenuOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // While open: lock body scroll, trap focus, close on Escape, restore focus on close.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const drawer = drawerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusables = () => Array.from(drawer ? drawer.querySelectorAll(FOCUSABLE) : []).filter((el) => el.offsetParent !== null);
    focusables()[0]?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { setMenuOpen(false); return; }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      menuButtonRef.current?.focus();
    };
  }, [menuOpen]);

  if (!user) { navigate('/login', { replace: true }); return null; }
  const roleLabel = roles.length ? roles[0].role.replace(/_/g, ' ') + (roles.length > 1 ? ` +${roles.length - 1}` : '') : 'No role yet';
  const initials = (user.full_name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const items = nav.length ? nav : [{ to: '/', label: 'Home', icon: 'home' }];
  const closeDrawer = () => setMenuOpen(false);
  return (
    <div className="app-shell">
      <aside id="app-sidebar" ref={drawerRef} className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Sidebar">
        <div className="drawer-head">
          <div className="brand"><Logo className="mark" /><div className="brand-name">Yopsa Pamoja<span>Microfinance</span></div></div>
          <button type="button" className="drawer-close" onClick={closeDrawer} aria-label="Close navigation menu">×</button>
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={closeDrawer} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><span className="nav-icon" aria-hidden="true">{ICONS[n.icon] || '•'}</span>{n.label}</NavLink>)}
        </nav>
        <div className="sidebar-foot">
          <div className="row between"><span className="small muted">Signed in as</span><button type="button" className="link-btn" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button></div>
          <div className="strong small">{user.full_name}</div>
          <div className="small muted" style={{ textTransform: 'capitalize' }}>{roleLabel}</div>
        </div>
      </aside>
      {menuOpen && <div className="drawer-backdrop" aria-hidden="true" onClick={closeDrawer} />}
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" ref={menuButtonRef} className="menu-btn" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="app-sidebar" onClick={() => setMenuOpen(true)}>
              <span aria-hidden="true">☰</span>
            </button>
            <div className="brand"><Logo className="mark" /><div className="brand-name">Pamoja<span>Yopsa Microfinance</span></div></div>
          </div>
          <div className="user-chip">
            <div className="user-meta"><strong>{user.full_name}</strong><span style={{ textTransform: 'capitalize' }}>{roleLabel}</span></div>
            <div className="avatar" aria-hidden="true">{initials}</div>
            <button type="button" className="btn btn-secondary btn-sm header-signout" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button>
          </div>
        </header>
        {demoMode && <div className="demo-banner" role="status"><strong>DEMO DATA</strong><span>This workspace contains demo records. {isAdmin ? 'See Admin → Demo guide.' : 'Do not use for real decisions.'}</span></div>}
        {!online && <div className="offline-banner" role="status">You are offline. Verification, approval, posting and closing are unavailable. You can save drafts.</div>}
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
