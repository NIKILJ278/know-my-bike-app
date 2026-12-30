import Logo from '../components/Logo.jsx'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { MIN_PASSWORD, passwordProblem } from '../lib/password'
import { MailIcon } from '../components/icons/Icon.jsx'

export default function Signup() {
  const { signUpWithEmail, authError, clearAuthError } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [exists, setExists] = useState(false)

  // Surface Google/OAuth failures reported by Supabase after the redirect
  // back (e.g. "redirect URL not allowed") instead of failing silently.
  useEffect(() => {
    if (authError) {
      setError(authError)
      clearAuthError()
    }
  }, [authError])

  const submit = async (e) => {
    e.preventDefault()
    setError(''); setExists(false)
    const problem = passwordProblem(password, confirm)
    if (problem) return setError(problem)
    setBusy(true)
    const { error, data, alreadyRegistered } = await signUpWithEmail({ email, password, username })
    setBusy(false)
    if (error) return setError(error.message)
    if (alreadyRegistered) return setExists(true)
    if (data?.session) navigate('/onboarding')
    else setDone(true)
  }

  if (done) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center px-8 bg-bg-light dark:bg-bg-dark text-ink dark:text-white">
        <MailIcon size={36} className="text-amber mb-4" />
        <h1 className="text-2xl font-display font-extrabold mb-2">Confirm your email</h1>
        <p className="text-ink/50 dark:text-white/50 mb-8">We sent a confirmation link to {email}. Verify it, then log in. If you can't find it, check your spam folder.</p>
        <Link to="/login" className="btn-primary inline-block max-w-xs">Back to login</Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col bg-bg-light dark:bg-bg-dark text-ink dark:text-white px-6 pt-16 pb-10">
      <div className="max-w-sm w-full mx-auto flex-1 flex flex-col">
        <Logo width={180} className="mb-10" />
        <h1 className="text-3xl font-display font-extrabold">Create your account</h1>
        <p className="text-ink/50 dark:text-white/50 mt-1 mb-8">Track fuel, service and every rupee spent on your ride.</p>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <input className="input" type="text" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} required />
          <input className="input" type="email" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="input" type="password" placeholder={`Password (min ${MIN_PASSWORD} characters)`} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <input className="input" type="password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />

          {error && <p className="text-sm text-red-500">{error}</p>}
          {exists && (
            <p className="text-sm text-red-500">
              This email already has an account, so we didn't send a new email.{' '}
              <Link to="/login" className="font-semibold underline">Log in</Link> or{' '}
              <Link to="/forgot-password" className="font-semibold underline">reset your password</Link>.
            </p>
          )}

          <button className="btn-primary mt-2" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          <p className="text-center text-xs text-ink/50 dark:text-white/50">
            By creating an account you agree to the <Link to="/privacy" className="font-semibold underline">privacy policy</Link>, and to be respectful to other riders.
          </p>
        </form>

        <p className="text-center text-sm text-ink/50 dark:text-white/50 mt-8">
          Already have an account? <Link to="/login" className="font-semibold text-ink dark:text-white">Log in</Link>
        </p>
      </div>
    </div>
  )
}
