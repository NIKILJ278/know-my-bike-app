import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useAuth } from '../context/AuthContext'
import { useSafety } from '../context/SafetyContext'
import { useRideSos } from '../hooks/useRideSos'
import { RideSafety, mapsLink, smsLink, whatsappLink } from '../lib/safety'
import { CheckCircleIcon, WarningIcon } from './icons/Icon.jsx'

/** Full-screen SOS states, above everything else in the app. */
export default function SosOverlay() {
  const { user, profile } = useAuth()
  const { state, settings, riderName } = useSafety()
  const { alerts, closeAlert, rideCount } = useRideSos({
    user, riderName, phone: profile?.phone, state, enabled: Boolean(settings?.alertRides),
  })

  if (state.phase === 'countdown') return <Countdown state={state} />
  if (state.phase !== 'idle') return <Progress state={state} rideCount={settings?.alertRides ? rideCount : 0} />
  if (alerts.length) return <GroupAlert alert={alerts[0]} onClose={() => closeAlert(alerts[0].id)} />
  return null
}

function Screen({ tone = 'bg-red-700', children }) {
  return (
    <div role="alertdialog" aria-modal="true" className={`fixed inset-0 z-[100] ${tone} text-white overflow-y-auto`}>
      <div className="min-h-full max-w-lg mx-auto px-6 py-12 flex flex-col">{children}</div>
    </div>
  )
}

const bigButton = 'tap w-full rounded-2xl font-semibold text-center py-4 text-lg'

function Countdown({ state }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(timer)
  }, [])
  const left = Math.max(0, Math.ceil((state.deadline - now) / 1000))
  const crash = state.reason === 'crash'
  const names = state.recipients.map((r) => r.name).join(', ')

  return (
    <Screen>
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <h1 className="text-3xl font-extrabold">{crash ? 'Are you OK?' : 'Sending SOS'}</h1>
        <p className="text-white/80 mt-2 max-w-xs">
          {crash ? 'It looks like you crashed. ' : ''}
          {names ? `${state.willText ? `Your location is texted to ${names}` : `A message to ${names} opens`}${state.willCall ? `, then ${state.recipients[0].name} is called` : ''}` : 'No emergency contacts are saved.'}
        </p>
        <p className="font-display font-extrabold tabular-nums my-6" style={{ fontSize: 112, lineHeight: 1 }} aria-live="polite">{left}</p>
      </div>
      <button onClick={() => RideSafety.cancelSos()} className={`${bigButton} bg-white text-red-700 py-7 text-2xl`}>
        {crash ? "I'm OK, cancel" : 'Cancel'}
      </button>
      <button onClick={() => RideSafety.sendNow()} className={`${bigButton} bg-white/15 mt-3`}>Send now</button>
    </Screen>
  )
}

const TITLES = {
  sending: 'Texting your contacts',
  sent: 'SOS sent',
  failed: 'Texts could not be sent',
  manual: 'Send the text yourself',
}
const DETAILS = {
  sending: 'If there is no signal, the app keeps trying for about 10 minutes.',
  sent: 'Stay where you are if it is safe. Keep your phone on so people can call you.',
  failed: 'Open your messages app to send it, or call for help.',
  manual: 'The message is ready in your messages app. Tap Send there.',
}
const STATUS = { sending: 'Sending…', sent: 'Sent', failed: 'Not sent' }

let openedFor = '' // the SOS whose message was opened, so it only happens once

function Progress({ state, rideCount }) {
  const { phase, recipients, location, safeSent } = state
  const unsent = recipients.filter((r) => r.status === 'failed')
  const offerManual = !safeSent && unsent.length > 0 && Boolean(state.message)
  const alerted = recipients.some((r) => r.status !== 'failed')
  const first = recipients[0]
  const messages = smsLink(unsent.map((r) => r.phone), state.message)

  // Where the app can't text by itself, at least save the rider a tap.
  useEffect(() => {
    if (phase !== 'manual' || !offerManual || !Capacitor.isNativePlatform() || openedFor === state.sosId) return
    openedFor = state.sosId
    window.location.href = messages
  }, [phase, offerManual, state.sosId, messages])

  return (
    <Screen tone={safeSent ? 'bg-green-800' : 'bg-red-700'}>
      <h1 className="text-3xl font-extrabold">{safeSent ? "Glad you're OK" : TITLES[phase]}</h1>
      <p className="text-white/80 mt-2">
        {safeSent ? 'Anyone who was alerted is being told that you are safe.' : DETAILS[phase]}
      </p>
      {!safeSent && state.willCall && (
        <p role="status" className="mt-3 font-semibold">
          {{ calling: `Calling ${first?.name} on speaker`, failed: `Could not call ${first?.name}. Tap below to call.` }[state.callStatus] || `Calling ${first?.name} next`}
        </p>
      )}

      {!safeSent && (
        <a href="tel:112" className={`${bigButton} bg-white text-red-700 mt-6 block`}>Call 112</a>
      )}
      {!safeSent && first && (
        <a href={`tel:${first.phone}`} className={`${bigButton} bg-white/15 mt-3 block`}>Call {first.name}</a>
      )}
      {offerManual && (
        <a href={messages} className={`${bigButton} bg-white/15 mt-3 block`}>
          Open messages app
        </a>
      )}

      {!safeSent && phase !== 'sending' && state.message && (
        <div className="mt-6">
          <p className="font-semibold">Send it on WhatsApp too</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {recipients.map((r) => (
              <a key={r.phone} href={whatsappLink(r.phone, state.message)} target="_blank" rel="noreferrer" className="tap rounded-full bg-white/15 font-semibold px-5 py-3">{r.name}</a>
            ))}
          </div>
        </div>
      )}

      {phase !== 'manual' && (alerted || !safeSent) && (
        <ul className="mt-6 divide-y divide-white/15">
          {recipients.map((r) => (
            <li key={r.phone} className="py-3 flex items-center justify-between gap-3">
              <span className="font-semibold truncate">{r.name}</span>
              <span className="text-sm text-white/80 shrink-0">{STATUS[r.status]}</span>
            </li>
          ))}
        </ul>
      )}
      {!safeSent && rideCount > 0 && (
        <p className="text-sm text-white/80 mt-3">Riders in your active group ride are alerted too, if they have the app open and internet.</p>
      )}
      {!safeSent && location && (
        <a href={mapsLink(location.lat, location.lng)} target="_blank" rel="noreferrer" className="text-sm underline mt-3">
          See the location that was shared
        </a>
      )}

      <div className="flex-1 min-h-[2rem]" />
      {!safeSent && phase !== 'manual' && phase !== 'failed' && (
        <button onClick={() => RideSafety.sendSafe()} className={`${bigButton} bg-white/15`}>I'm OK now, tell everyone</button>
      )}
      {!safeSent && (phase === 'manual' || phase === 'failed') && rideCount > 0 && (
        <button onClick={() => RideSafety.sendSafe()} className={`${bigButton} bg-white/15`}>I'm OK now, tell my group</button>
      )}
      {phase !== 'sending' && (
        <button onClick={() => RideSafety.dismiss()} className={`${bigButton} mt-3`}>Close</button>
      )}
    </Screen>
  )
}

function GroupAlert({ alert, onClose }) {
  const { location } = alert
  const located = Number.isFinite(Number(location?.lat)) && Number.isFinite(Number(location?.lng)) && location != null
  const phone = String(alert.phone || '').replace(/[^\d+]/g, '')
  const name = alert.name || 'A rider'

  if (alert.safe) {
    return (
      <Screen tone="bg-green-800">
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <CheckCircleIcon size={56} />
          <h1 className="text-3xl font-extrabold mt-5">{name} is OK</h1>
        </div>
        <button onClick={onClose} className={`${bigButton} bg-white text-green-900`}>Close</button>
      </Screen>
    )
  }
  return (
    <Screen>
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <WarningIcon size={56} />
        <h1 className="text-3xl font-extrabold mt-5">{name} needs help</h1>
        <p className="text-white/80 mt-2">
          {alert.reason === 'crash' ? 'Their phone detected a crash.' : 'They pressed SOS.'}
          {located ? '' : ' Their location is not known yet.'}
        </p>
      </div>
      {located && (
        <a href={mapsLink(location.lat, location.lng)} target="_blank" rel="noreferrer" className={`${bigButton} bg-white text-red-700 block`}>
          Show on map
        </a>
      )}
      {phone && <a href={`tel:${phone}`} className={`${bigButton} bg-white/15 mt-3 block`}>Call {name}</a>}
      <button onClick={onClose} className={`${bigButton} mt-3`}>Close</button>
    </Screen>
  )
}
