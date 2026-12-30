import { LocalNotifications } from '@capacitor/local-notifications'
import { Capacitor } from '@capacitor/core'
import { buildExpiryNotices } from './expiryNotices'

/** Clears warnings still waiting to fire, e.g. when the rider signs out. */
export async function cancelScheduledNotifications() {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { notifications } = await LocalNotifications.getPending()
    if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) })
  } catch { /* nothing was scheduled */ }
}

const MAX_PENDING = 60 // iPhone keeps at most 64 pending notifications per app and drops the rest

/**
 * Schedules a local notification a few days before each document's expiry
 * date and each reminder's due date, replacing whatever was scheduled
 * before. Runs entirely on-device — no backend or push service needed, but
 * it only fires while the OS keeps the app's scheduled alarms alive (works
 * even if the app is closed, on real Android devices; some aggressive
 * battery-saver modes can delay it).
 */
export async function scheduleExpiryNotifications(documents = [], reminders = []) {
  if (!Capacitor.isNativePlatform()) return // no-op outside the native app (e.g. browser preview)
  await cancelScheduledNotifications()
  const notifications = buildExpiryNotices(documents, reminders)
  if (!notifications.length) return // don't ask for permission before there is a reason to
  try {
    const perm = await LocalNotifications.requestPermissions()
    if (perm.display !== 'granted') return
    const soonest = [...notifications].sort((a, b) => a.schedule.at - b.schedule.at).slice(0, MAX_PENDING)
    await LocalNotifications.schedule({ notifications: soonest })
  } catch { /* the app works without notifications */ }
}
