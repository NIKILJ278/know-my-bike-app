import Sheet from './Sheet.jsx'

/**
 * Says what SOS and crash detection use, before Android asks for it. Google
 * Play requires this to come before the prompts and to need a clear yes.
 */
export default function PermissionNote({ autoSms, onAgree, onClose }) {
  return (
    <Sheet title="Before you allow this" subtitle="Your phone will ask for these next." onClose={onClose}>
      <dl className="flex flex-col gap-4 mb-5">
        <Item name="Location">
          Know My Bike collects your precise location to put it in your SOS message{autoSms ? ' and to detect crashes, even when the app is closed or not in use. Crash detection runs only while you have it turned on' : ', even when the app is closed or not in use'}.
        </Item>
        {autoSms && (
          <Item name="SMS">
            Sends a text with your location to your emergency contacts during an SOS, after a detected crash, and when you say you're safe or send a test. The app can't read your messages.
          </Item>
        )}
        <Item name="Phone calls">Calls your first emergency contact during an SOS, if you leave that on. The app can't see your call history.</Item>
        <Item name="Notifications">Shows when an SOS{autoSms ? ' or crash detection' : ''} is running, so you can cancel it.</Item>
      </dl>
      <p className="text-sm text-ink/60 dark:text-white/60 mb-5">
        Your location goes to your emergency contacts, and to riders in your active group rides if you leave that on. It isn't used for ads.
      </p>
      <button onClick={onAgree} className="btn-primary mb-3">Agree and continue</button>
      <button onClick={onClose} className="tap w-full py-3 font-semibold">Not now</button>
    </Sheet>
  )
}

function Item({ name, children }) {
  return (
    <div>
      <dt className="font-display font-bold">{name}</dt>
      <dd className="text-sm mt-0.5">{children}</dd>
    </div>
  )
}
