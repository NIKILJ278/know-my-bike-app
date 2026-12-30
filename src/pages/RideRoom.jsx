import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useAutoCrashDetection } from '../context/SafetyContext'
import { useRide } from '../hooks/useRides'
import { useLiveRide } from '../context/LiveRideContext'
import { useRidePositions } from '../hooks/useRidePositions'
import { useRideCall } from '../hooks/useRideCall'
import { SosHeaderButton, useSosTap } from '../components/SosButton.jsx'
import RideMap from '../components/RideMap.jsx'
import RideExpenses from '../components/RideExpenses.jsx'
import AddStopModal from '../components/modals/AddStopModal.jsx'
import InviteMemberModal from '../components/modals/InviteMemberModal.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import ReportSheet from '../components/ReportSheet.jsx'
import { navigateToStops } from '../lib/location'
import { computeStandings, formatKm, nextStop, BEHIND_KM, STALE_MS } from '../lib/rideStandings'
import { openExternal } from '../lib/platform'
import BikeLogo from '../components/BikeLogo.jsx'
import { WarningIcon } from '../components/icons/Icon.jsx'

const STATUS_LABEL = { invited: 'Invited', joined: 'Joined', declined: 'Declined' }

const RIDER_COLOR = { me: '#3B82F6', ok: '#16A34A', behind: '#DC2626', stale: '#6B7280' }

function agoLabel(ms) {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'under a minute ago'
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`
}

export default function RideRoom() {
  const { id } = useParams()
  return <Room key={id} id={id} /> // answering a call can switch straight from one ride to another
}

function Room({ id }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, profile } = useAuth()
  const { ride, members, stops, myMembership, loading, error, inviteByPhoneOrCode, respondToInvite, addStop, removeStop, setStatus } = useRide(id)
  const username = profile?.username || user?.email?.split('@')[0] || 'Rider'
  const hasJoined = myMembership?.status === 'joined'
  const call = useRideCall(hasJoined ? id : null, user?.id, username)
  const [actionError, setActionError] = useState('')

  const live = useLiveRide()
  const sharingHere = live.rideId === id
  // While sharing, the app-wide provider already follows this ride.
  const viewed = useRidePositions(sharingHere ? null : id, 'page')
  const positions = sharingHere ? live.positions : viewed.positions
  const [now, setNow] = useState(() => Date.now())
  const [startingShare, setStartingShare] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])

  const axisRef = useRef(null)
  const riders = useMemo(() => {
    const list = Object.values(positions).filter((p) => members.some((m) => m.user_id === p.userId && m.status === 'joined'))
    const at = Math.max(now, ...list.map((p) => p.seenAt))
    const isStale = (p) => at - p.seenAt >= STALE_MS
    const { ordered, leaderId, gaps, axis } = computeStandings(list.filter((p) => !isStale(p)), stops, axisRef.current)
    axisRef.current = axis
    return list.map((p) => {
      const stale = isStale(p)
      const gap = gaps[p.userId]
      const isMe = p.userId === user.id
      const isBehind = !stale && (gap >= BEHIND_KM || (sharingHere && live.behind.has(p.userId)))
      let place = ''
      if (stale) place = `Last seen ${agoLabel(at - p.seenAt)}`
      else if (list.length > 1 && p.userId === leaderId) place = ordered ? 'In front' : 'With the group'
      else if (list.length > 1 && gap != null) place = `${formatKm(gap)} ${ordered ? 'behind' : 'from the group'}`
      const speed = !stale && p.speedKmh != null ? `${Math.round(p.speedKmh)} km/h` : ''
      return {
        ...p,
        stale,
        isBehind,
        name: isMe ? 'You' : members.find((m) => m.user_id === p.userId)?.username || 'Rider',
        color: stale ? RIDER_COLOR.stale : isBehind ? RIDER_COLOR.behind : isMe ? RIDER_COLOR.me : RIDER_COLOR.ok,
        detail: [place, speed].filter(Boolean).join(' · ') || 'Live now',
      }
    })
  }, [positions, members, stops, now, user?.id, sharingHere, live.behind])

  useAutoCrashDetection(ride?.status === 'active' && hasJoined)

  const [showInvite, setShowInvite] = useState(false)
  const [showAddStop, setShowAddStop] = useState(false)
  const [pendingPin, setPendingPin] = useState(null)
  const [removeConfirm, setRemoveConfirm] = useState(null)
  const [reporting, setReporting] = useState(null) // the member being reported

  useEffect(() => {
    if (location.state?.autoJoin && !loading) {
      if (hasJoined) call.joinCall()
      navigate(location.pathname, { replace: true, state: {} })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.autoJoin, loading, hasJoined])

  const tapSos = useSosTap()

  const topRow = (
    <div className="self-stretch flex items-center justify-between mb-10">
      <button onClick={() => navigate('/rides')} className="tap h-11 pr-4 text-sm font-semibold text-ink/50 dark:text-white/50 flex items-center gap-1">
        <BackIcon /> Rides
      </button>
      <SosHeaderButton />
    </div>
  )

  if (loading) {
    return (
      <div className="px-4 page-top flex flex-col items-center text-center">
        {topRow}
        <div className="w-10 h-10 rounded-full border-2 border-ink/20 dark:border-white/20 border-t-amber animate-spin mb-4" />
        <p className="text-ink/50 dark:text-white/50">Loading ride…</p>
      </div>
    )
  }

  if (!ride) {
    return (
      <div className="px-4 page-top flex flex-col items-center text-center">
        {topRow}
        <div className="w-16 h-16 rounded-full bg-surface-muted dark:bg-surface-darkmuted flex items-center justify-center mb-4"><WarningIcon size={26} className="text-ink/50 dark:text-white/50" /></div>
        <p className="font-bold text-lg mb-1">Couldn't load this ride</p>
        <p className="text-ink/50 dark:text-white/50 mb-1 max-w-xs">
          {error?.message || 'It may have been removed, or you may not have access to it.'}
        </p>
        {error?.code && <p className="text-xs text-ink/30 dark:text-white/30 mb-6">Error code: {error.code}</p>}
        <button onClick={() => navigate('/rides')} className="btn-primary w-auto px-6 mt-4">Back to Rides</button>
      </div>
    )
  }

  const isHost = ride.host_id === user.id
  const joinedMembers = members.filter((m) => m.status === 'joined')

  const handleMapClick = (lat, lng) => {
    if (!hasJoined) return
    setPendingPin({ lat, lng })
    setShowAddStop(true)
  }

  const respond = async (accept) => {
    const { error: respondError } = await respondToInvite(accept)
    if (respondError) return setActionError('Could not send your answer. Check your connection and try again.')
    setActionError('')
    if (!accept) navigate('/rides', { replace: true })
  }

  // Leaving also ends access to the ride. The host can invite again.
  const leaveRide = async () => {
    setReporting(null)
    if (call.inCall) call.leaveCall()
    if (sharingHere) await live.stopSharing()
    await respond(false)
  }

  const confirmRemoveStop = async () => {
    const { error: removeError } = await removeStop(removeConfirm.id)
    setActionError(removeError ? 'Could not remove that stop. Check your connection and try again.' : '')
    setRemoveConfirm(null)
  }

  const handleNavigate = async () => {
    const url = navigateToStops(stops)
    if (!url) return
    await openExternal(url)
  }

  const startRideIfNeeded = async () => {
    if (ride.status !== 'planning') return {}
    return setStatus('active')
  }

  const startSharing = async () => {
    setStartingShare(true)
    const { error: startError } = await startRideIfNeeded()
    if (startError) live.setError('Could not start the ride. Check your connection and try again.')
    else await live.startSharing(ride)
    setStartingShare(false)
  }

  const endRide = async () => {
    setConfirmEnd(false)
    const { error: endError } = await setStatus('ended')
    if (endError) live.setError('Could not end the ride. Check your connection and try again.')
    else if (sharingHere) await live.stopSharing()
  }

  const me = riders.find((r) => r.userId === user.id && !r.stale)
  const upNext = me ? nextStop(me, stops) : null

  const handleConnect = async () => {
    await startRideIfNeeded()
    const ok = await call.joinCall()
    if (ok) call.ringEveryone()
  }

  return (
    <div className="px-4 page-top pb-6">
      <div className="flex items-center justify-between mb-1">
        <button onClick={() => navigate('/rides')} className="tap h-11 pr-4 text-sm font-semibold text-ink/50 dark:text-white/50 flex items-center gap-1">
          <BackIcon /> Rides
        </button>
        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${ride.status === 'active' ? 'bg-pastel-green text-green-900' : ride.status === 'ended' ? 'bg-surface-muted dark:bg-surface-darkmuted text-ink/50 dark:text-white/50' : 'bg-pastel-blue text-blue-900'}`}>
          {ride.status}
        </span>
      </div>
      <h1 className="text-2xl font-display font-extrabold mb-1">{ride.name}</h1>
      <p className="text-ink/50 dark:text-white/50 mb-4">{joinedMembers.length} rider{joinedMembers.length === 1 ? '' : 's'} joined</p>

      {actionError && <p role="alert" className="text-sm text-red-500 mb-4">{actionError}</p>}

      {myMembership?.status === 'invited' && (
          <div className="card p-4 mb-4 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold">You're invited to this ride</p>
            <div className="flex gap-2 shrink-0">
              <button onClick={() => respond(false)} className="tap text-sm font-semibold text-ink/50 dark:text-white/50 px-3 py-1.5">Decline</button>
              <button onClick={() => respond(true)} className="tap text-sm font-semibold bg-amber text-ink px-4 py-1.5 rounded-full">Accept</button>
            </div>
          </div>
        )}

      {/* Map + stops */}
      <section className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-bold">Route</h3>
          {hasJoined && <button onClick={() => { setPendingPin(null); setShowAddStop(true) }} className="text-sm font-semibold text-amber-dark dark:text-amber">+ Add stop</button>}
        </div>
        <RideMap stops={stops} riders={riders} onMapClick={handleMapClick} autoLocate />
        <p className="text-xs text-ink/50 dark:text-white/50 mt-2">Tap the map to drop a pin, or use Add stop to search.</p>

        {stops.length > 0 && (
          <div className="flex flex-col mt-3">
            {stops.map((s, i) => (
              <div key={s.id} className="flex items-center gap-3 py-2.5 border-b border-black/5 dark:border-white/10 last:border-0">
                <span className="w-6 h-6 rounded-full bg-surface-muted dark:bg-surface-darkmuted flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
                <p className="flex-1 text-sm font-medium truncate">{s.label}</p>
                {hasJoined && (
                  <button onClick={() => setRemoveConfirm(s)} aria-label="Remove stop" className="tap text-ink/30 dark:text-white/30 shrink-0">
                    <TrashIcon />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {stops.length > 0 && (
          <button
            onClick={handleNavigate}
            className="tap w-full mt-3 bg-ink dark:bg-white text-white dark:text-ink font-semibold rounded-2xl py-3 flex items-center justify-center gap-2"
          >
            <NavigateIcon /> Navigate {stops.length > 1 ? `through ${stops.length} stops` : 'to this stop'}
          </button>
        )}

      </section>

      {/* Live location */}
      {hasJoined && ride.status !== 'ended' && (
        <section className="mb-6">
          <div className="card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{sharingHere ? 'Sharing your live location' : 'Live location'}</p>
                <p className="text-xs text-ink/60 dark:text-white/60 mt-0.5">
                  {sharingHere
                    ? `You get an alert if someone falls ${BEHIND_KM} km behind.`
                    : 'Only riders who joined this ride can see you. Your location is shared even when the app is closed or not in use, until you stop or the ride ends.'}
                </p>
              </div>
              <button
                onClick={() => (sharingHere ? live.stopSharing() : startSharing())}
                disabled={startingShare}
                className={`tap shrink-0 font-semibold text-sm px-4 py-2.5 rounded-full disabled:opacity-60 ${sharingHere ? 'border border-black/15 dark:border-white/20' : 'bg-amber text-ink'}`}
              >
                {sharingHere ? 'Stop' : startingShare ? 'Starting…' : 'Share'}
              </button>
            </div>
            {!sharingHere && live.rideId && (
              <p className="text-xs text-ink/60 dark:text-white/60 mt-2">You're sharing on “{live.rideName}” now. Sharing here will switch to this ride.</p>
            )}
            {upNext && (
              <p className="text-sm mt-3 pt-3 border-t border-black/5 dark:border-white/10">
                Next stop: <span className="font-semibold">{upNext.stop.label}</span>, {formatKm(upNext.km)} in a straight line
              </p>
            )}
            {live.error && <p role="status" className="text-sm text-red-600 dark:text-red-400 mt-3">{live.error}</p>}
          </div>
          {isHost && ride.status === 'active' && (
            <button onClick={() => setConfirmEnd(true)} className="tap text-sm font-semibold text-red-600 dark:text-red-400 mt-3 px-1 py-1">End ride for everyone</button>
          )}
        </section>
      )}

      {/* Members */}
      <section className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-bold">Members</h3>
          {isHost && <button onClick={() => setShowInvite(true)} className="text-sm font-semibold text-amber-dark dark:text-amber">+ Invite</button>}
        </div>
        <div className="card px-4 divide-y divide-black/5 dark:divide-white/10">
          {members.map((m) => {
            const isMe = m.user_id === user.id
            const rider = riders.find((r) => r.userId === m.user_id)
            const inCallNow = call.peers.some((p) => p.userId === m.user_id) || (isMe && call.inCall)
            return (
              <div key={m.id} className="py-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-ink dark:bg-white text-white dark:text-ink flex items-center justify-center font-bold text-sm shrink-0">
                  {(m.username || '?')[0]?.toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{isMe ? `${m.username || 'You'} (You)` : m.username}</p>
                  <p className="text-xs text-ink/50 dark:text-white/50">{STATUS_LABEL[m.status]}{inCallNow ? ' · On call' : ''}</p>
                  {rider && (
                    <p className={`text-xs font-semibold mt-0.5 ${rider.isBehind ? 'text-red-600 dark:text-red-400' : rider.stale ? 'text-ink/50 dark:text-white/50' : 'text-green-700 dark:text-green-400'}`}>{rider.detail}</p>
                  )}
                </div>
                {inCallNow && <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />}
                {!isMe && (
                  <button onClick={() => setReporting(m)} aria-label={`Report ${m.username || 'this rider'}`} className="tap text-xs font-semibold text-ink/50 dark:text-white/50 py-2 pl-2 shrink-0">Report</button>
                )}
              </div>
            )
          })}
        </div>

      </section>

      {(hasJoined || isHost) && <RideExpenses rideId={ride.id} userId={user.id} riders={joinedMembers} />}

      {call.micError && (
        <div className="card p-4 mb-4 border border-red-500/30">
          <p className="text-sm font-semibold text-red-500">Microphone access needed</p>
          <p className="text-xs text-ink/50 dark:text-white/50 mt-1">{call.micError} Enable microphone permission for Know My Bike in your phone's app settings, then try again.</p>
        </div>
      )}

      {call.callError && <p role="alert" className="text-sm text-red-500 mb-4">{call.callError}</p>}

      {/* SOS and call bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 bg-bg-light/95 dark:bg-bg-dark/95 backdrop-blur border-t border-black/5 dark:border-white/10">
      <div className="max-w-lg mx-auto flex gap-2 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <button onClick={tapSos} aria-label="SOS: text my emergency contacts" className={`tap h-[68px] rounded-2xl bg-red-600 text-white font-display font-extrabold ${hasJoined ? 'w-[68px] shrink-0' : 'flex-1 text-lg'}`}>
          SOS
        </button>
        {hasJoined && <div className="flex-1 min-w-0 h-[68px] bg-ink dark:bg-white text-white dark:text-ink rounded-2xl px-4 max-[359px]:px-3 flex items-center justify-between gap-2">
          {call.inCall ? (
            <>
              <div className="min-w-0">
                <p className="font-semibold">On call</p>
                <p className="text-xs opacity-60 truncate">{call.peers.length} other rider{call.peers.length === 1 ? '' : 's'} connected</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={call.toggleMute} className="tap w-11 h-11 rounded-full bg-white/15 flex items-center justify-center">
                  {call.muted ? <MicOffIcon /> : <MicIcon />}
                </button>
                <button onClick={call.leaveCall} className="tap w-11 h-11 rounded-full bg-red-500 text-white flex items-center justify-center">
                  <PhoneOffIcon />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <p className="font-semibold leading-tight">Let's Connect</p>
                <p className="text-xs opacity-60 truncate max-[359px]:hidden">Rings every rider</p>
              </div>
              <button onClick={handleConnect} disabled={call.connecting} className="tap shrink-0 bg-amber text-ink font-semibold px-4 py-2.5 rounded-full flex items-center gap-2 disabled:opacity-60">
                <span className="max-[359px]:hidden"><PhoneIcon /></span> {call.connecting ? 'Connecting…' : 'Connect'}
              </button>
            </>
          )}
        </div>}
      </div>
      </div>

      {/* Incoming ring, if it happens while already on this screen */}
      {call.incomingRing && !call.inCall && (
        <IncomingCallCard name={call.incomingRing.fromName} onAccept={call.joinCall} onDecline={call.dismissRing} />
      )}

      {showInvite && (
        <InviteMemberModal onClose={() => setShowInvite(false)} onInvite={inviteByPhoneOrCode} />
      )}
      {showAddStop && (
        <AddStopModal onClose={() => { setShowAddStop(false); setPendingPin(null) }} onAdd={addStop} presetCoords={pendingPin} />
      )}
      {reporting && (
        <ReportSheet
          title={`Report ${reporting.username || 'this rider'}`}
          subtitle="They won't be told."
          report={{ kind: 'rider', subject_user: reporting.user_id, ride_id: ride.id }}
          onClose={() => setReporting(null)}
        >
          {!isHost && (
            <button onClick={leaveRide} className="tap w-full rounded-2xl py-3.5 mb-3 font-semibold border border-black/10 dark:border-white/15">Leave this ride</button>
          )}
        </ReportSheet>
      )}
      {confirmEnd && (
        <ConfirmDialog
          title="End this ride?"
          message="Location sharing stops for everyone and live positions are deleted. Stops and members stay."
          confirmLabel="End ride"
          onCancel={() => setConfirmEnd(false)}
          onConfirm={endRide}
        />
      )}
      {removeConfirm && (
        <ConfirmDialog
          title="Remove this stop?"
          message={removeConfirm.label}
          onCancel={() => setRemoveConfirm(null)}
          onConfirm={confirmRemoveStop}
        />
      )}
    </div>
  )
}

function IncomingCallCard({ name, onAccept, onDecline }) {
  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex flex-col items-center justify-center gap-6 px-8">
      <div className="w-24 h-24 rounded-full bg-amber flex items-center justify-center animate-pulse"><BikeLogo size={38} className="text-ink" /></div>
      <div className="text-center">
        <p className="text-white text-xl font-display font-extrabold">{name || 'A rider'} is calling the group</p>
        <p className="text-white/60 text-sm mt-1">Ride walkie-talkie</p>
      </div>
      <div className="flex gap-6">
        <button onClick={onDecline} className="tap w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center">
          <PhoneOffIcon />
        </button>
        <button onClick={onAccept} className="tap w-16 h-16 rounded-full bg-green-500 text-white flex items-center justify-center">
          <PhoneIcon />
        </button>
      </div>
    </div>
  )
}

function BackIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg> }
function NavigateIcon() { return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 11 18-8-8 18-2-8-8-2z" /></svg> }
function TrashIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16z" /></svg> }
function MicIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 19v3" /></svg> }
function MicOffIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 1l22 22M9 9v3a3 3 0 0 0 4.6 2.5M15 5.5V5a3 3 0 0 0-5.8-1.1" /><path d="M5 10a7 7 0 0 0 10.6 6M12 19v3" /></svg> }
function PhoneIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .3 2 .7 2.9a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.9.4 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z" /></svg> }
function PhoneOffIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.7 5.2A16 16 0 0 1 12 4a2 2 0 0 1 2 1.7c.1 1 .3 2 .7 2.9a2 2 0 0 1-.4 2.1l-1.2 1.2c.4.7.9 1.4 1.5 2M14.5 14.5a16 16 0 0 0 3.5 2.4c.9.4 1.9.6 2.9.7a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2 19.7 19.7 0 0 1-7.1-2.1M1 1l22 22" /></svg> }
