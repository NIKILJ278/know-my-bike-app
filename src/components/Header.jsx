import { useNavigate } from 'react-router-dom'
import { ChevronLeftIcon } from './icons/Icon.jsx'

/** The title at the top of a tab. */
export function TabHeader({ title, subtitle, children }) {
  return (
    <header className="safe-top px-4">
      <div className="flex items-center gap-3 pt-5 pb-4">
        <div className="flex-1 min-w-0">
          <h1 className="text-[1.75rem] leading-none font-display font-semibold truncate">{title}</h1>
          {subtitle && <p className="text-muted text-[15px] mt-1 truncate">{subtitle}</p>}
        </div>
        {children}
      </div>
    </header>
  )
}

/** The bar on a screen opened from a tab. It stays put while the page scrolls. */
export function BackHeader({ title, to, children }) {
  const navigate = useNavigate()
  // Opened from a notification or a link, there is nothing to go back to.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(to, { replace: true }))
  return (
    <header className="safe-top sticky top-0 z-30 bg-ground border-b border-line">
      <div className="h-14 flex items-center gap-1 pl-1 pr-4">
        <button onClick={back} aria-label="Back" className="tap w-11 h-11 flex items-center justify-center shrink-0"><ChevronLeftIcon size={24} /></button>
        <h1 className="flex-1 min-w-0 text-xl font-display font-semibold truncate">{title}</h1>
        {children}
      </div>
    </header>
  )
}
