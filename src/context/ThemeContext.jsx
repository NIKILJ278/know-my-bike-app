import { createContext, useContext, useEffect, useState } from 'react'
import StatusBarStyle from '../components/StatusBarStyle.jsx'

const ThemeContext = createContext(null)
const KEY = 'know-my-bike-mode'

export function ThemeProvider({ children }) {
  // White and yellow unless the rider chose dark. Older versions saved their
  // default under another key, which is ignored so it can't hide this look.
  const [theme, setTheme] = useState(() => (localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'))

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') root.classList.add('dark')
    else root.classList.remove('dark')
    localStorage.setItem(KEY, theme)
  }, [theme])

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      <StatusBarStyle theme={theme} />
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
