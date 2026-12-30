import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useAutoCrashDetection } from '../context/SafetyContext'
import { useRide } from '../hooks/useRides'
import { useLiveRide } from '../context/LiveRideContext'
import { useRidePositions } from '../hooks/useRidePositions'
import { useRideCall } from '../hooks/useRideCall'
import RideMap from '../components/RideMap.jsx'
import RideExpenses from '../components/RideExpenses.jsx'
import AddStopModal from '../components/modals/AddStopModal.jsx'
import InviteMemberModal from '../components/modals/InviteMemberModal.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { navigateToStops } from '../lib/location'
import { computeStandings, formatKm, nextStop, BEHIND_KM, STALE_MS } from '../lib/rideStandings'
import { openExternal } from '../lib/platform'
import BikeLogo from '../components/BikeLogo.jsx'
import Empty from '../components/Empty.jsx'
import SosButton from '../components/SosButton.jsx'
import { BackHeader } from '../components/Header.jsx'
import { TrashIcon } from '../components/icons/Icon.jsx'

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

  useEffect(() => {
    if (location.state?.autoJoin && !loading) {
      if (hasJoined) call.joinCall()
      navigate(location.pathname, { replace: true, state: {} })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.autoJoin, loading, hasJoined])

  if (loading) return <><BackHeader title="Ride" to="/rides" /><p className="text-muted text-center py-16">Loading ride…</p></>

  if (!ride) {
    return (
      <>
        <BackHeader title="Ride" to="/rides" />
        <Empty title="Couldn't load this ride">
          {error?.message || 'It may have been removed, or you may not have access to it.'}{error?.code ? ` Error code: ${error.code}.` : ''}
        </Empty>
      </>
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
    <div className={hasJoined ? 'pb-28' : 'pb-8'}>
      <BackHeader title={ride.name} to="/rides"><SosButton /></BackHeader>

      <RideMap stops={stops} riders={riders} onMapClick={handleMapClick} autoLocate height={300} />

      <div className="px-4 pt-4 flex flex-col gap-6">
        {actionError && <p role="alert" className="text-sm text-alert">{actionError}</p>}

        {myMembership?.status === 'invited' && (
          <div className="card p-4">
            <p className="font-semibold">You're invited to this ride</p>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <button onClick={() => respond(false)} className="tap rounded-lg border border-line py-3 font-medium">Decline</button>
              <button onClick={() => respond(true)} className="btn-primary py-3">Accept</button>
            </div>
          </div>
        )}

        {hasJoined && ride.status !== 'ended' && (
          <section className="list">
            <div className="row">
              <div className="flex-1 min-w-0">
                <p className="font-medium">{sharingHere ? 'Sharing your live location' : 'Live location'}</p>
                <p className="text-sm text-muted">
                  {sharingHere
                    ? `You get an alert if someone falls ${BEHIND_KM} km behind.`
                    : 'Only riders who joined can see you.'}
                </p>
                {!sharingHere && live.rideId && <p className="text-sm text-muted mt-1">You're sharing on “{live.rideName}” now. Sharing here switches to this ride.</p>}
                {live.error && <p role="status" className="text-sm text-alert mt-1">{live.error}</p>}
              </div>
              <button
                onClick={() => (sharingHere ? live.stopSharing() : startSharing())}
                disabled={startingShare}
                className={`tap shrink-0 font-semibold h-11 px-4 rounded-lg disabled:opacity-60 ${sharingHere ? 'border border-line' : 'bg-accent text-onaccent'}`}
              >
                {sharingHere ? 'Stop' : startingShare ? 'Starting…' : 'Share'}
              </button>
            </div>
            {upNext && (
              <div className="row">
                <p className="flex-1 min-w-0"><span className="block font-medium truncate">{upNext.stop.label}</span><span className="block text-sm text-muted">Next stop, in a straight line</span></p>
                <p className="font-display font-semibold text-xl">{formatKm(upNext.km)}</p>
              </div>
            )}
          </section>
        )}

        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="section-title">Riders</h2>
            {isHost && <button onClick={() => setShowInvite(true)} className="tap text-link font-medium py-1">Invite</button>}
          </div>
          <div className="list">
            {members.map((m) => {
              const isMe = m.user_id === user.id
              const rider = riders.find((r) => r.userId === m.user_id)
              const inCallNow = call.peers.some((p) => p.userId === m.user_id) || (isMe && call.inCall)
              return (
                <div key={m.id} className="row">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: rider?.color || 'rgb(var(--line))' }} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{m.username || 'Rider'}{isMe ? ' (you)' : ''}</p>
                    <p className={`text-sm ${rider?.isBehind ? 'text-alert font-medium' : 'text-muted'}`}>{rider ? rider.detail : STATUS_LABEL[m.status]}</p>
                  </div>
                  {inCallNow && <span className="text-sm text-ok font-medium shrink-0">On call</span>}
                </div>
              )
            })}
          </div>
        </section>

        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="section-title">Stops</h2>
            {hasJoined && <button onClick={() => { setPendingPin(null); setShowAddStop(true) }} className="tap text-link font-medium py-1">Add stop</button>}
          </div>
          <div className="list">
            {stops.length === 0 && <p className="row text-muted">{hasJoined ? 'No stops yet. Tap the map to drop one, or search for a place.' : 'No stops yet.'}</p>}
            {stops.map((s, i) => (
              <div key={s.id} className="row">
                <span className="w-5 text-center font-display font-semibold text-muted shrink-0">{i + 1}</span>
                <p className="flex-1 min-w-0 truncate">{s.label}</p>
                {hasJoined && (
                  <button onClick={() => setRemoveConfirm(s)} aria-label={`Remove ${s.label}`} className="tap w-11 h-11 -mr-3 flex items-center justify-center text-muted shrink-0"><TrashIcon /></button>
                )}
              </div>
            ))}
          </div>
          {stops.length > 0 && <button onClick={handleNavigate} className="btn-dark mt-3">Navigate in Google Maps</button>}
        </section>

        {(hasJoined || isHost) && <RideExpenses rideId={ride.id} userId={user.id} riders={joinedMembers} />}

        {hasJoined && isHost && ride.status === 'active' && (
          <button onClick={() => setConfirmEnd(true)} className="tap text-alert font-medium py-2">End ride for everyone</button>
        )}
      </div>

      {hasJoined && (
        <div className="fixed inset-x-0 bottom-0 z-30 bar border-t border-barfg/15">
          <div className="safe-bottom max-w-lg mx-auto px-4 pt-3">
            {call.micError && <p role="alert" className="text-sm text-alert pb-3">{call.micError} Allow the microphone for Know My Bike in your phone's settings, then try again.</p>}
            {call.callError && <p role="alert" className="text-sm text-alert pb-3">{call.callError}</p>}
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold">{call.inCall ? 'On call' : 'Talk to the group'}</p>
                <p className="text-sm text-barfg/75">{call.inCall ? `${call.peers.length} other rider${call.peers.length === 1 ? '' : 's'} connected` : 'Rings every rider who joined'}</p>
              </div>
              {call.inCall ? (
                <>
                  <button onClick={call.toggleMute} aria-label={call.muted ? 'Unmute' : 'Mute'} className="tap w-12 h-12 rounded-full bg-barfg/15 flex items-center justify-center">{call.muted ? <MicOffIcon /> : <MicIcon />}</button>
                  <button onClick={call.leaveCall} aria-label="Leave call" className="tap w-12 h-12 rounded-full bg-red-600 text-white flex items-center justify-center"><PhoneOffIcon /></button>
                </>
              ) : (
                <button onClick={handleConnect} disabled={call.connecting} className="tap bg-accent text-onaccent font-semibold h-12 px-5 rounded-lg flex items-center gap-2 disabled:opacity-60">
                  <PhoneIcon /> {call.connecting ? 'Calling…' : 'Call'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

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
      <div className="w-24 h-24 rounded-full bg-accent flex items-center justify-center "><BikeLogo size={38} className="text-onaccent" /></div>
      <div className="text-center">
        <p className="text-white text-xl font-display font-semibold">{name || 'A rider'} is calling the group</p>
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

function MicIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 19v3" /></svg> }
function MicOffIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 1l22 22M9 9v3a3 3 0 0 0 4.6 2.5M15 5.5V5a3 3 0 0 0-5.8-1.1" /><path d="M5 10a7 7 0 0 0 10.6 6M12 19v3" /></svg> }
function PhoneIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .3 2 .7 2.9a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.9.4 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z" /></svg> }
function PhoneOffIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.7 5.2A16 16 0 0 1 12 4a2 2 0 0 1 2 1.7c.1 1 .3 2 .7 2.9a2 2 0 0 1-.4 2.1l-1.2 1.2c.4.7.9 1.4 1.5 2M14.5 14.5a16 16 0 0 0 3.5 2.4c.9.4 1.9.6 2.9.7a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2 19.7 19.7 0 0 1-7.1-2.1M1 1l22 22" /></svg> }
