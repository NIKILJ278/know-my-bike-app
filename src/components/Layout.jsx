import { Outlet, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import BottomNav from './BottomNav.jsx'
import { useAuth } from '../context/AuthContext'
import LogEntry from './LogEntry.jsx'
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

const TABS = ['/', '/logbook', '/rides', '/profile']

export default function Layout() {
  const online = useOnlineStatus()
  const { pathname } = useLocation()
  const [log, setLog] = useState(null) // { kind } while something is being added
  const onTab = TABS.includes(pathname)

  useEffect(() => { window.scrollTo(0, 0) }, [pathname])

  return (
    <div className={`max-w-lg mx-auto min-h-dvh ${onTab ? 'pb-[calc(5.5rem+env(safe-area-inset-bottom))]' : ''}`}>
      <NotificationsBridge />
      {!online && (
        <div role="status" className="safe-top bg-amber text-ink">
          <p className="text-sm font-medium text-center py-1.5">You're offline. This is your last saved data.</p>
        </div>
      )}
      <Outlet context={{ openLog: (kind) => setLog({ kind }) }} />
      {onTab && <BottomNav onLog={() => setLog({})} />}
      {log && <LogEntry kind={log.kind} onClose={() => setLog(null)} />}
    </div>
  )
}
