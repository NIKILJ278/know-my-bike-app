import { createContext, useContext, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { supabase } from '../lib/supabaseClient'
import { claimLocalData, clearLocalData } from '../lib/localData'
import { cancelScheduledNotifications } from '../lib/notifications'

const AuthContext = createContext(null)

// Must match the custom URL scheme used in capacitor.config.json ("appId" + "://login-callback")
// and must also be added to Supabase Dashboard > Authentication > URL Configuration > Redirect URLs.
const NATIVE_REDIRECT_URL = 'com.knowmybike.app://login-callback'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState(null)
  // True after a reset-password link signs the rider in, until they pick a
  // new password (App shows that screen on top of everything else).
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) claimLocalData(data.session.user.id)
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, sess) => {
      // Before the new state renders, so nobody sees the last account's data.
      if (event === 'SIGNED_OUT') { clearLocalData(); cancelScheduledNotifications() }
      else if (sess && claimLocalData(sess.user.id)) cancelScheduledNotifications()
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      else if (event === 'SIGNED_OUT') setRecovering(false)
      setSession(sess)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // Web only: if Google (or any OAuth) sign-in fails on Supabase's side —
  // e.g. the redirect URL isn't in the project's allow list, or the
  // provider isn't configured — Supabase still redirects back to the app,
  // but with the error attached to the URL instead of a session. Without
  // this, that error is invisible and it just looks like a silent bounce
  // back to the login screen. Catch it here so the real reason surfaces.
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
    const params = new URLSearchParams(hash || window.location.search)
    const description = params.get('error_description') || params.get('error')
    if (description) {
      setAuthError(description)
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [])

  // Native only: Google sign-in opens the system browser (Custom Tabs), and
  // once the user approves, the OS hands control back to the app via this
  // custom URL scheme instead of a normal http(s) redirect. Catch it here
  // and hand the auth code to Supabase to finish the login.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const sub = CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url.startsWith(NATIVE_REDIRECT_URL)) return
      await Browser.close().catch(() => {})
      const query = (url.includes('?') ? url.split('?')[1] : (url.split('#')[1] || '')).split('#')[0]
      const params = new URLSearchParams(query)
      const description = params.get('error_description') || params.get('error')
      if (description) {
        setAuthError(description)
        return
      }
      const code = params.get('code')
      if (!code) return
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) setAuthError(error.message)
      else if (data?.session) setSession(data.session)
    })
    return () => { sub.remove() }
  }, [])

  useEffect(() => {
    if (!session?.user) { setProfile(null); return }
    let active = true
    supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => { if (active) setProfile(data) })
    return () => { active = false }
  }, [session?.user?.id])

  // ---- Email / password ----
  const signUpWithEmail = async ({ email, password, username }) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username } },
    })
    // For an email that already has a confirmed account, Supabase reports
    // success but sends no email. The only sign is a user with no identities.
    const alreadyRegistered = !error && data?.user?.identities?.length === 0
    return { data, error, alreadyRegistered }
  }

  const signInWithEmail = async ({ email, password }) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    return { data, error }
  }

  // ---- Google OAuth ----
  const signInWithGoogle = async () => {
    const isNative = Capacitor.isNativePlatform()
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: isNative ? NATIVE_REDIRECT_URL : window.location.origin,
        skipBrowserRedirect: isNative,
      },
    })
    if (!error && isNative && data?.url) {
      await Browser.open({ url: data.url })
    }
    return { data, error }
  }

  // ---- OTP-based password reset ----
  // Step 1: send the reset email. Supabase's standard email has only a link,
  // which opens the app and lands on "Set a new password". If the template in
  // the dashboard also includes {{ .Token }}, the code can be typed instead.
  const requestPasswordReset = async (email) => {
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: Capacitor.isNativePlatform() ? NATIVE_REDIRECT_URL : window.location.origin,
    })
    return { data, error }
  }

  // Step 2: verify the code the user typed in.
  const verifyResetOtp = async ({ email, token }) => {
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'recovery',
    })
    return { data, error }
  }

  // Step 3: once verified, the user has a temporary session — set the new password.
  const updatePassword = async (newPassword) => {
    const { data, error } = await supabase.auth.updateUser({ password: newPassword })
    // Whoever knew the old password is signed out everywhere else.
    if (!error) await supabase.auth.signOut({ scope: 'others' })
    return { data, error }
  }

  const signOut = () => supabase.auth.signOut()

  const finishRecovery = () => setRecovering(false)

  const clearAuthError = () => setAuthError(null)

  // ---- Profile (used by the Profile dashboard's inline "edit name") ----
  const updateProfile = async (patch) => {
    if (!session?.user) return { error: new Error('Not signed in') }
    const { data, error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', session.user.id)
      .select()
      .single()
    if (!error) setProfile(data)
    return { data, error }
  }

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    loading,
    signUpWithEmail,
    signInWithEmail,
    signInWithGoogle,
    requestPasswordReset,
    verifyResetOtp,
    updatePassword,
    updateProfile,
    signOut,
    authError,
    clearAuthError,
    recovering,
    finishRecovery,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
