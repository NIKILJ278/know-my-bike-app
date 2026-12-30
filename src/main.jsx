import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { SafetyProvider } from './context/SafetyContext.jsx'
import { BikeProvider } from './context/BikeContext.jsx'
import { LiveRideProvider } from './context/LiveRideContext.jsx'
import '@fontsource-variable/manrope'
import '@fontsource-variable/inter'
import { startBackButton } from './lib/backButton'
import './styles/index.css'
import 'leaflet/dist/leaflet.css'

// Caches map tiles for offline viewing of previously-seen areas. See
// public/sw.js for exactly what is (and isn't) cached and why.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Offline map caching just won't be available this session — not
      // worth blocking app startup over.
    })
  })
}

startBackButton()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <ThemeProvider>
          <AuthProvider>
            <BikeProvider>
              <LiveRideProvider>
                <SafetyProvider>
                  <App />
                </SafetyProvider>
              </LiveRideProvider>
            </BikeProvider>
          </AuthProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
)
