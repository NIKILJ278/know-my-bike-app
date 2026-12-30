import { Capacitor, CapacitorHttp } from '@capacitor/core'

/**
 * fetch() for the Supabase client. In the foreground it is the normal one.
 *
 * Android throttles network requests made by a WebView that has been in the
 * background for about 5 minutes, which would freeze live ride positions as
 * soon as the screen goes off or Google Maps is opened. So while the app is
 * hidden, requests go through Capacitor's native HTTP client instead. This
 * includes the login token refresh, which a long ride also needs.
 */
export async function backgroundSafeFetch(input, init = {}) {
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  const plainBody = init.body == null || typeof init.body === 'string'
  if (!Capacitor.isNativePlatform() || !hidden || !plainBody || typeof input !== 'string') {
    return fetch(input, init)
  }

  const res = await CapacitorHttp.request({
    url: input,
    method: init.method || 'GET',
    headers: Object.fromEntries(new Headers(init.headers).entries()),
    data: init.body ?? undefined,
    responseType: 'text',
    connectTimeout: 15000,
    readTimeout: 15000,
  })
  const headers = new Headers()
  Object.entries(res.headers || {}).forEach(([key, value]) => {
    // The body is already decoded, so these would describe the wrong bytes.
    // Android also reports the status line as a header with a "null" name.
    if (!key || key === 'null' || /^content-(encoding|length)$/i.test(key)) return
    try { headers.set(key, value) } catch { /* not a valid header name — skip it */ }
  })
  const noBody = [204, 205, 304].includes(res.status)
  const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '')
  return new Response(noBody ? null : text, { status: res.status, headers })
}
