import { useCloseOnBack } from '../lib/backButton'

export default function Sheet({ title, subtitle, onClose, children }) {
  useCloseOnBack(onClose)
  return (
    <div className="fixed inset-0 z-50 bg-bg-light dark:bg-bg-dark text-ink dark:text-white overflow-y-auto">
      <div className="max-w-lg mx-auto px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-1.5">
            <h1 className="text-2xl font-display font-extrabold leading-tight">{title}</h1>
            {subtitle && <p className="text-ink/50 dark:text-white/50 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="tap shrink-0 w-11 h-11 rounded-full bg-surface-muted dark:bg-surface-darkmuted flex items-center justify-center">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="h-px bg-black/10 dark:bg-white/10 mt-4 mb-5" />
        {children}
      </div>
    </div>
  )
}
