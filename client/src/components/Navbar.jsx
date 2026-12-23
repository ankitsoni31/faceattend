import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const Navbar = () => {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)

  const handleLogout = () => {
    logout()
    navigate('/')
    setMenuOpen(false)
  }

  const isActive = (path) => location.pathname === path
  const isStaff = user?.role === 'admin' || user?.role === 'teacher'

  const linkClass = (path) =>
    `text-sm px-4 py-2 rounded-xl transition-all ${
      isActive(path)
        ? 'text-cyan-400 bg-cyan-500/10'
        : 'text-slate-400 hover:text-white hover:bg-white/5'
    }`

  return (
    <>
      <nav className="fixed top-0 left-0 right-0 z-50 bg-[#04080F]/90 backdrop-blur-md border-b border-cyan-500/10">
        <div className="max-w-7xl mx-auto h-16 px-4 flex items-center justify-between">
          <Link to="/" className="text-2xl font-black tracking-tight text-white">
            Face<span className="text-cyan-400">Attend</span>
          </Link>

          <div className="hidden md:flex items-center gap-1">
            <Link to="/" className={linkClass('/')}>Home</Link>

            {user?.role === 'student' && (
              <>
                <Link to="/scan" className={linkClass('/scan')}>Scan</Link>
                <Link to="/dashboard" className={linkClass('/dashboard')}>Dashboard</Link>
              </>
            )}

            {isStaff && (
              <>
                <Link to="/admin" className={linkClass('/admin')}>
                  {user.role === 'teacher' ? 'Faculty Panel' : 'Admin'}
                </Link>
                <Link to="/scan" className={linkClass('/scan')}>Scan Students</Link>
              </>
            )}
          </div>

          <div className="hidden md:flex items-center gap-3">
            {user ? (
              <>
                <span className="text-sm text-white truncate max-w-[160px]">
                  👋 {user.name}
                </span>
                <span className="text-[11px] uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-400">
                  {user.role}
                </span>
                <button
                  onClick={handleLogout}
                  className="text-sm px-4 py-2 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-all cursor-pointer"
                >
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-sm px-4 py-2 rounded-xl border border-white/10 text-white hover:border-white/25 hover:bg-white/5 transition-all"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="text-sm px-5 py-2 rounded-xl bg-cyan-400 text-[#04080F] font-semibold hover:opacity-90 transition-all"
                >
                  Register
                </Link>
              </>
            )}
          </div>

          <button
            onClick={() => setMenuOpen(true)}
            className="md:hidden flex flex-col gap-1.5 cursor-pointer"
            aria-label="Open menu"
          >
            <span className="w-6 h-[2px] bg-white rounded-full" />
            <span className="w-6 h-[2px] bg-white rounded-full" />
            <span className="w-6 h-[2px] bg-white rounded-full" />
          </button>
        </div>
      </nav>

      {menuOpen && (
        <div className="fixed inset-0 z-[100] bg-black overflow-y-auto">
          <button
            onClick={() => setMenuOpen(false)}
            className="absolute top-5 right-5 text-white text-5xl leading-none cursor-pointer"
            aria-label="Close menu"
          >
            ×
          </button>

          <div className="min-h-screen flex flex-col items-center gap-7 px-6 pt-28 pb-16">
            <Link
              to="/"
              onClick={() => setMenuOpen(false)}
              className={`text-[30px] font-light transition-all ${
                isActive('/') ? 'text-cyan-400' : 'text-white hover:text-cyan-400'
              }`}
            >
              Home
            </Link>

            {user?.role === 'student' && (
              <>
                <Link
                  to="/scan"
                  onClick={() => setMenuOpen(false)}
                  className={`text-[30px] font-light transition-all ${
                    isActive('/scan') ? 'text-cyan-400' : 'text-white hover:text-cyan-400'
                  }`}
                >
                  Scan
                </Link>
                <Link
                  to="/dashboard"
                  onClick={() => setMenuOpen(false)}
                  className={`text-[30px] font-light transition-all ${
                    isActive('/dashboard') ? 'text-cyan-400' : 'text-white hover:text-cyan-400'
                  }`}
                >
                  Dashboard
                </Link>
              </>
            )}

            {isStaff && (
              <>
                <Link
                  to="/admin"
                  onClick={() => setMenuOpen(false)}
                  className={`text-[30px] font-light transition-all ${
                    isActive('/admin') ? 'text-cyan-400' : 'text-white hover:text-cyan-400'
                  }`}
                >
                  {user.role === 'teacher' ? 'Faculty Panel' : 'Admin'}
                </Link>
                <Link
                  to="/scan"
                  onClick={() => setMenuOpen(false)}
                  className={`text-[30px] font-light transition-all ${
                    isActive('/scan') ? 'text-cyan-400' : 'text-white hover:text-cyan-400'
                  }`}
                >
                  Scan Students
                </Link>
              </>
            )}

            <div className="mt-3 flex flex-col items-center gap-4">
              {user ? (
                <>
                  <p className="text-white text-lg text-center break-all">
                    👋 {user.name} ({user.role})
                  </p>
                  <button
                    onClick={handleLogout}
                    className="px-10 py-3 rounded-2xl bg-red-500 text-white text-sm font-semibold cursor-pointer"
                  >
                    Logout
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="px-10 py-3 rounded-2xl border border-white/20 text-white text-sm font-semibold"
                  >
                    Login
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMenuOpen(false)}
                    className="px-10 py-3 rounded-2xl bg-cyan-400 text-black text-sm font-semibold"
                  >
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default Navbar
