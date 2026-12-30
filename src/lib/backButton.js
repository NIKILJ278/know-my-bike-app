import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'

// Whatever is open on top of the page, newest last.
const open = []

/** Android's back button and Escape close this before leaving the page. */
export function useCloseOnBack(onClose) {
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    const entry = () => latest.current()
    open.push(entry)
    return () => { open.splice(open.indexOf(entry), 1) }
  }, [])
}

const TABS = ['/', '/logbook', '/vault', '/rides', '/ask-ai', '/profile']

export function startBackButton() {
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') open.at(-1)?.() })
  if (Capacitor.getPlatform() !== 'android') return
  CapacitorApp.addListener('backButton', ({ canGoBack }) => {
    if (open.length) open.at(-1)()
    // On a tab, back leaves the app instead of retracing every tab visited.
    else if (canGoBack && !TABS.includes(window.location.pathname)) window.history.back()
    else CapacitorApp.minimizeApp()
  })
}
