import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
// Our own text, shared with the website. Never put anything a rider typed here.
import policy from '../content/privacy.html?raw'

export default function Privacy() {
  const navigate = useNavigate()
  useEffect(() => { window.scrollTo(0, 0) }, []) // opened from the bottom of a long page
  return (
    <div className="min-h-screen bg-bg-light dark:bg-bg-dark text-ink dark:text-white px-4 page-top pb-10">
      <div className="max-w-lg mx-auto">
        <button onClick={() => navigate(-1)} className="tap text-sm font-semibold text-ink/50 dark:text-white/50 mb-2 py-2 pr-4">Back</button>
        <h1 className="text-2xl font-display font-extrabold mb-3">Privacy policy</h1>
        <div className="policy" dangerouslySetInnerHTML={{ __html: policy }} />
      </div>
    </div>
  )
}
