import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isIOSApp } from '../lib/platform'

// These have no black bar at the top, so they follow the light/dark setting.
const PLAIN = ['/login', '/signup', '/forgot-password', '/onboarding']

const BLACK = '#000000' // --bar in styles/index.css
const LIGHT = '#F0F0F1' // --ground

/**
 * iPhone draws the clock and battery on top of the app, coloured for the
 * phone's own light/dark setting, so match them to what is behind them. On
 * Android they sit in a strip of their own, painted to match the app.
 */
export default function StatusBarStyle({ theme }) {
  const { pathname } = useLocation()
  const dark = theme === 'dark' || !PLAIN.includes(pathname)
  const color = dark ? BLACK : LIGHT

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
    if (!Capacitor.isNativePlatform()) return
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
    if (!isIOSApp) StatusBar.setBackgroundColor({ color }).catch(() => {})
  }, [dark, color])

  return null
}
