import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLiveRide } from '../context/LiveRideContext'
import { deleteAccount } from '../lib/deleteAccount'
import ConfirmDialog from '../components/ConfirmDialog.jsx'

export default function DeleteAccount() {
  const navigate = useNavigate()
  useEffect(() => { window.scrollTo(0, 0) }, []) // opened from the bottom of a long page
  const { user } = useAuth()
  const live = useLiveRide()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const remove = async () => {
    setBusy(true); setError('')
    try {
      if (live.rideId) await live.stopSharing()
      await deleteAccount(user.id) // signs out, which leads to the login page
    } catch {
      setError('Your account was not deleted. Check your connection and try again. If it keeps failing, write to the contact in the privacy policy and we will delete it for you.')
      setConfirming(false)
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-bg-light dark:bg-bg-dark text-ink dark:text-white px-4 page-top pb-10">
      <div className="max-w-lg mx-auto">
        <button onClick={() => navigate(-1)} className="tap text-sm font-semibold text-ink/50 dark:text-white/50 mb-2 py-2 pr-4">Back</button>
        <h1 className="text-2xl font-display font-extrabold mb-1">Delete account</h1>
        <p className="text-ink/50 dark:text-white/50 mb-5 break-words">{user.email}</p>
        <div className="card p-4 mb-5 text-sm">
          <p className="font-semibold mb-2">This permanently deletes:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>your profile and sign-in</li>
            <li>your bikes, with all fuel, expense, trip and reminder records</li>
            <li>your papers, photos and Ask AI chats</li>
            <li>group rides you host, and shared expenses you paid</li>
          </ul>
          <p className="mt-3">Anyone you share a bike with loses it too. Entries you made on someone else's bike stay there without your name.</p>
        </div>
        <p className="text-sm text-ink/60 dark:text-white/60 mb-5">Want to keep a copy? Export your records from the Logbook first.</p>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}
        <button onClick={() => setConfirming(true)} disabled={busy} className="tap w-full rounded-2xl bg-red-600 text-white font-semibold py-3.5">Delete my account</button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Delete your account?"
          message="Everything listed is deleted right away. This can't be undone."
          onCancel={() => { if (!busy) setConfirming(false) }}
          onConfirm={remove}
          busy={busy}
        />
      )}
    </div>
  )
}
