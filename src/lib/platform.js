import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'

export const isIOSApp = Capacitor.getPlatform() === 'ios'

/**
 * Opens a link outside the app. The in-app browser never hands a Google Maps
 * link over to the Maps app on iPhone, but window.open goes through iOS
 * itself, which opens the Maps app if there is one and Safari if not.
 */
export async function openExternal(url) {
  if (isIOSApp) window.open(url, '_blank')
  else await Browser.open({ url })
}
