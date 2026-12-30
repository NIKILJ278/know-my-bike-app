import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Login from './pages/Login.jsx'
import Signup from './pages/Signup.jsx'
import ForgotPassword from './pages/ForgotPassword.jsx'
import Onboarding from './pages/Onboarding.jsx'
import Layout from './components/Layout.jsx'
import Garage from './pages/Garage.jsx'
import Logbook from './pages/Logbook.jsx'
import Vault from './pages/Vault.jsx'
import AskAI from './pages/AskAI.jsx'
import Profile from './pages/Profile.jsx'
import Rides from './pages/Rides.jsx'
import RideRoom from './pages/RideRoom.jsx'
import Speedometer from './pages/Speedometer.jsx'
import Safety from './pages/Safety.jsx'
import Privacy from './pages/Privacy.jsx'
import DeleteAccount from './pages/DeleteAccount.jsx'
import SosOverlay from './components/SosOverlay.jsx'
import GlobalRingOverlay from './components/GlobalRingOverlay.jsx'
import LiveRideAlerts from './components/LiveRideAlerts.jsx'
import Logo from './components/Logo.jsx'
import { useBikes } from './context/BikeContext'

function Splash() {
  return (
    <div className="h-screen w-full flex flex-col items-center justify-center gap-3 bg-bg-light dark:bg-bg-dark">
      <Logo />
    </div>
  )
}

// Shown instead of "Add your first ride", which would look as if the
// rider's bikes had been deleted.
function CantLoad({ onRetry }) {
  return (
    <div className="h-screen w-full flex flex-col items-center justify-center text-center px-6 bg-bg-light dark:bg-bg-dark text-ink dark:text-white">
      <p className="font-bold text-lg mb-1">Couldn't load your garage</p>
      <p className="text-ink/50 dark:text-white/50 mb-6">Your data is safe. Check your connection and try again.</p>
      <button onClick={onRetry} className="btn-primary w-auto px-6">Try again</button>
    </div>
  )
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <Splash />
  if (!user) return <Navigate to="/login" replace />
  return children
}

function RequireBike({ children }) {
  const { bikes, loading, loadError, refreshBikes } = useBikes()
  if (loading) return <Splash />
  if (bikes.length === 0 && loadError) return <CantLoad onRetry={refreshBikes} />
  if (bikes.length === 0) return <Navigate to="/onboarding" replace />
  return children
}

export default function App() {
  const { user, loading, recovering } = useAuth()
  if (loading) return <Splash />
  if (user && recovering) return <ForgotPassword />

  return (
    <>
    <LiveRideAlerts />
    {user && <SosOverlay />}
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <Signup />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/delete-account" element={<RequireAuth><DeleteAccount /></RequireAuth>} />
      <Route
        path="/onboarding"
        element={<RequireAuth><Onboarding /></RequireAuth>}
      />
      <Route
        path="/"
        element={
          <RequireAuth>
            <RequireBike>
              <GlobalRingOverlay />
              <Layout />
            </RequireBike>
          </RequireAuth>
        }
      >
        <Route index element={<Garage />} />
        <Route path="logbook" element={<Logbook />} />
        <Route path="vault" element={<Vault />} />
        <Route path="rides" element={<Rides />} />
        <Route path="rides/:id" element={<RideRoom />} />
        <Route path="ask-ai" element={<AskAI />} />
        <Route path="profile" element={<Profile />} />
        <Route path="safety" element={<Safety />} />
      </Route>
      <Route
        path="/speedometer"
        element={<RequireAuth><RequireBike><Speedometer /></RequireBike></RequireAuth>}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}
