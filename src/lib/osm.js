import L from 'leaflet'
import { CapacitorHttp } from '@capacitor/core'
import { isIOSApp } from './platform'

// OpenStreetMap refuses requests that don't say which app they come from.
// On the web and on Android the page address does that job (the Referer
// header). An iPhone app has no web address to send, so there the requests go
// through native HTTP with a User-Agent that names the app instead.
const HEADERS = { 'User-Agent': 'KnowMyBike/1.0 (iOS; com.knowmybike.app)', 'Accept-Language': 'en' }
const TILE_CACHE = 'know-my-bike-tiles-v1' // same cache public/sw.js uses
const TILE_MAX_AGE_MS = 7 * 86400000 // how long OpenStreetMap asks apps to keep a tile

export async function osmJson(url) {
  if (isIOSApp) {
    const res = await CapacitorHttp.get({ url, headers: HEADERS, responseType: 'json' })
    if (res.status !== 200) return null
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data
  }
  const res = await fetch(url, { headers: { 'Accept-Language': 'en' } })
  return res.ok ? res.json() : null
}

async function loadTile(url) {
  // Service workers don't run inside an iPhone app, so tiles the rider has
  // already seen are kept here rather than in public/sw.js.
  const cache = await globalThis.caches?.open(TILE_CACHE).catch(() => null)
  const cached = await cache?.match(url).catch(() => null)
  const fresh = cached && Date.now() - Number(cached.headers.get('x-saved-at')) < TILE_MAX_AGE_MS
  if (fresh) return cached.blob()

  try {
    const res = await CapacitorHttp.get({ url, headers: HEADERS, responseType: 'blob' })
    if (res.status !== 200) throw new Error(`Map tile failed (${res.status})`)
    const bytes = Uint8Array.from(atob(res.data), (c) => c.charCodeAt(0)) // native HTTP returns base64
    const blob = new Blob([bytes], { type: 'image/png' })
    cache?.put(url, new Response(blob, { headers: { 'x-saved-at': String(Date.now()) } })).catch(() => {})
    return blob
  } catch (err) {
    if (cached) return cached.blob() // no signal: an old tile beats a blank one
    throw err
  }
}

const NativeTileLayer = L.TileLayer.extend({
  createTile(coords, done) {
    const img = document.createElement('img')
    img.alt = ''
    loadTile(this.getTileUrl(coords)).then((blob) => {
      const src = URL.createObjectURL(blob)
      img.onload = () => { URL.revokeObjectURL(src); done(null, img) }
      img.onerror = () => { URL.revokeObjectURL(src); done(new Error('Bad map tile'), img) }
      img.src = src
    }).catch((err) => done(err, img))
    return img
  },
})

export function osmTileLayer(url, options) {
  return isIOSApp ? new NativeTileLayer(url, options) : L.tileLayer(url, options)
}
