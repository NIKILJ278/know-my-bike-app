import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Odometer from '../components/Odometer.jsx'
import { ChevronLeftIcon } from '../components/icons/Icon.jsx'
import { useSosTap } from '../components/SosButton.jsx'
import { useAutoCrashDetection, useSafety } from '../context/SafetyContext'
import { watchSpeed, watchHeading, requestHeadingPermission } from '../lib/location'
import { useBikes } from '../context/BikeContext'
import { createDistanceMeter, loadRide, storeRide, clearRide } from '../lib/odometer'

const MAX_GAUGE = 160 // km/h — sweep maxes out here, matches typical bike dashboards

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const headingLabel = (deg) => CARDINALS[Math.round(deg / 45) % 8]

export default function Speedometer() {
  const navigate = useNavigate()
  const { activeBike, addGpsRide } = useBikes()
  const tapSos = useSosTap()
  const { state: safety } = useSafety()
  useAutoCrashDetection()
  // `speed` is the raw target value from GPS; `displaySpeed` is what's
  // actually rendered, animated smoothly toward `speed` every frame so the
  // needle/number feel instantly responsive instead of snapping in
  // whenever a new (infrequent) GPS fix arrives.
  const [speed, setSpeed] = useState(0)
  const [displaySpeed, setDisplaySpeed] = useState(0)
  const [maxSpeed, setMaxSpeed] = useState(0)
  const [accuracy, setAccuracy] = useState(null)
  const [error, setError] = useState('')
  const [tracking, setTracking] = useState(false)
  const [lastFixAt, setLastFixAt] = useState(null)
  const [fixAgeMs, setFixAgeMs] = useState(null)

  const [heading, setHeading] = useState(null)
  const [displayHeading, setDisplayHeading] = useState(0)
  const [headingBlocked, setHeadingBlocked] = useState(false)

  const [rideKm, setRideKm] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [savingRide, setSavingRide] = useState(false)
  const [rideError, setRideError] = useState('')
  const bikeRef = useRef(activeBike)
  const meterRef = useRef(null)
  const rideStartRef = useRef(Date.now())
  const savingRef = useRef(false)

  const stopRef = useRef(null)
  const stopHeadingRef = useRef(null)
  const rafRef = useRef(null)
  const speedRef = useRef(0)
  const headingRef = useRef(null)

  useEffect(() => { speedRef.current = speed }, [speed])
  useEffect(() => { headingRef.current = heading }, [heading])

  // Distance for this ride. Restarts if the bike changes under us.
  useEffect(() => { bikeRef.current = activeBike }, [activeBike])
  useEffect(() => {
    if (!activeBike) return
    const ride = loadRide(activeBike)
    meterRef.current = createDistanceMeter(ride?.km || 0)
    rideStartRef.current = ride?.startedAt || Date.now()
    setRideKm(ride?.km || 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBike?.id])

  // GPS speed
  useEffect(() => {
    let cancelled = false
    setTracking(true)
    watchSpeed(
      (fix) => {
        if (cancelled) return
        setSpeed(fix.speedKmh)
        setAccuracy(fix.accuracy)
        setMaxSpeed((prev) => Math.max(prev, fix.speedKmh))
        setError('')
        const meter = meterRef.current
        if (meter && !savingRef.current) {
          const before = meter.km
          if (meter.add(fix) !== before) {
            setRideKm(meter.km)
            storeRide(bikeRef.current, { km: meter.km, startedAt: rideStartRef.current })
          }
        }
      },
      (err) => { if (!cancelled) setError(err.message || 'Lost GPS signal.') }
    )
      .then((stop) => { if (cancelled) stop(); else stopRef.current = stop }) // left before GPS started
      .catch(() => { if (!cancelled) setError('Location is off or not allowed.') })

    return () => { cancelled = true; stopRef.current?.(); setTracking(false) }
  }, [])

  // Compass heading
  useEffect(() => {
    let cancelled = false
    const start = async () => {
      const allowed = await requestHeadingPermission()
      if (cancelled) return
      if (!allowed) { setHeadingBlocked(true); return }
      stopHeadingRef.current = watchHeading((deg) => { if (!cancelled) setHeading(deg) })
    }
    start()
    return () => { cancelled = true; stopHeadingRef.current?.() }
  }, [])

  // Smooth animation loop: eases displaySpeed/displayHeading toward the
  // latest raw readings every frame (~60fps) instead of only updating on
  // each GPS fix, which is what made the gauge feel sluggish before.
  useEffect(() => {
    const tick = () => {
      setDisplaySpeed((prev) => {
        const target = speedRef.current
        const diff = target - prev
        if (Math.abs(diff) < 0.05) return target
        // Big jumps (a real speed change just arrived from GPS) close
        // fast so the number doesn't visibly crawl toward the real
        // reading; small jumps ease gently so single-fix noise doesn't
        // make the needle twitch.
        const factor = Math.abs(diff) > 6 ? 0.55 : 0.25
        return prev + diff * factor
      })
      setDisplayHeading((prev) => {
        const target = headingRef.current
        if (target == null) return prev
        let diff = target - prev
        if (diff > 180) diff -= 360
        if (diff < -180) diff += 360
        if (Math.abs(diff) < 0.3) return target
        return (prev + diff * 0.3 + 360) % 360
      })
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [])

  const enableCompass = async () => {
    const allowed = await requestHeadingPermission()
    setHeadingBlocked(!allowed)
    if (!allowed) return
    stopHeadingRef.current?.()
    stopHeadingRef.current = watchHeading((deg) => setHeading(deg))
  }

  const resetMax = () => setMaxSpeed(0)

  const rideDistance = Math.round(rideKm * 10) / 10
  const hasRide = rideDistance >= 0.1

  const endRide = () => {
    clearRide()
    meterRef.current = createDistanceMeter()
    rideStartRef.current = Date.now()
    setRideKm(0)
  }

  const saveRide = async () => {
    setRideError('')
    setSavingRide(true)
    savingRef.current = true
    const { error } = await addGpsRide(activeBike.id, {
      distanceKm: rideDistance,
      durationMin: Math.max(1, Math.round((Date.now() - rideStartRef.current) / 60000)),
    })
    savingRef.current = false
    setSavingRide(false)
    if (error) { setRideError("Couldn't save the ride. Check your connection and try again."); return false }
    endRide()
    return true
  }

  const goBack = () => (hasRide ? setLeaving(true) : navigate(-1))
  const saveAndLeave = async () => { if (await saveRide()) navigate(-1) }
  const discardAndLeave = () => { endRide(); navigate(-1) }

  const pct = Math.min(displaySpeed / MAX_GAUGE, 1)
  const sweepDeg = pct * 270 // gauge sweeps 270° (like a real dashboard dial)

  return (
    <div className="min-h-dvh bg-ground text-fg">
      <div className="max-w-lg mx-auto min-h-dvh flex flex-col safe-bottom">
        <div className="bar safe-top shrink-0"><div className="h-14 flex items-center pl-1 pr-4">
          <button onClick={goBack} aria-label="Back" className="tap w-11 h-11 flex items-center justify-center"><ChevronLeftIcon size={24} /></button>
          <h1 className="flex-1 text-xl font-display font-semibold">Speedometer</h1>
          <button onClick={tapSos} aria-label="SOS: text my emergency contacts" className="tap h-11 px-4 rounded-lg bg-red-600 text-white font-semibold">SOS</button>
        </div></div>

        <div className="flex-1 flex flex-col items-center justify-center px-4">
          <p role="status" className={`text-[15px] mb-3 ${error ? 'text-alert' : 'text-muted'}`}>
            {error || (tracking ? `GPS on${accuracy ? `, accurate to ${accuracy.toFixed(0)} m` : ''}` : 'Starting GPS…')}
          </p>

          <Gauge speed={displaySpeed} sweepDeg={sweepDeg} max={MAX_GAUGE} />

          {!error && speed === 0 && tracking && <p className="text-sm text-muted">Speed shows once you're moving</p>}
        </div>

        <div className="px-4 pt-4 flex flex-col gap-3 shrink-0">
          <div className="grid grid-cols-3 text-center">
            <Reading value={rideDistance.toFixed(1)} label="km this ride" />
            <button onClick={resetMax} aria-label={`Top speed ${maxSpeed.toFixed(0)} km/h. Reset`} className="tap"><Reading value={maxSpeed.toFixed(0)} label="reset top speed" /></button>
            {headingBlocked
              ? <button onClick={enableCompass} className="tap text-link font-medium">Turn on compass</button>
              : <Reading value={heading == null ? '–' : headingLabel(displayHeading)} label={heading == null ? 'no compass' : `${Math.round(displayHeading) % 360}° heading`} />}
          </div>

          {activeBike && (
            <div className="card p-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <Odometer km={Number(activeBike.odometer_km || 0) + rideDistance} />
                  <p className="text-sm text-muted mt-2">{activeBike.name}, km by GPS</p>
                </div>
                {hasRide && (
                  <button onClick={saveRide} disabled={savingRide} className="btn-primary w-auto px-4">
                    {savingRide ? 'Saving…' : `Add ${rideDistance.toFixed(1)} km`}
                  </button>
                )}
              </div>
              {rideError && !leaving && <p role="alert" className="text-sm text-alert mt-3">{rideError}</p>}
              <p className="text-sm text-muted mt-3">Keep this screen open while you ride. It's an estimate until your next fuel fill or odometer update.</p>
            </div>
          )}
          {safety.guard && <button onClick={() => navigate('/safety')} className="tap text-sm font-medium text-muted py-1">Crash detection is on</button>}
        </div>
      </div>

      {leaving && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 px-6 pb-8 sm:pb-0" onClick={() => setLeaving(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="leave-ride-title" className="w-full max-w-sm bg-panel text-fg rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
            <h2 id="leave-ride-title" className="text-lg font-display font-semibold mb-1.5">Add this ride to your odometer?</h2>
            <p className="text-muted text-sm mb-6">You rode {rideDistance.toFixed(1)} km with this screen open.</p>
            {rideError && <p role="alert" className="text-sm text-alert mb-4">{rideError}</p>}
            <button onClick={saveAndLeave} disabled={savingRide} className="btn-primary">{savingRide ? 'Saving…' : `Add ${rideDistance.toFixed(1)} km`}</button>
            <button onClick={discardAndLeave} disabled={savingRide} className="tap w-full py-3 mt-2 font-semibold text-muted">Don't add it</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Gauge({ speed, sweepDeg, max }) {
  const r = 120
  const cx = 140
  const cy = 140
  const startAngle = -225 // dial starts at bottom-left
  const totalSweep = 270

  const polarToXY = (angleDeg, radius = r) => {
    const rad = (angleDeg * Math.PI) / 180
    return [cx + radius * Math.cos(rad), cy + radius * Math.sin(rad)]
  }
  const arcPath = (fromDeg, toDeg) => {
    const [x1, y1] = polarToXY(fromDeg)
    const [x2, y2] = polarToXY(toDeg)
    const large = toDeg - fromDeg > 180 ? 1 : 0
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`
  }

  const ticks = Array.from({ length: 9 }, (_, i) => {
    const val = Math.round((max / 8) * i)
    const angle = startAngle + (totalSweep * i) / 8
    const [x, y] = polarToXY(angle, r - 22) // inside the arc, so it never covers a number
    return { val, x, y }
  })

  return (
    <svg viewBox="0 0 280 236" className="w-full max-w-[22rem]" role="img" aria-label={`${speed.toFixed(0)} km/h`}>
      <path d={arcPath(startAngle, startAngle + totalSweep)} fill="none" stroke="rgb(var(--line))" strokeWidth="10" />
      <path d={arcPath(startAngle, startAngle + sweepDeg)} fill="none" stroke="rgb(var(--accent))" strokeWidth="10" />
      {ticks.map((t, i) => (
        <text key={i} x={t.x} y={t.y} fill="rgb(var(--muted))" fontSize="12" fontWeight="500" textAnchor="middle" dominantBaseline="middle">{t.val}</text>
      ))}
      <text x={cx} y={cy + 18} textAnchor="middle" fontSize="84" fontWeight="600" fill="rgb(var(--fg))" className="font-display tabular-nums">{speed.toFixed(0)}</text>
      <text x={cx} y={cy + 46} textAnchor="middle" fontSize="16" fill="rgb(var(--muted))">km/h</text>
    </svg>
  )
}

function Reading({ value, label }) {
  return (
    <span className="block">
      <span className="block font-display font-semibold text-3xl leading-none tabular-nums">{value}</span>
      <span className="block text-sm text-muted mt-1">{label}</span>
    </span>
  )
}
