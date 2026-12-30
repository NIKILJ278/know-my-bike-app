import { useId } from 'react'
import { useCloseOnBack } from '../lib/backButton'

export default function ConfirmDialog({ title, message, confirmLabel = 'Delete', onConfirm, onCancel, busy, busyLabel = 'Deleting…', danger = true }) {
  const titleId = useId()
  useCloseOnBack(onCancel)
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 px-6 pb-8 sm:pb-0" onClick={onCancel}>
      <div
        role="alertdialog" aria-modal="true" aria-labelledby={titleId}
        className="w-full max-w-sm bg-panel rounded-2xl p-6 text-fg"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId} className="text-lg font-display font-semibold mb-1.5">{title}</h3>
        <p className="text-muted text-sm mb-6">{message}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="tap flex-1 rounded-lg py-3 font-semibold border border-line">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={`tap flex-1 rounded-lg py-3 font-semibold disabled:opacity-60 ${danger ? 'bg-red-600 text-white' : 'bg-accent text-onaccent'}`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
