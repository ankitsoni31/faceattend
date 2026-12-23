import { Routes, Route, Navigate } from 'react-router-dom'
import Home from './pages/Home'
import Login from './pages/Login'
import Register from './pages/Register'
import AdminRegister from './pages/AdminRegister'
import Scan from './pages/Scan'
import Dashboard from './pages/Dashboard'
import AdminPanel from './pages/AdminPanel'
import { useAuth } from './context/AuthContext'

function App() {
  const { user } = useAuth()
  const isStaff = user?.role === 'admin' || user?.role === 'teacher'

  return (
    <Routes>
      <Route path="/"               element={<Home />} />
      <Route path="/login"          element={<Login />} />
      <Route path="/register"       element={<Register />} />
      <Route path="/admin-register" element={<AdminRegister />} />

      {/* Scan available to students (self-scan) and teachers/admins (kiosk mode) */}
      <Route path="/scan"      element={!user ? <Navigate to="/login" /> : <Scan />} />

      {/* Student Dashboard */}
      <Route path="/dashboard" element={!user ? <Navigate to="/login" /> : user.role === 'student' ? <Dashboard /> : <Navigate to="/admin" />} />

      {/* Admin & Teacher Panel */}
      <Route path="/admin"     element={!user ? <Navigate to="/login" /> : isStaff ? <AdminPanel /> : <Navigate to="/dashboard" />} />
    </Routes>
  )
}

export default App
