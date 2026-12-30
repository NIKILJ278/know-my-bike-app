import { TrashIcon } from './icons/Icon.jsx'

/** Replaces the tab bar's space while rows are ticked for deletion. */
export function SelectionBar({ count, onDelete }) {
  if (!count) return null
  return (
    <div className="above-tabs fixed inset-x-0 z-30 flex justify-center px-4">
      <div className="w-full max-w-lg bg-fg text-ground rounded-xl pl-4 pr-2 py-2 flex items-center justify-between">
        <span className="font-medium">{count} selected</span>
        <button onClick={onDelete} className="tap flex items-center gap-1.5 bg-red-600 text-white font-semibold h-10 px-4 rounded-lg"><TrashIcon size={16} /> Delete</button>
      </div>
    </div>
  )
}

export function Tick({ on }) {
  return (
    <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${on ? 'bg-accent border-accent text-onaccent' : 'border-muted/50'}`}>
      {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>}
    </span>
  )
}
