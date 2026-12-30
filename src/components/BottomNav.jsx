import { NavLink } from 'react-router-dom'
import { PlusIcon } from './icons/Icon.jsx'

const LEFT = [
  { to: '/', label: 'Garage', end: true, draw: <><path d="M3 21V9l9-6 9 6v12" /><path d="M8 21v-8h8v8" /></> },
  { to: '/logbook', label: 'Logbook', draw: <><path d="M5 4a2 2 0 0 1 2-2h12v20H7a2 2 0 0 1-2-2z" /><path d="M9 7h6M9 11h6" /></> },
]
const RIGHT = [
  { to: '/rides', label: 'Rides', draw: <><circle cx="5" cy="17" r="3" /><circle cx="19" cy="17" r="3" /><path d="M5 17 9 8h4l3 5h4M9 8 7 5H4" /></> },
  { to: '/profile', label: 'Profile', draw: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4.5 5-6.5 8-6.5s6.5 2 8 6.5" /></> },
]

export default function BottomNav({ onLog }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 bg-ground border-t border-line pb-[env(safe-area-inset-bottom)]">
      <div className="max-w-lg mx-auto h-16 flex items-stretch px-1">
        {LEFT.map((tab) => <Tab key={tab.to} {...tab} />)}
        <button onClick={onLog} aria-label="Add a log" className="tap flex-1 flex items-center justify-center">
          <span className="w-14 h-11 rounded-xl bg-accent text-onaccent flex items-center justify-center"><PlusIcon size={24} /></span>
        </button>
        {RIGHT.map((tab) => <Tab key={tab.to} {...tab} />)}
      </div>
    </nav>
  )
}

function Tab({ to, label, end, draw }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `tap flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 ${isActive ? 'text-fg font-semibold' : 'text-muted'}`}>
      {({ isActive }) => (
        <>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isActive ? 2.5 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{draw}</svg>
          <span className="text-xs">{label}</span>
        </>
      )}
    </NavLink>
  )
}
