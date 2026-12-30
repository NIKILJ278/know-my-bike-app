import { supabase } from './supabaseClient'

// Public, free STUN servers — enough to discover a device's public
// address for most home/mobile networks. There is intentionally no TURN
// server here (a relay for the minority of very restrictive networks
// where direct peer-to-peer audio can't punch through), since a reliable
// TURN server is a paid service. On networks that need one, that
// specific peer's audio simply won't connect — everything else in the
// app is unaffected.
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]

const JOIN_TIMEOUT_MS = 12000
const RING_MS = 45000
const RECONNECT_AFTER_MS = 4000

const closing = new Map() // topic -> promise that settles once the old channel is gone

/**
 * A mesh group call for a single ride: every joined participant holds a
 * direct RTCPeerConnection to every other joined participant, with
 * Supabase Realtime Presence + Broadcast standing in for a signaling
 * server (no backend of our own needed).
 *
 * The channel is private: the database only lets in riders who joined the
 * ride (see the realtime.messages policies in supabase/migrations).
 *
 * Get one with acquireRideCall(), which shares a single call per ride
 * between the ride screen and the app-wide ring overlay.
 */
function createRideCall(rideId, userId, initialName) {
  const listeners = {}
  const emit = (evt, data) => { (listeners[evt] || []).forEach((fn) => fn(data)) }
  const on = (evt, fn) => { (listeners[evt] = listeners[evt] || []).push(fn); return () => { listeners[evt] = listeners[evt].filter((f) => f !== fn) } }

  let username = initialName
  let channel = null
  let opening = null
  let destroyed = false
  let localStream = null
  let inCall = false
  let ringTimer = null
  let ringing = false
  const peers = new Map() // userId -> peer entry, see openPeer()

  const topic = `ride-call:${rideId}`

  async function open() {
    await closing.get(topic)
    // Private channels are checked against the signed-in rider.
    await supabase.realtime.setAuth()
    if (destroyed) throw new Error('Call closed')
    channel = supabase.channel(topic, { config: { private: true, presence: { key: userId }, broadcast: { self: false } } })

    channel.on('broadcast', { event: 'ring' }, ({ payload }) => {
      if (payload.from === userId || inCall) return
      emit('ring', payload)
      clearTimeout(ringTimer)
      ringTimer = setTimeout(() => emit('ring-cancel'), RING_MS)
    })
    channel.on('broadcast', { event: 'ring-cancel' }, ({ payload }) => {
      clearTimeout(ringTimer)
      emit('ring-cancel', payload)
    })
    channel.on('broadcast', { event: 'signal' }, ({ payload }) => {
      if (payload.to !== userId || !inCall) return
      handleSignal(payload).catch(() => restart(payload.from))
    })
    channel.on('presence', { event: 'sync' }, () => {
      const list = inCallList()
      emit('peers-changed', list)
      if (inCall) reconcilePeers(list)
    })

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not reach the ride call.')), JOIN_TIMEOUT_MS)
      channel.subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        clearTimeout(timer)
        resolve()
        // Also runs after the connection drops and comes back.
        if (inCall) channel.track({ userId, username, inCall: true })
      })
    })
  }

  // After a failure the channel keeps retrying by itself, so only a call
  // that never got a channel starts again from scratch.
  function ready() {
    if (channel?.state === 'joined') return Promise.resolve()
    if (!opening) {
      opening = open().catch((err) => {
        opening = null
        closeChannel()
        throw err
      })
    }
    return opening
  }

  function closeChannel() {
    if (!channel) return
    const old = channel
    channel = null
    const done = supabase.removeChannel(old).catch(() => {}).then(() => { if (closing.get(topic) === done) closing.delete(topic) })
    closing.set(topic, done)
  }

  function inCallList() {
    const everyone = Object.values(channel?.presenceState() || {}).flat()
    const byId = new Map(everyone.filter((p) => p.inCall && p.userId !== userId).map((p) => [p.userId, p]))
    return [...byId.values()]
  }

  function reconcilePeers(list) {
    const liveIds = new Set(list.map((p) => p.userId))
    for (const id of peers.keys()) if (!liveIds.has(id)) closePeer(id)
    // Connect to anyone new. The lower id always makes the offer, so both
    // sides never race to send one at once.
    list.forEach((p) => {
      if (peers.has(p.userId)) return
      openPeer(p.userId)
      if (userId < p.userId) sendOffer(p.userId)
    })
  }

  function closePeer(id) {
    const entry = peers.get(id)
    if (!entry) return
    peers.delete(id)
    clearTimeout(entry.retry)
    entry.pc.close()
    entry.audioEl.srcObject = null
  }

  function openPeer(peerId) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const audioEl = document.createElement('audio')
    audioEl.autoplay = true
    // `id` names this connection, so messages from one that has since been
    // replaced (the rider left and rejoined) can be told apart.
    const entry = { pc, audioEl, id: crypto.randomUUID(), remoteId: null, waiting: [], retry: null }
    peers.set(peerId, entry)

    localStream?.getTracks().forEach((t) => pc.addTrack(t, localStream))
    pc.ontrack = (e) => { audioEl.srcObject = e.streams[0]; audioEl.play().catch(() => {}) }
    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal(peerId, entry, { kind: 'candidate', candidate: e.candidate })
    }
    pc.onconnectionstatechange = () => {
      emit('peer-state', { peerId, state: pc.connectionState })
      clearTimeout(entry.retry)
      // Riding through a dead zone drops the link. Keep trying until it is back.
      if (['disconnected', 'failed'].includes(pc.connectionState)) {
        const again = () => { restart(peerId); entry.retry = setTimeout(again, RECONNECT_AFTER_MS * 2) }
        entry.retry = setTimeout(again, RECONNECT_AFTER_MS)
      }
    }
    return entry
  }

  function restart(peerId) {
    const entry = peers.get(peerId)
    if (!entry || !inCall) return
    if (userId < peerId) sendOffer(peerId, true).catch(() => {})
    else sendSignal(peerId, entry, { kind: 'restart' })
  }

  async function sendOffer(peerId, iceRestart = false) {
    const entry = peers.get(peerId)
    if (!entry) return
    await entry.pc.setLocalDescription(await entry.pc.createOffer({ iceRestart }))
    sendSignal(peerId, entry, { kind: 'offer', sdp: entry.pc.localDescription })
  }

  function sendSignal(to, entry, data) {
    if (channel?.state !== 'joined') return
    channel.send({ type: 'broadcast', event: 'signal', payload: { to, from: userId, id: entry.id, ...data } })
  }

  async function handleSignal(payload) {
    const { from, id, kind } = payload
    let entry = peers.get(from)
    if (kind === 'restart') {
      if (entry && userId < from) await sendOffer(from, true)
      return
    }
    if (kind === 'offer' && entry?.remoteId && entry.remoteId !== id) {
      closePeer(from)
      entry = null
    }
    if (!entry) {
      if (kind === 'answer') return
      entry = openPeer(from)
    }
    const { pc } = entry
    if (kind === 'candidate') {
      // Often arrives before the offer it belongs to; hold it until then.
      if (entry.remoteId !== id || !pc.remoteDescription) entry.waiting.push({ id, candidate: payload.candidate })
      else await pc.addIceCandidate(payload.candidate).catch(() => {})
      return
    }
    if (kind === 'answer' && pc.signalingState !== 'have-local-offer') return
    entry.remoteId = id
    await pc.setRemoteDescription(payload.sdp)
    const held = entry.waiting.filter((w) => w.id === id)
    entry.waiting = []
    for (const { candidate } of held) await pc.addIceCandidate(candidate).catch(() => {})
    if (kind === 'offer') {
      await pc.setLocalDescription(await pc.createAnswer())
      sendSignal(from, entry, { kind: 'answer', sdp: pc.localDescription })
    }
  }

  const api = {
    on,
    setUsername(name) { username = name },
    async join() {
      if (inCall) return true
      try {
        await ready()
      } catch {
        emit('call-error', 'Could not connect to the ride call. Check your connection and try again.')
        return false
      }
      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      } catch (err) {
        emit('mic-error', err)
        return false
      }
      // The rider may have left the screen while the permission prompt was up.
      if (destroyed || !channel) { stream.getTracks().forEach((t) => t.stop()); return false }
      localStream = stream
      inCall = true
      await channel.track({ userId, username, inCall: true })
      reconcilePeers(inCallList())
      return true
    },
    async ring() {
      await ready()
      ringing = true
      channel.send({ type: 'broadcast', event: 'ring', payload: { from: userId, fromName: username } })
    },
    toggleMute(muted) {
      localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted })
    },
    leave() {
      if (!inCall) return
      // Hanging up before anyone answers stops the other phones ringing.
      if (ringing && peers.size === 0 && channel?.state === 'joined') {
        channel.send({ type: 'broadcast', event: 'ring-cancel', payload: { from: userId } })
      }
      ringing = false
      inCall = false
      for (const id of [...peers.keys()]) closePeer(id)
      localStream?.getTracks().forEach((t) => t.stop())
      localStream = null
      channel?.untrack()
    },
    destroy() {
      api.leave()
      destroyed = true
      clearTimeout(ringTimer)
      closeChannel()
    },
  }

  // Connect straight away, without the mic, so a ring can be heard.
  ready().catch(() => {})
  return api
}

const shared = new Map() // `${userId}:${rideId}` -> { call, users, timer }

/**
 * One call per ride for the whole app. Two channels with the same name on
 * one phone would shut each other down. Call release() when done with it.
 */
export function acquireRideCall(rideId, userId, username) {
  const key = `${userId}:${rideId}`
  let entry = shared.get(key)
  if (!entry) {
    entry = { call: createRideCall(rideId, userId, username), users: 0, timer: null }
    shared.set(key, entry)
  }
  clearTimeout(entry.timer)
  entry.users += 1
  let released = false
  return {
    call: entry.call,
    release() {
      if (released) return
      released = true
      entry.users -= 1
      if (entry.users > 0) return
      // A short wait, because React often lets go and takes hold again.
      entry.timer = setTimeout(() => { shared.delete(key); entry.call.destroy() }, 300)
    },
  }
}
