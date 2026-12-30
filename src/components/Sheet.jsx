import { useId } from 'react'
import { createPortal } from 'react-dom'
import { useCloseOnBack } from '../lib/backButton'
import { CloseIcon } from './icons/Icon.jsx'

export default function Sheet({ title, subtitle, onClose, children }) {
  const titleId = useId()
  useCloseOnBack(onClose)
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="sheet w-full max-w-lg max-h-[92dvh] flex flex-col bg-ground text-fg rounded-t-2xl">
        <div className="flex items-start gap-3 pl-5 pr-2 pt-4 pb-3 shrink-0">
          <div className="flex-1 min-w-0">
            <h1 id={titleId} className="text-2xl leading-tight font-display font-semibold">{title}</h1>
            {subtitle && <p className="text-muted text-[15px]">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="tap w-11 h-11 -mt-1.5 flex items-center justify-center shrink-0"><CloseIcon size={24} /></button>
        </div>
        <div className="overflow-y-auto px-5 pt-1" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
          {children}
        </div>
      </div>
    </div>,
    document.body
  )
}
