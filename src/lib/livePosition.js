import { Capacitor, registerPlugin } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { LocalNotifications } from '@capacitor/local-notifications'

const BackgroundGeolocation = registerPlugin('BackgroundGeolocation')
const ALERT_CHANNEL = 'ride-alerts'

const denied = (message) => Object.assign(new Error(message), { denied: true })

/**
 * Watches this phone's position for live sharing. On Android it runs as a
 * foreground service with a visible notification, so it carries on with the
 * screen off or while Google Maps is open. In a browser it only works while
 * the page is open. Resolves to a stop() function; rejects with an error
 * whose `denied` is true when the rider has to change a setting.
 */
export async function watchLivePosition(rideName, onFix, onError) {
  if (Capacitor.isNativePlatform()) {
    // Android refuses to start the location service before permission exists.
    const perm = await Geolocation.requestPermissions().catch(() => {
      throw denied('Turn on Location on your phone, then try again.')
    })
    if (perm.location !== 'granted') {
      throw denied('Allow precise location for Know My Bike in your phone settings, then try again.')
    }
    const id = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: 'Sharing your live location',
        backgroundMessage: `Riders on “${rideName}” can see where you are.`,
        requestPermissions: false,
        distanceFilter: 0,
      },
      (loc, err) => {
        if (err) {
          onError(err.code === 'NOT_AUTHORIZED' ? denied('Location is turned off for this app or this phone.') : err)
          return
        }
        if (!loc) return
        onFix({
          lat: loc.latitude, lng: loc.longitude, accuracy: loc.accuracy, at: loc.time || Date.now(),
          speedKmh: loc.speed == null ? null : loc.speed * 3.6, heading: loc.bearing,
        })
      }
    )
    return () => BackgroundGeolocation.removeWatcher({ id })
  }

  if (!navigator.geolocation) throw denied('Location is not available in this browser.')
  const id = navigator.geolocation.watchPosition(
    ({ coords, timestamp }) => onFix({
      lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp || Date.now(),
      speedKmh: coords.speed == null ? null : coords.speed * 3.6,
      heading: Number.isFinite(coords.heading) ? coords.heading : null,
    }),
    (err) => onError(err.code === 1 ? denied('Location permission was denied.') : err),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
  )
  return () => navigator.geolocation.clearWatch(id)
}

/** Asks for notification permission once, when sharing is switched on. */
export async function prepareRideAlerts() {
  if (!Capacitor.isNativePlatform()) return
  try {
    await LocalNotifications.requestPermissions()
    await LocalNotifications.createChannel({
      id: ALERT_CHANNEL, name: 'Group ride alerts', importance: 5, visibility: 1, vibration: true,
    })
  } catch { /* the in-app banner still shows */ }
}

let nextAlertId = 0

/** Phone notification with sound and vibration, seen even over another app. */
export async function notifyRideAlert(title, body) {
  if (!Capacitor.isNativePlatform()) {
    navigator.vibrate?.([300, 150, 300])
    return
  }
  try {
    nextAlertId = (nextAlertId + 1) % 1000
    // Above the range notifications.js hashes document/reminder ids into.
    await LocalNotifications.schedule({ notifications: [{ id: 2000000000 + nextAlertId, title, body, channelId: ALERT_CHANNEL }] })
  } catch { /* the in-app banner still shows */ }
}
