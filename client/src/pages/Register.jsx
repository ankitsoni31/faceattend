import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../config/api'
import Navbar from '../components/Navbar'

const EyeIcon = ({ show }) =>
  show ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )

const Register = () => {
  const [formData, setFormData] = useState({
    name: '',
    rollNumber: '',
    email: '',
    departmentId: '',
    semester: '6',
    password: '',
    confirmPassword: ''
  })
  const [departments, setDepartments] = useState([])
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const navigate = useNavigate()

  useEffect(() => {
    api
      .get('/api/departments')
      .then((res) => {
        setDepartments(res.data || [])
        if (res.data?.length > 0) {
          setFormData((prev) => ({ ...prev, departmentId: res.data[0]._id }))
        }
      })
      .catch(() => {})
  }, [])

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match')
      return
    }
    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }

    setLoading(true)
    try {
      await api.post('/api/auth/register', {
        name: formData.name,
        rollNumber: formData.rollNumber,
        email: formData.email,
        departmentId: formData.departmentId || undefined,
        semester: Number(formData.semester),
        password: formData.password
      })

      setSuccessMsg('✅ Registration successful! Redirecting to login...')
      setTimeout(() => navigate('/login'), 1000)
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#04080F] text-white relative overflow-hidden">
      <Navbar />

      <div
        className="fixed inset-0 opacity-25 pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,200,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(0,200,255,0.03) 1px, transparent 1px)',
          backgroundSize: '55px 55px'
        }}
      />
      <div className="fixed right-[-80px] bottom-[-80px] w-[220px] h-[220px] bg-green-400/10 blur-[100px] rounded-full" />

      <div className="relative z-10 flex justify-center px-4 pt-20 pb-8">
        <div className="w-full max-w-[460px]">
          <div className="text-center mb-5">
            <div className="w-11 h-11 rounded-full bg-green-400/10 border border-green-400/20 flex items-center justify-center mx-auto mb-3">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#00FF94" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
              </svg>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">Create Account</h1>
            <p className="text-[#7C8DB5] text-xs mt-2">Student registration for FaceAttend</p>
          </div>

          <div className="bg-[#071225]/90 border border-white/10 rounded-3xl p-5 backdrop-blur-xl">
            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-300 text-xs rounded-xl px-3 py-2.5 mb-3">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs rounded-xl px-3 py-2.5 mb-3">
                {successMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-[#8B9BC7] mb-1.5">Full Name</label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="Enter full name"
                  required
                  className="w-full h-11 px-4 bg-black/70 border border-white/10 rounded-2xl text-sm text-white placeholder:text-gray-500 outline-none focus:border-cyan-400 transition-all"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8B9BC7] mb-1.5">Admission / Roll Number</label>
                  <input
                    type="text"
                    name="rollNumber"
                    value={formData.rollNumber}
                    onChange={handleChange}
                    placeholder="e.g. 2024PC0775"
                    required
                    className="w-full h-11 px-4 bg-black/70 border border-white/10 rounded-2xl text-sm text-white placeholder:text-gray-500 outline-none focus:border-cyan-400 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8B9BC7] mb-1.5">Semester</label>
                  <select
                    name="semester"
                    value={formData.semester}
                    onChange={handleChange}
                    className="w-full h-11 px-4 bg-black/70 border border-white/10 rounded-2xl text-sm text-white outline-none focus:border-cyan-400 transition-all"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                      <option key={sem} value={sem}>Semester {sem}</option>
                    ))}
                  </select>
                </div>
              </div>

              {departments.length > 0 && (
                <div>
                  <label className="block text-xs text-[#8B9BC7] mb-1.5">Department</label>
                  <select
                    name="departmentId"
                    value={formData.departmentId}
                    onChange={handleChange}
                    className="w-full h-11 px-4 bg-black/70 border border-white/10 rounded-2xl text-sm text-white outline-none focus:border-cyan-400 transition-all"
                  >
                    {departments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name} ({d.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs text-[#8B9BC7] mb-1.5">Email Address</label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="Enter email address"
                  required
                  className="w-full h-11 px-4 bg-black/70 border border-white/10 rounded-2xl text-sm text-white placeholder:text-gray-500 outline-none focus:border-cyan-400 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs text-[#8B9BC7] mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
                    placeholder="Min 6 characters"
                    required
                    className="w-full h-11 px-4 pr-12 bg-black/70 border border-white/10 rounded-2xl text-sm text-white placeholder:text-gray-500 outline-none focus:border-cyan-400 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <EyeIcon show={showPassword} />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#8B9BC7] mb-1.5">Confirm Password</label>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    name="confirmPassword"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    placeholder="Confirm password"
                    required
                    className="w-full h-11 px-4 pr-12 bg-black/70 border border-white/10 rounded-2xl text-sm text-white placeholder:text-gray-500 outline-none focus:border-cyan-400 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm(!showConfirm)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <EyeIcon show={showConfirm} />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className={`w-full h-11 rounded-2xl text-sm font-semibold transition-all duration-300 cursor-pointer ${
                  loading
                    ? 'bg-gray-600 cursor-not-allowed'
                    : 'bg-[#00FF94] text-black hover:scale-[1.01]'
                }`}
              >
                {loading ? 'Creating...' : 'Create Account'}
              </button>
            </form>

            <div className="text-center mt-5 text-xs text-[#7C8DB5]">
              Already have an account?{' '}
              <Link to="/login" className="text-cyan-400 hover:text-cyan-300 font-medium">
                Login here
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Register
