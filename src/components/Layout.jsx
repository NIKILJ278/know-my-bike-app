import { Outlet, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import BottomNav from './BottomNav.jsx'
import { useAuth } from '../context/AuthContext'
import { useBikes } from '../context/BikeContext'
import { useUserReport } from '../hooks/useUserReport'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { scheduleExpiryNotifications } from '../lib/notifications'

function NotificationsBridge() {
  const { user } = useAuth()
  const { bikes } = useBikes()
  const bikeIds = bikes.filter((b) => b.owner_id === user?.id).map((b) => b.id)
  const { documents, reminders, ready } = useUserReport(bikeIds)
  const scheduledKey = useRef('')

  useEffect(() => {
    if (!ready) return // an unanswered request is not an empty vault
    const key = JSON.stringify([documents.map((d) => [d.id, d.doc_type, d.expiry_date]), reminders.map((r) => [r.id, r.title, r.due_date, r.done])])
    if (key === scheduledKey.current) return
    scheduledKey.current = key
    scheduleExpiryNotifications(documents, reminders)
  }, [documents, reminders, ready])

  return null
}

export default function Layout() {
  const online = useOnlineStatus()
  // A ride's own screen has the call and SOS bar at the bottom instead.
  const inRide = /^\/rides\/.+/.test(useLocation().pathname)
  return (
    <div className="min-h-screen bg-bg-light dark:bg-bg-dark text-ink dark:text-white pb-[calc(env(safe-area-inset-bottom)+6rem)]">
      <div className="max-w-lg mx-auto min-h-screen relative">
        <NotificationsBridge />
        {!online && (
          <div className="sticky top-0 z-50 bg-amber text-ink text-xs font-semibold text-center pb-1.5 pt-[calc(env(safe-area-inset-top)+0.375rem)]">
            You're offline — showing your last saved data
          </div>
        )}
        <Outlet />
        {!inRide && <BottomNav />}
      </div>
    </div>
  )
}
