import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isIOSApp } from '../lib/platform'

/**
 * iPhone draws the clock and battery on top of the app, coloured for the
 * phone's own light/dark setting, so match them to what is behind them. On
 * Android they sit in a strip of their own, painted to match the page. The
 * Speedometer is always dark.
 */
export default function StatusBarStyle({ theme }) {
  const { pathname } = useLocation()
  const speedometer = pathname === '/speedometer'
  const dark = theme === 'dark' || speedometer
  const color = speedometer ? '#12141C' : dark ? '#0B0D12' : '#FFFFFF' // ink and bg in tailwind.config.js

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
    if (!isIOSApp) StatusBar.setBackgroundColor({ color }).catch(() => {})
  }, [dark, color])

  return null
}
