import { useEffect, useRef, useState } from 'react'
import { acquireRideCall } from '../lib/rideCall'

/** Pass no rideId for someone who hasn't joined the ride: they get no call. */
export function useRideCall(rideId, userId, username) {
  const callRef = useRef(null)
  const [peers, setPeers] = useState([])
  const [inCall, setInCall] = useState(false)
  const [muted, setMuted] = useState(false)
  const [incomingRing, setIncomingRing] = useState(null) // { from, fromName }
  const [micError, setMicError] = useState(null)
  const [callError, setCallError] = useState(null)
  const [connecting, setConnecting] = useState(false)

  useEffect(() => {
    if (!rideId || !userId) return
    const { call, release } = acquireRideCall(rideId, userId, username)
    callRef.current = call

    const off = [
      call.on('peers-changed', setPeers),
      call.on('ring', (payload) => setIncomingRing(payload)),
      call.on('ring-cancel', () => setIncomingRing(null)),
      call.on('mic-error', (err) => setMicError(err?.message || 'Microphone permission was denied.')),
      call.on('call-error', setCallError),
    ]

    return () => {
      off.forEach((fn) => fn())
      call.leave() // the app-wide overlay may keep listening, but not with an open mic
      release()
      callRef.current = null
      setInCall(false)
      setMuted(false)
      setPeers([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideId, userId])

  useEffect(() => { callRef.current?.setUsername(username) }, [username, rideId, userId])

  const joinCall = async () => {
    const call = callRef.current
    if (!call) return false
    setConnecting(true)
    setIncomingRing(null)
    setMicError(null)
    setCallError(null)
    const ok = await call.join()
    setConnecting(false)
    if (ok) setInCall(true)
    return ok
  }

  const ringEveryone = () => callRef.current?.ring().catch(() => setCallError('Could not ring the other riders.'))

  const leaveCall = () => {
    callRef.current?.leave()
    setInCall(false)
    setMuted(false)
  }

  const toggleMute = () => {
    callRef.current?.toggleMute(!muted)
    setMuted(!muted)
  }

  const dismissRing = () => setIncomingRing(null)

  return { peers, inCall, muted, incomingRing, micError, callError, connecting, joinCall, ringEveryone, leaveCall, toggleMute, dismissRing }
}
