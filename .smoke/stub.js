(function () {
  var now = new Date().toISOString(), later = new Date(Date.now() + 9e8).toISOString().slice(0, 10)
  var user = { id: 'u1', email: 'demo@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: now }
  var jwt = btoa('{"alg":"HS256","typ":"JWT"}').replace(/=/g,'') + '.' + btoa(JSON.stringify({ sub: 'u1', exp: 4102444800 })).replace(/=/g,'') + '.x'
  localStorage.setItem('sb-demo-auth-token', JSON.stringify({ access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 9e8, expires_at: 4102444800, user: user }))
  var bike = { id: 'b1', owner_id: 'u1', name: 'Demo Bike', make: 'Test', odometer_km: 12000, avg_mileage: 30, tank_capacity_l: 12, created_at: now }
  var ride = { id: 'r1', host_id: 'u1', name: 'Demo ride', status: 'planning', created_at: now, ride_members: [{ count: 1 }] }
  var T = { profiles: [{ id: 'u1', username: 'demo', invite_code: 'DEMO01' }], bikes: [bike],
    fuel_logs: [{ id: 'f1', bike_id: 'b1', litres: 10, amount: 1000, odometer_km: 12000, full_tank: true, mileage: 30, logged_at: now, created_at: now }],
    documents: [{ id: 'd1', bike_id: 'b1', doc_type: 'Insurance', doc_number: 'DEMO-1', expiry_date: later }],
    rides: [ride], ride_members: [{ id: 'm1', ride_id: 'r1', user_id: 'u1', username: 'demo', status: 'joined', created_at: now }],
    ride_stops: [{ id: 's1', ride_id: 'r1', label: 'Demo stop A', lat: 12.9716, lng: 77.5946, order_index: 0 }, { id: 's2', ride_id: 'r1', label: 'Demo stop B', lat: 12.99, lng: 77.62, order_index: 1 }] }
  var real = window.fetch.bind(window)
  window.fetch = function (i, o) {
    var url = typeof i === 'string' ? i : i.url
    if (url.indexOf('demo.supabase.co') < 0) return real(i, o)
    var t = (url.match(/rest\/v1\/(\w+)/) || [])[1], rows = T[t] || []
    var h = new Headers((o && o.headers) || {}), one = (h.get('accept') || '').indexOf('pgrst.object') >= 0
    return Promise.resolve(new Response(JSON.stringify(url.indexOf('/auth/') > 0 ? user : one ? rows[0] : rows), { status: 200, headers: { 'content-type': 'application/json' } }))
  }
  var log = function () { console.log('SMOKE ' + [].slice.call(arguments).join(' ')) }
  window.addEventListener('error', function (e) { log('ERROR', e.message) })
  window.addEventListener('unhandledrejection', function (e) { log('REJECT', e.reason && (e.reason.message || JSON.stringify(e.reason))) })
  var go = function (p) { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate', { state: {} })) }
  var click = function (re) { var b = [].slice.call(document.querySelectorAll('button')).filter(function (x) { return re.test(x.textContent.trim()) })[0]; log('click', re, !!b); b && b.click() }
  var info = function (n) {
    var h = document.querySelector('h1'), d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top)'; document.body.appendChild(d)
    log('STEP', n, location.pathname, 'inset', d.offsetHeight, 'h1top', h && Math.round(h.getBoundingClientRect().top), 'tiles', document.querySelectorAll('.leaflet-tile-loaded').length + '/' + document.querySelectorAll('.leaflet-tile').length,
      'speed', location.pathname === '/speedometer' ? document.querySelector('svg text[font-size="52"]').textContent : '-'); d.remove()
  }
  log('origin', location.origin, 'secure', window.isSecureContext, 'caches', !!window.caches, 'mic', !!(navigator.mediaDevices), 'rtc', !!window.RTCPeerConnection, 'sw', 'serviceWorker' in navigator)
  var gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = function (c) { log('mic asked'); return gum(c).then(function (st) { log('mic OK', st.getAudioTracks().length); return st }, function (e) { log('mic FAIL', e.name, e.message); throw e }) }
  var steps = [
    ['garage', function () { go('/') }], ['ride', function () { go('/rides/r1') }],
    ['call', function () { click(/^Connect$/) }], ['speedometer', function () { go('/speedometer') }]]
  steps.forEach(function (s, i) { setTimeout(function () { s[1]() }, 8000 + i * 10000); setTimeout(function () { info(s[0]) }, 8000 + i * 10000 + 7000) })
  setTimeout(function () { log('DONE') }, 8000 + steps.length * 10000)
})()
