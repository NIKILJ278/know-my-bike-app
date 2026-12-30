import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isIOSApp } from '../lib/platform'

// These have no yellow bar at the top.
const PLAIN = ['/login', '/signup', '/forgot-password', '/onboarding']

// --bar and --ground in styles/index.css
const YELLOW = '#FFA700'
const WHITE = '#FFFFFF'
const BLACK = '#000000'

/**
 * iPhone draws the clock and battery on top of the app, coloured for the
 * phone's own light/dark setting, so match them to what is behind them. On
 * Android they sit in a strip of their own, painted to match the app.
 */
export default function StatusBarStyle({ theme }) {
  const { pathname } = useLocation()
  const dark = theme === 'dark'
  const color = dark ? BLACK : PLAIN.includes(pathname) ? WHITE : YELLOW

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
    if (!Capacitor.isNativePlatform()) return
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
    if (!isIOSApp) StatusBar.setBackgroundColor({ color }).catch(() => {})
  }, [dark, color])

  return null
}
