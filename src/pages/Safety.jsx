import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { useSafety } from '../context/SafetyContext'
import { useSosTap } from '../components/SosButton.jsx'
import PermissionNote from '../components/PermissionNote.jsx'
import { MAX_CONTACTS, RideSafety, SENSITIVITY, cleanPhone, samePhone } from '../lib/safety'

const IPHONE_TEXT = {
  ready: 'SOS texts your contacts by itself. Messages also opens as a backup, with the text ready. Crash detection is only on Android.',
  ask: 'Your iPhone can text your contacts by itself during an SOS. Allow it once for each contact. Until then, Messages opens with the text ready and you tap Send.',
  unavailable: "Automatic texts aren't available on this iPhone. They need iOS 18.2 or later, and an app signed with Apple's Critical Messaging permission. SOS opens Messages with the text ready, and you tap Send.",
}

export default function Safety() {
  const navigate = useNavigate()
  const { settings, state, updateSettings } = useSafety()
  const tapSos = useSosTap()
  const [status, setStatus] = useState(null)

  const refreshStatus = useCallback(() => RideSafety.getStatus().then(setStatus).catch(() => {}), [])
  useEffect(() => {
    refreshStatus()
    // Coming back from the phone's settings may have changed a permission.
    document.addEventListener('visibilitychange', refreshStatus)
    return () => document.removeEventListener('visibilitychange', refreshStatus)
  }, [refreshStatus])

  // Explains what is needed before Android asks. Resolves to the new status, or
  // to the current one if the rider says "Not now".
  const [asking, setAsking] = useState(null) // resolves the open explanation
  const prepare = () => {
    const allowed = status.location && status.call && status.notifications && (status.sms || !status.autoSms)
    if (!status.native || allowed) return RideSafety.prepare()
    return new Promise((resolve) => setAsking(() => resolve))
  }
  const answer = async (agreed) => {
    setAsking(null)
    asking(agreed ? await RideSafety.prepare().catch(() => status) : status)
  }

  if (!settings || !status) return null
  const { contacts } = settings

  return (
    <div className="px-4 page-top pb-4">
      <button onClick={() => navigate(-1)} className="text-sm font-semibold text-ink/50 dark:text-white/50 mb-2">Back</button>
      <h1 className="text-2xl font-display font-extrabold">SOS and crash detection</h1>
      <p className="text-ink/50 dark:text-white/50 mb-6">
        Texts your location to people you trust. Works without mobile data, as long as there is phone signal.
      </p>

      {!status.native && (
        <p className="card p-4 mb-6 text-sm">
          {Capacitor.getPlatform() === 'ios'
            ? IPHONE_TEXT[status.iphoneText?.state] || IPHONE_TEXT.unavailable
            : "You're using the website. SOS here opens your messages app with the text ready to send. Automatic texts and crash detection need the Android app."}
        </p>
      )}

      {status.native && !status.autoSms && (
        <div className="card p-4 mb-6 text-sm">
          <p>SOS opens your messages app with your location ready, and you tap Send. This version doesn't text by itself or detect crashes.</p>
        </div>
      )}

      <Contacts
        contacts={contacts}
        onChange={async (next) => {
          const added = next.length > contacts.length
          await updateSettings({ contacts: next })
          // Ask now, once, so that an SOS never has to.
          if (added && Capacitor.isNativePlatform()) setStatus(await prepare())
          else refreshStatus()
        }}
      />
      {status.iphoneText?.state === 'ask' && contacts.length > 0 && (
        <button onClick={() => prepare().then(setStatus)} className="btn-primary mb-8">Allow automatic texts</button>
      )}
      {status.native && contacts.length > 0 && (
        <AutoCall on={settings.autoCall} status={status} name={contacts[0].name} prepare={prepare} onStatus={setStatus} onChange={(autoCall) => updateSettings({ autoCall })} />
      )}
      {status.autoSms && contacts.length > 0 && <TextPermission status={status} prepare={prepare} onStatus={setStatus} contacts={contacts} />}
      {status.autoSms && <CrashDetection settings={settings} status={status} guard={state.guard} prepare={prepare} onStatus={setStatus} onChange={updateSettings} />}

      <section className="mb-8">
        <h2 className="font-display font-bold text-lg mb-1">Group rides</h2>
        <Toggle
          label="Alert my ride group"
          hint="Riders in your active group rides see your SOS, location and phone number if they have the app open."
          on={settings.alertRides}
          onChange={(alertRides) => updateSettings({ alertRides })}
        />
      </section>

      {contacts.length > 0 && (
        <button onClick={tapSos} className="tap w-full rounded-2xl bg-red-600 text-white font-semibold py-3.5 mb-4">Start SOS</button>
      )}
      <p className="text-xs text-ink/50 dark:text-white/50">
        SOS and crash detection can fail, for example with no signal, an empty battery, or a crash the phone doesn't notice. Don't rely on them alone. Your operator's normal SMS charges apply.
      </p>
      {asking && <PermissionNote autoSms={status.autoSms} onAgree={() => answer(true)} onClose={() => answer(false)} />}
    </div>
  )
}

function Contacts({ contacts, onChange }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const clean = cleanPhone(phone)
    if (!name.trim()) return setError('Enter a name.')
    if (!clean) return setError('Enter a full phone number, for example +91 98765 43210.')
    if (contacts.some((c) => samePhone(c.phone, clean))) return setError('This number is already in your list.')
    await onChange([...contacts, { name: name.trim(), phone: clean }])
    setName(''); setPhone(''); setError(''); setAdding(false)
  }

  const open = adding || contacts.length === 0
  return (
    <section className="mb-8">
      <h2 className="font-display font-bold text-lg mb-3">Emergency contacts</h2>
      {contacts.length > 0 && (
        <ul className="card px-4 divide-y divide-black/5 dark:divide-white/10 mb-3">
          {contacts.map((c, i) => (
            <li key={c.phone} className="py-3 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{c.name}</p>
                <p className="text-sm text-ink/50 dark:text-white/50">{c.phone}{i === 0 && contacts.length > 1 ? ', called first' : ''}</p>
              </div>
              {i > 0 && (
                <button onClick={() => onChange([c, ...contacts.filter((x) => x.phone !== c.phone)])} aria-label={`Call ${c.name} first`} className="tap text-sm font-semibold text-amber-dark dark:text-amber">
                  Call first
                </button>
              )}
              <button onClick={() => onChange(contacts.filter((x) => x.phone !== c.phone))} aria-label={`Remove ${c.name}`} className="tap text-sm font-semibold text-red-600 dark:text-red-400">
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input className="input" aria-label="Contact name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          <input className="input" aria-label="Contact phone number" placeholder="+91 98765 43210" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button className="btn-primary">Save contact</button>
          {contacts.length > 0 && <button type="button" onClick={() => { setAdding(false); setError('') }} className="tap text-sm font-semibold py-1">Cancel</button>}
        </form>
      ) : contacts.length < MAX_CONTACTS ? (
        <button onClick={() => setAdding(true)} className="tap text-sm font-semibold text-amber-dark dark:text-amber">Add another contact</button>
      ) : (
        <p className="text-sm text-ink/50 dark:text-white/50">You can have up to {MAX_CONTACTS} contacts.</p>
      )}
      <p className="text-xs text-ink/50 dark:text-white/50 mt-3">Contacts are saved only on this phone. Add them again if you change phones or reinstall the app.</p>
    </section>
  )
}

function AutoCall({ on, status, name, prepare, onStatus, onChange }) {
  const missing = [on && !status.call && 'phone calls', !status.location && 'precise location'].filter(Boolean).join(' and ')
  return (
    <section className="mb-8">
      <h2 className="font-display font-bold text-lg mb-1">Phone call</h2>
      <Toggle
        label={`Call ${name} automatically`}
        hint="After the message, SOS rings your first contact on speaker, without another tap. It can't call 112 by itself, but the button is on the SOS screen."
        on={on}
        onChange={onChange}
      />
      {missing && (
        <div className="card p-4 mt-1">
          <p className="text-sm">SOS needs permission for {missing}. If nothing happens when you tap Allow, turn it on in the app's settings.</p>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <button onClick={() => RideSafety.openAppSettings()} className="tap rounded-2xl border border-black/10 dark:border-white/15 font-medium">App settings</button>
            <button onClick={() => prepare().then(onStatus)} className="btn-primary">Allow</button>
          </div>
        </div>
      )}
    </section>
  )
}

function TextPermission({ status, prepare, onStatus, contacts }) {
  const [asked, setAsked] = useState(false)
  const [results, setResults] = useState(null) // phone -> status
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const listener = RideSafety.addListener('test', ({ phone, status: s }) => setResults((prev) => ({ ...prev, [phone]: s })))
    return () => { Promise.resolve(listener).then((l) => l.remove()) }
  }, [])

  if (!status.telephony) {
    return <p className="card p-4 mb-8 text-sm">This device can't send texts. SOS will open your messages app instead.</p>
  }

  if (!status.sms || !status.location) {
    const missing = [!status.sms && 'SMS', !status.location && 'precise location'].filter(Boolean).join(' and ')
    return (
      <section className="card p-4 mb-8">
        <p className="font-semibold">Allow {missing}</p>
        <p className="text-sm text-ink/50 dark:text-white/50 mt-1">
          SMS lets the app text your contacts by itself. Location goes in that text. Neither is used for anything else here.
        </p>
        <button onClick={async () => { onStatus(await prepare()); setAsked(true) }} className="btn-primary mt-3">Allow</button>
        {asked && (
          <div className="text-sm mt-4">
            <p className="font-semibold">Still blocked?</p>
            <ol className="list-decimal pl-5 mt-1 space-y-1 text-ink/50 dark:text-white/50">
              <li>Open the app's settings below.</li>
              <li>If there is a three-dot menu at the top, tap it and choose "Allow restricted settings".</li>
              <li>Open Permissions, then allow SMS and precise Location.</li>
            </ol>
            <button onClick={() => RideSafety.openAppSettings()} className="tap font-semibold text-amber-dark dark:text-amber mt-3">Open app settings</button>
          </div>
        )}
      </section>
    )
  }

  const sendTest = async () => {
    setConfirming(false); setError(''); setResults({})
    try { await RideSafety.sendTest() } catch (e) { setError(e.message) }
  }
  return (
    <section className="mb-8">
      {confirming ? (
        <div className="card p-4">
          <p className="text-sm">Send a text marked as a test to {contacts.map((c) => c.name).join(', ')}?</p>
          <div className="flex gap-5 mt-3">
            <button onClick={sendTest} className="tap text-sm font-semibold text-amber-dark dark:text-amber">Send test</button>
            <button onClick={() => setConfirming(false)} className="tap text-sm font-semibold">Cancel</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} className="btn-dark">Send a test text</button>
      )}
      {results && contacts.map((c) => (
        <p key={c.phone} className="text-sm mt-2 flex justify-between">
          <span>{c.name}</span>
          <span>{{ sent: 'Sent', failed: 'Not sent' }[results[c.phone]] || 'Sending…'}</span>
        </p>
      ))}
      {error && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{error}</p>}
    </section>
  )
}

function CrashDetection({ settings, status, guard, prepare, onStatus, onChange }) {
  const [error, setError] = useState('')

  const toggle = async (on) => {
    setError('')
    try {
      if (!on) { await RideSafety.stopGuard(); return }
      if (!settings.contacts.length) return setError('Add an emergency contact first.')
      if (!status.motionSensor) return setError("This phone has no motion sensor, so it can't detect a crash.")
      const next = await prepare()
      onStatus(next)
      if (!next.sms || !next.location) return setError('Allow SMS and precise location above first.')
      if (!next.notifications) setError('Allow notifications too, so you can cancel a false alarm from the lock screen.')
      await onChange({ crashDetection: true })
      await RideSafety.startGuard()
    } catch (e) { setError(e.message) }
  }

  const pick = async (sensitivity) => {
    await onChange({ sensitivity })
    if (guard) await RideSafety.startGuard().catch(() => {})
  }

  return (
    <section className="mb-8">
      <h2 className="font-display font-bold text-lg mb-1">Crash detection</h2>
      <Toggle
        label={guard ? 'On for this ride' : 'Turn on for this ride'}
        hint={`After a hard impact and a sudden stop, an alarm sounds for ${settings.crashCountdownSec} seconds. If you don't cancel, your contacts are texted.`}
        on={guard}
        onChange={toggle}
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}
      {settings.crashDetection && (
        <Toggle
          label="Turn on automatically"
          hint="When you open the Speedometer or an active group ride. It stays on until you turn it off, and uses GPS the whole time."
          on={settings.autoStart}
          onChange={(autoStart) => onChange({ autoStart })}
        />
      )}
      <p className="text-sm font-semibold mt-3 mb-2">Sensitivity</p>
      <div className="flex gap-2" role="radiogroup" aria-label="Sensitivity">
        {Object.entries(SENSITIVITY).map(([key, s]) => (
          <button
            key={key}
            role="radio"
            aria-checked={settings.sensitivity === key}
            onClick={() => pick(key)}
            className={`chip ${settings.sensitivity === key ? 'bg-ink text-white border-ink dark:bg-white dark:text-ink dark:border-white' : 'border-black/10 dark:border-white/15'}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink/50 dark:text-white/50 mt-2">{SENSITIVITY[settings.sensitivity]?.hint}</p>
    </section>
  )
}

function Toggle({ label, hint, on, onChange }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full text-left flex items-start gap-4 py-3">
      <span className="flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-ink/50 dark:text-white/50 mt-0.5">{hint}</span>
      </span>
      <span aria-hidden="true" className={`mt-1 w-12 h-7 rounded-full p-1 shrink-0 transition-colors ${on ? 'bg-green-600' : 'bg-black/20 dark:bg-white/25'}`}>
        <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  )
}
