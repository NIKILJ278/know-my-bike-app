import { useNavigate } from 'react-router-dom'
import { useLiveRide } from '../context/LiveRideContext'
import { CloseIcon, WarningIcon } from './icons/Icon.jsx'

/** "Fell behind" banners, shown on top of whichever page the rider is on. */
export default function LiveRideAlerts() {
  const { rideId, alerts, dismissAlert } = useLiveRide()
  const navigate = useNavigate()
  if (!alerts.length) return null

  return (
    <div className="fixed left-0 right-0 top-0 z-[65] flex flex-col items-center gap-2 px-4 pointer-events-none" style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top))' }}>
      {alerts.map((a) => (
        <div key={a.userId} role="alert" className="pointer-events-auto w-full max-w-lg bg-red-600 text-white rounded-2xl shadow-lg flex items-center gap-3 pl-4 pr-2 py-3">
          <WarningIcon size={22} className="shrink-0" />
          <button onClick={() => navigate(`/rides/${rideId}`)} className="flex-1 min-w-0 text-left">
            <p className="font-semibold leading-snug">{a.text}</p>
            <p className="text-xs text-white/80">Tap to see the map</p>
          </button>
          <button onClick={() => dismissAlert(a.userId)} aria-label="Dismiss" className="tap w-11 h-11 flex items-center justify-center shrink-0">
            <CloseIcon size={20} />
          </button>
        </div>
      ))}
    </div>
  )
}
