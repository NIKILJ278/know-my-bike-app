import { useNavigate } from 'react-router-dom'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { ChevronLeftIcon } from './icons/Icon.jsx'

/**
 * The dark bar across the top of every screen, running up behind the clock.
 * Dark in both themes, so StatusBarStyle keeps the clock white. Anything in
 * `below` stays in view with it, such as the Logbook's tabs.
 */
export function AppBar({ children, below, flush = false }) {
  const online = useOnlineStatus()
  return (
    <header className={`dark safe-top sticky top-0 z-30 bg-ink text-white ${flush ? '' : 'border-b border-white/10'}`}>
      <div className="h-14 flex items-center gap-3 px-4">{children}</div>
      {below}
      {!online && (
        <p role="status" className="bg-amber text-ink text-sm font-medium text-center py-1.5 px-4">You're offline. This is your last saved data.</p>
      )}
    </header>
  )
}

/** The bar on a tab. */
export function TabHeader({ title, subtitle, below, children }) {
  return (
    <AppBar below={below} flush={!!below}>
      <div className="flex-1 min-w-0">
        <h1 className="text-2xl leading-none font-display font-semibold truncate">{title}</h1>
        {subtitle && <p className="text-white/70 text-sm leading-tight mt-0.5 truncate">{subtitle}</p>}
      </div>
      {children}
    </AppBar>
  )
}

/** The bar on a screen opened from a tab. */
export function BackHeader({ title, to, children }) {
  const navigate = useNavigate()
  // Opened from a notification or a link, there is nothing to go back to.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(to, { replace: true }))
  return (
    <AppBar>
      <button onClick={back} aria-label="Back" className="tap w-11 h-11 -ml-3 -mr-2 flex items-center justify-center shrink-0"><ChevronLeftIcon size={24} /></button>
      <h1 className="flex-1 min-w-0 text-xl font-display font-semibold truncate">{title}</h1>
      {children}
    </AppBar>
  )
}
