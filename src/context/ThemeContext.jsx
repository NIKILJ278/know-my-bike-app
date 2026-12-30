import { createContext, useContext, useEffect, useState } from 'react'
import StatusBarStyle from '../components/StatusBarStyle.jsx'

const ThemeContext = createContext(null)
const KEY = 'know-my-bike-look'

export function ThemeProvider({ children }) {
  // Black unless the rider chose light. The key changed with the black look,
  // so an older setting saved by default doesn't hide it.
  const [theme, setTheme] = useState(() => (localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'))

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
