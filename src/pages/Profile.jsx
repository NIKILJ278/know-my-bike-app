import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useBikes } from '../context/BikeContext'
import { useSafety } from '../context/SafetyContext'
import { useTheme } from '../context/ThemeContext'
import { TabHeader } from '../components/Header.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { formatOdometer } from '../lib/odometer'
import { ChevronRightIcon, TrashIcon } from '../components/icons/Icon.jsx'

export default function Profile() {
  const { profile, user, signOut, updateProfile } = useAuth()
  const { bikes: allBikes, deleteBike, updateBike } = useBikes()
  const bikes = allBikes.filter((b) => b.owner_id === user?.id)
  const sharedBikes = allBikes.filter((b) => b.owner_id !== user?.id)
  const { settings: safety } = useSafety()
  const { theme, toggleTheme } = useTheme()

  const [signingOut, setSigningOut] = useState(false)
  const [removing, setRemoving] = useState(null) // the bike being removed
  const [deleting, setDeleting] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [codeCopied, setCodeCopied] = useState(false)

  // Says what didn't work, and returns whether it did.
  const report = (error, action) => {
    setSaveError(error ? `Could not ${action}. Check your connection and try again.` : '')
    return !error
  }

  const save = async (patch, action) => report((await updateProfile(patch)).error, action)

  const removeBike = async () => {
    setDeleting(true)
    const { error } = await deleteBike(removing.id)
    setDeleting(false)
    setRemoving(null)
    report(error, 'remove that bike')
  }

  const displayName = profile?.username || user?.user_metadata?.username || user?.email?.split('@')[0] || 'Rider'
  const email = profile?.email || user?.email || '—'

  const copyInviteCode = async () => {
    if (!profile?.invite_code) return
    try {
      await navigator.clipboard.writeText(profile.invite_code)
      setCodeCopied(true)
      setTimeout(() => setCodeCopied(false), 1500)
    } catch { /* clipboard unavailable — code is still visible to copy manually */ }
  }

  if (!allBikes.length) return null

  return (
    <>
      <TabHeader title="Profile" />

      <div className="px-4 pt-4 flex flex-col gap-6">
        {saveError && <p role="alert" className="text-sm text-alert">{saveError}</p>}

        <div className="list">
          <EditRow label="Name" value={displayName} maxLength={40} onSave={(v) => (v ? save({ username: v }, 'save your name') : false)} />
          <EditRow label="Phone" value={profile?.phone || ''} empty="Not added" placeholder="Number with country code" inputMode="tel" onSave={(v) => save({ phone: v || null }, 'save your phone number')} />
          <div className="row">
            <span className="w-16 shrink-0 text-muted">Email</span>
            <span className="flex-1 min-w-0 truncate">{email}</span>
          </div>
        </div>

        <section>
          <div className="card p-4 flex items-center gap-3">
            <div className="flex-1">
              <p className="text-muted">Your invite code</p>
              <p className="font-display font-semibold text-3xl leading-tight">{profile?.invite_code || '–'}</p>
            </div>
            <button onClick={copyInviteCode} className="tap h-11 px-4 rounded-lg border border-line font-medium">{codeCopied ? 'Copied' : 'Copy'}</button>
          </div>
          <p className="text-sm text-muted mt-2 px-1">Other riders use this code or your phone number to add you to a ride or share a bike with you.</p>
        </section>

        <div className="list">
          <Link to="/safety" className="row tap">
            <span className="flex-1">
              <span className="block font-medium">SOS and crash detection</span>
              <span className={`block text-sm ${safety?.contacts.length ? 'text-muted' : 'text-alert font-medium'}`}>
                {safety?.contacts.length
                  ? `${safety.contacts.length} emergency contact${safety.contacts.length === 1 ? '' : 's'}`
                  : 'Not set up. Add an emergency contact.'}
              </span>
            </span>
            <ChevronRightIcon />
          </Link>
          <button role="switch" aria-checked={theme === 'light'} onClick={toggleTheme} className="row">
            <span className="flex-1 font-medium">Light mode</span>
            <span aria-hidden="true" className={`w-12 h-7 rounded-full p-1 transition-colors ${theme === 'light' ? 'bg-green-600' : 'bg-muted/40'}`}>
              <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${theme === 'light' ? 'translate-x-5' : ''}`} />
            </span>
          </button>
        </div>

        <section>
          <h2 className="section-title mb-2">Your bikes</h2>
          <div className="list">
            {bikes.map((b) => (
              <div key={b.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{b.name}</p>
                    <p className="text-sm text-muted truncate">{formatOdometer(b)}</p>
                  </div>
                  <button onClick={() => setRemoving(b)} aria-label={`Remove ${b.name}`} className="tap w-11 h-11 -mr-3 flex items-center justify-center text-muted shrink-0"><TrashIcon /></button>
                </div>
                <TankCapacityRow bike={b} onSave={(v) => updateBike(b.id, { tank_capacity_l: v })} />
              </div>
            ))}
            {sharedBikes.map((b) => (
              <div key={b.id} className="row">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{b.name}</p>
                  <p className="text-sm text-muted truncate">Shared with you, {formatOdometer(b)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <button onClick={async () => { setSigningOut(true); await signOut() }} disabled={signingOut} className="tap card py-3.5 font-medium text-alert">
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>

      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          message="This permanently deletes its fuel, expenses, trips, reminders and documents too."
          confirmLabel="Remove" busyLabel="Removing…"
          onCancel={() => setRemoving(null)} onConfirm={removeBike} busy={deleting}
        />
      )}
    </>
  )
}

function EditRow({ label, value, empty, onSave, ...input }) {
  const [draft, setDraft] = useState(null) // null while not editing
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const next = draft.trim()
    if (next === value) return setDraft(null)
    setSaving(true)
    const ok = await onSave(next)
    setSaving(false)
    if (ok) setDraft(null)
  }

  if (draft == null) {
    return (
      <button onClick={() => setDraft(value)} className="row tap">
        <span className="w-16 shrink-0 text-muted">{label}</span>
        <span className="flex-1 min-w-0 truncate">{value || empty}</span>
        <span className="text-link font-medium">{value ? 'Edit' : 'Add'}</span>
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="px-4 py-3">
      <input className="input" aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus {...input} />
      <div className="grid grid-cols-2 gap-3 mt-3">
        <button type="button" onClick={() => setDraft(null)} className="tap rounded-lg border border-line py-2.5 font-medium">Cancel</button>
        <button disabled={saving} className="btn-primary py-2.5">{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  )
}

function TankCapacityRow({ bike, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const start = () => { setDraft(bike.tank_capacity_l != null ? String(bike.tank_capacity_l) : ''); setError(''); setEditing(true) }

  const save = async (e) => {
    e.preventDefault()
    const v = Number(draft)
    if (!v || v <= 0 || v > 100) return setError('Enter a capacity between 0.5 and 100 litres.')
    setSaving(true); setError('')
    const { error: err } = await onSave(v)
    setSaving(false)
    if (err) return setError(err.message)
    setEditing(false)
  }

  if (!editing) {
    return (
      <div className="flex items-center justify-between mt-1">
        <p className="text-sm text-muted">
          Tank capacity: {bike.tank_capacity_l ? <span className="font-semibold text-fg">{Number(bike.tank_capacity_l)} L</span> : 'not set'}
        </p>
        <button onClick={start} className="tap text-sm font-semibold text-link">
          {bike.tank_capacity_l ? 'Edit' : 'Add tank capacity'}
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={save} className="mt-1">
      <div className="flex items-center gap-2">
        <input
          className="input flex-1" type="number" step="0.1" min="0.5" max="100" inputMode="decimal"
          placeholder="Tank capacity (litres), e.g. 11" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus required
        />
        <button type="button" onClick={() => setEditing(false)} className="tap text-sm font-semibold text-muted">Cancel</button>
        <button disabled={saving} className="tap text-sm font-semibold text-link">{saving ? 'Saving…' : 'Save'}</button>
      </div>
      {error && <p className="text-sm text-alert mt-2">{error}</p>}
    </form>
  )
}
