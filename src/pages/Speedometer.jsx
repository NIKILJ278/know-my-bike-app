import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
    <div className="min-h-screen bg-ink text-white">
      <div className="min-h-screen max-w-lg mx-auto flex flex-col px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)]">
        <div className="flex items-center justify-between">
          <button onClick={goBack} aria-label="Back" className="tap w-11 h-11 rounded-full bg-white/10 flex items-center justify-center">
            <BackIcon />
          </button>
          <h1 className="text-lg font-display font-extrabold">Speedometer</h1>
          <span className="w-11" />
        </div>

        <div className="flex-1 flex flex-col justify-evenly gap-4 py-3">
          <div className="flex flex-col items-center">
            <Gauge speed={displaySpeed} sweepDeg={sweepDeg} max={MAX_GAUGE} />
            <p className="-mt-3 flex items-center gap-2 text-sm font-semibold text-white/60">
              <span className={`w-2 h-2 rounded-full ${error ? 'bg-red-400' : tracking ? 'bg-emerald-400 animate-pulse' : 'bg-white/20'}`} />
              {error ? 'GPS unavailable' : tracking ? 'GPS live' : 'Starting GPS…'}
            </p>
            {error && <p role="alert" className="text-sm text-red-400 mt-2 text-center">{error}</p>}
            {!error && speed === 0 && tracking && (
              <p className="text-xs text-white/50 mt-1 text-center">Speed shows once you start moving outdoors.</p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Reading value={rideDistance.toFixed(1)} unit="km" label="This ride" />
            <button onClick={resetMax} aria-label={`Top speed ${maxSpeed.toFixed(0)} km/h. Tap to reset`} className="tap">
              <Reading value={maxSpeed.toFixed(0)} unit="km/h" label="Top speed" action="Reset" />
            </button>
            <Reading value={accuracy ? `±${accuracy.toFixed(0)}` : '—'} unit={accuracy ? 'm' : ''} label="GPS accuracy" />
          </div>

          <div className="rounded-2xl bg-white/[0.06] p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              {activeBike ? (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white/60 truncate">Live odometer, {activeBike.name}</p>
                  <p className="text-2xl font-display font-extrabold tabular-nums whitespace-nowrap">
                    ≈ {(Number(activeBike.odometer_km || 0) + rideDistance).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km
                  </p>
                </div>
              ) : <p className="font-semibold">Compass</p>}
              {headingBlocked ? (
                <button onClick={enableCompass} className="chip shrink-0 border-white/15 text-white/70">Enable compass</button>
              ) : (
                <Compass heading={displayHeading} rawHeading={heading} />
              )}
            </div>
            {activeBike && hasRide && (
              <button onClick={saveRide} disabled={savingRide} className="btn-primary mt-3">
                {savingRide ? 'Saving…' : `Add ${rideDistance.toFixed(1)} km to odometer`}
              </button>
            )}
            {rideError && !leaving && <p role="alert" className="text-sm text-red-400 mt-3">{rideError}</p>}
            {activeBike && <p className="text-xs text-white/50 mt-2">Keep this screen open while you ride. GPS distance is an estimate.</p>}
          </div>
        </div>

        <div className="sticky bottom-0 bg-ink pt-2 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {safety.guard && (
            <button onClick={() => navigate('/safety')} className="w-full text-center text-sm font-semibold text-white/70 pb-2.5">Crash detection is on</button>
          )}
          <button onClick={tapSos} aria-label="SOS: text my emergency contacts" className="tap w-full rounded-2xl bg-red-600 font-display font-extrabold text-xl py-4">
            SOS
          </button>
        </div>
      </div>

      {leaving && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 px-4 pb-8 sm:pb-0" onClick={() => setLeaving(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="leave-ride-title" className="w-full max-w-sm bg-surface-dark rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
            <h2 id="leave-ride-title" className="text-lg font-display font-extrabold mb-1.5">Add this ride to your odometer?</h2>
            <p className="text-white/70 text-sm mb-6">You rode {rideDistance.toFixed(1)} km with this screen open.</p>
            {rideError && <p role="alert" className="text-sm text-red-400 mb-4">{rideError}</p>}
            <button onClick={saveAndLeave} disabled={savingRide} className="btn-primary">{savingRide ? 'Saving…' : `Add ${rideDistance.toFixed(1)} km`}</button>
            <button onClick={discardAndLeave} disabled={savingRide} className="tap w-full py-3 mt-2 font-semibold text-white/70">Don't add it</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Reading({ value, unit, label, action }) {
  return (
    <div className="h-full rounded-2xl bg-white/[0.06] px-2 py-3 text-center">
      <p className="text-2xl font-display font-extrabold tabular-nums whitespace-nowrap">
        {value}{unit && <span className="text-sm font-semibold text-white/60"> {unit}</span>}
      </p>
      <p className="text-xs font-semibold text-white/60 mt-0.5">{label}</p>
      {action && <p className="text-xs font-semibold text-amber mt-0.5">{action}</p>}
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
    const [x, y] = polarToXY(angle, r - 23)
    return { val, x, y }
  })

  return (
    <svg className="w-full max-w-[330px]" viewBox="8 8 264 226">
      <path d={arcPath(startAngle, startAngle + totalSweep)} fill="none" stroke="#ffffff1a" strokeWidth="14" strokeLinecap="round" />
      <path d={arcPath(startAngle, startAngle + sweepDeg)} fill="none" stroke="#F2A93B" strokeWidth="14" strokeLinecap="round" />
      {ticks.map((t, i) => (
        <text key={i} x={t.x} y={t.y} fill="#ffffff80" fontSize="12" fontWeight="700" textAnchor="middle" dominantBaseline="middle">{t.val}</text>
      ))}
      <text x={cx} y={cy + 14} textAnchor="middle" fontSize="80" fontWeight="800" fill="#ffffff" fontFamily="inherit">{speed.toFixed(0)}</text>
      <text x={cx} y={cy + 40} textAnchor="middle" fontSize="15" fontWeight="600" fill="#ffffff88">km/h</text>
    </svg>
  )
}

function Compass({ heading, rawHeading }) {
  const size = 76
  const c = size / 2
  const r = c - 5

  if (rawHeading == null) {
    return (
      <div className="shrink-0 flex flex-col items-center gap-1 opacity-50">
        <div style={{ width: size, height: size }} className="rounded-full border-2 border-white/20 flex items-center justify-center">
          <CompassIcon />
        </div>
        <p className="text-xs font-semibold">Compass…</p>
      </div>
    )
  }

  return (
    <div className="shrink-0 flex flex-col items-center gap-1">
      <div style={{ width: size, height: size }} className="relative rounded-full border-2 border-white/15 bg-white/5">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
          {['N', 'E', 'S', 'W'].map((label, i) => {
            const angle = i * 90
            const rad = (angle * Math.PI) / 180
            const x = c + (r - 5) * Math.sin(rad)
            const y = c - (r - 5) * Math.cos(rad)
            return (
              <text key={label} x={x} y={y} fill={label === 'N' ? '#F2A93B' : '#ffffff55'} fontSize="10" fontWeight="800" textAnchor="middle" dominantBaseline="middle">
                {label}
              </text>
            )
          })}
          {/* Needle rotates opposite to heading so it always points toward true North */}
          <g transform={`rotate(${-heading} ${c} ${c})`}>
            <path d={`M ${c} ${c - r + 12} L ${c - 4} ${c} L ${c} ${c - 4} L ${c + 4} ${c} Z`} fill="#F2A93B" />
            <path d={`M ${c} ${c + r - 12} L ${c - 4} ${c} L ${c} ${c + 4} L ${c + 4} ${c} Z`} fill="#ffffff55" />
          </g>
          <circle cx={c} cy={c} r="2.5" fill="#ffffff" />
        </svg>
      </div>
      <p className="text-sm font-display font-bold text-white/85">{Math.round(heading)}° {headingLabel(heading)}</p>
    </div>
  )
}

function CompassIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-white/40">
      <circle cx="12" cy="12" r="9" />
      <path d="m14.5 9.5-2 5-2.5-2.5z" />
    </svg>
  )
}

function BackIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
}
