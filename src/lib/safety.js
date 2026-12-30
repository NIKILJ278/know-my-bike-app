import { Capacitor, registerPlugin, WebPlugin } from '@capacitor/core'

// SOS and crash detection. On Android the work is done by our own plugin in
// plugins/ride-safety, so it carries on with the screen off and without
// internet. A browser can't send a text or watch for a crash, so there
// SafetyWeb below only runs the countdown and then hands over to the phone's
// messages app. An iPhone does the same, and also sends the text by itself
// when Apple's Critical Messaging is available (see CriticalText).

export const MAX_CONTACTS = 5
export const SOS_COUNTDOWN_SEC = 3

export const SENSITIVITY = {
  low: { label: 'Low', impactG: 6, hint: 'Only very hard impacts. Fewest false alarms on broken roads.' },
  normal: { label: 'Normal', impactG: 4, hint: 'Best for most riders.' },
  high: { label: 'High', impactG: 3, hint: 'Catches lighter crashes, with more false alarms.' },
}

const IDLE = { phase: 'idle', reason: 'manual', sosId: '', deadline: 0, guard: false, safeSent: false, willText: false, willCall: false, callStatus: '', message: '', recipients: [] }

const DEFAULTS = {
  contacts: [], // [{ name, phone }]
  sensitivity: 'normal',
  crashCountdownSec: 30,
  autoStart: true, // turn crash detection on with the Speedometer and group rides
  crashDetection: false, // the rider has set crash detection up
  alertRides: true,
  autoCall: true, // Android rings the first contact after the texts
}

export function mapsLink(lat, lng) {
  return `https://maps.google.com/?q=${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`
}

export function smsLink(phones, body) {
  // iPhones have their own way to name several people.
  if (Capacitor.getPlatform() === 'ios') {
    return `sms:/open?addresses=${phones.map(encodeURIComponent).join(',')}&body=${encodeURIComponent(body)}`
  }
  return `sms:${phones.join(',')}?body=${encodeURIComponent(body)}`
}

/** Returns a dialable number, or null if it can't be one. */
export function cleanPhone(input) {
  const phone = String(input || '').replace(/[\s().-]/g, '')
  return /^\+?\d{10,15}$/.test(phone) ? phone : null
}

/** Two ways of writing one number (+91 98…, 098…) end in the same 10 digits. */
export const samePhone = (a, b) => a.slice(-10) === b.slice(-10)

/** One tap away: WhatsApp has no way for an app to send by itself. */
export function whatsappLink(phone, body) {
  let digits = phone.replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length === 10) digits = `91${digits}` // saved without a country code
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
}

// plugins/ride-safety/ios. Apple only lets it send while the app is in the
// background, so it waits for the messages app, which SOS opens as a backup.
const CriticalText = registerPlugin('CriticalText')
const isIOS = () => Capacitor.getPlatform() === 'ios'

class SafetyWeb extends WebPlugin {
  state = { ...IDLE }
  config = {}
  timer = null

  set(patch) {
    this.state = { ...this.state, ...patch }
    this.notifyListeners('state', this.state)
  }

  async configure(config) { this.config = config }
  async clear() { this.config = {} }
  async getState() { return this.state }
  async getStatus() {
    const phones = (this.config.contacts || []).map((c) => c.phone)
    const iphoneText = isIOS() ? await CriticalText.getStatus({ phones }).catch(() => null) : null
    return { iphoneText, native: false, autoSms: false, call: false, telephony: false, sms: false, location: false, notifications: false, motionSensor: false }
  }
  async prepare() {
    if (isIOS()) await CriticalText.requestApproval({ phones: (this.config.contacts || []).map((c) => c.phone) }).catch(() => {})
    return this.getStatus()
  }
  async startGuard() { throw this.unavailable('Crash detection needs the Android app.') }
  async stopGuard() {}
  async sendTest() { throw this.unavailable('Texts can only be sent from the Android app.') }
  async openAppSettings() {}

  async startSos({ seconds }) {
    if (this.state.phase === 'countdown' || this.state.phase === 'sending') return
    this.set({
      ...IDLE,
      phase: 'countdown',
      sosId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      deadline: Date.now() + seconds * 1000,
      location: undefined,
      recipients: (this.config.contacts || []).map((c) => ({ ...c, status: 'sending' })),
    })
    this.timer = setTimeout(() => this.sendNow(), seconds * 1000)
    if (isIOS()) this.getStatus().then(({ iphoneText }) => this.set({ willText: iphoneText?.state === 'ready' })).catch(() => {})
  }

  async cancelSos() {
    if (this.state.phase !== 'countdown') return
    clearTimeout(this.timer)
    this.set({ phase: 'idle' })
  }

  async sendNow() {
    if (this.state.phase !== 'countdown') return
    clearTimeout(this.timer)
    this.set({ phase: 'sending' })
    const { sosId } = this.state
    const location = await new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null)
      navigator.geolocation.getCurrentPosition(
        ({ coords, timestamp }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      )
    })
    if (this.state.sosId !== sosId || this.state.phase !== 'sending') return
    const where = location
      ? `Location (within ${Math.max(1, Math.round(location.accuracy))} m): ${mapsLink(location.lat, location.lng)}`
      : 'Location not available. Please call.'
    const message = `SOS! ${this.config.riderName || 'A rider'} needs help. ${where} Sent by Know My Bike.`
    if (isIOS()) await this.textFromBackground(message, sosId).catch(() => {})
    this.set({
      phase: 'manual',
      location: location || undefined,
      message,
      recipients: this.state.recipients.map((r) => ({ ...r, status: 'failed' })),
    })
  }

  /** Queues the iPhone's own texts, and marks each contact as they go out. */
  async textFromBackground(message, sosId) {
    this.texted ||= await CriticalText.addListener('sent', ({ id, phone }) => {
      if (id !== this.state.sosId || this.state.phase !== 'manual') return
      const recipients = this.state.recipients.map((r) => (r.phone === phone ? { ...r, status: 'sent' } : r))
      this.set({ recipients, phase: recipients.every((r) => r.status === 'sent') ? 'sent' : 'manual' })
    })
    await CriticalText.sendFromBackground({ id: sosId, message, phones: this.state.recipients.map((r) => r.phone) })
  }

  async sendSafe() { this.set({ phase: 'sent', safeSent: true }) }
  async dismiss() { this.set({ phase: 'idle' }) }
}

// One shared instance. Given a function, Capacitor can build several at once
// when the first calls overlap, and they would not see each other's state.
const fallback = new SafetyWeb()
export const RideSafety = registerPlugin('RideSafety', { web: fallback, ios: fallback })

// ---- Settings, kept on this phone so they work with no internet ----

const keyFor = (userId) => `kmb-safety:${userId}`

export function loadSettings(userId) {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(keyFor(userId)) || '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(userId, settings) {
  localStorage.setItem(keyFor(userId), JSON.stringify(settings))
}

export function toNativeConfig(settings, riderName) {
  return {
    riderName,
    contacts: settings.contacts,
    impactG: (SENSITIVITY[settings.sensitivity] || SENSITIVITY.normal).impactG,
    crashCountdownSec: settings.crashCountdownSec,
    autoCall: settings.autoCall,
  }
}

export { IDLE as IDLE_STATE }
