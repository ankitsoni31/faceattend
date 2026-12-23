import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../config/api'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'

const features = [
  {
    icon: 'M3 4h18v16H3zM16 2v4M8 2v4M3 10h18',
    title: 'Session-Based Attendance',
    desc: 'Faculty open and close live lecture sessions. Students who miss a session are automatically marked absent for accurate records.',
    green: true,
  },
  {
    icon: 'M18 20V10M12 20V4M6 20v-6',
    title: '75% Compliance & Alerts',
    desc: 'Real-time subject-wise attendance tracking with low-attendance alerts, defaulter lists, and CSV reports.',
    green: false,
  },
  {
    icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    title: 'Privacy-First Biometrics',
    desc: 'Face verification runs locally inside your browser. Raw camera video or photos are never uploaded to any server.',
    green: true,
  },
]

const steps = [
  {
    num: '01',
    title: 'Create Student Account',
    desc: 'Register with your full name, admission number, department, semester, and official email.',
    icon: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
  },
  {
    num: '02',
    title: '3-Pose Face Setup',
    desc: 'Go to Dashboard → Face & Security and complete the quick 3-angle face capture once.',
    icon: 'M12 12c2.7 0 4-1.3 4-4s-1.3-4-4-4-4 1.3-4 4 1.3 4 4 4zm0 2c-4 0-8 2-8 4v1h16v-1c0-2-4-4-8-4z',
  },
  {
    num: '03',
    title: 'Join Open Session',
    desc: 'When your faculty opens a class session, scan your face on your own device or the classroom kiosk.',
    icon: 'M3 4h18v16H3zM16 2v4M8 2v4M3 10h18',
  },
  {
    num: '04',
    title: 'Track 75% Status',
    desc: 'View subject-wise counts, daily timetable slots, late/absent logs, and threshold alerts anytime.',
    icon: 'M22 11.08V12a10 10 0 11-5.93-9.14M22 4L12 14.01l-3-3',
  },
]

const Home = () => {
  const { user } = useAuth()
  const [portalStats, setPortalStats] = useState({ departments: null, subjects: null, threshold: 75 })

  useEffect(() => {
    let active = true
    Promise.all([api.get('/api/departments'), api.get('/api/subjects')])
      .then(([deptRes, subRes]) => {
        if (!active) return
        const depts = deptRes.data || []
        const subs = subRes.data || []
        setPortalStats({
          departments: depts.length,
          subjects: subs.length,
          threshold: depts[0]?.minAttendancePercentage || 75,
        })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const isStaff = user?.role === 'admin' || user?.role === 'teacher'
  const portalHomePath = isStaff ? '/admin' : '/dashboard'

  return (
    <div className="bg-[#04080F] min-h-screen text-white overflow-x-hidden">
      <Navbar />

      {/* Background grid */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,200,255,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(0,200,255,0.025) 1px,transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Glow orbs */}
      <div
        className="fixed top-[-250px] left-[-150px] w-[700px] h-[700px] rounded-full pointer-events-none z-0"
        style={{ background: 'rgba(0,200,255,0.055)', filter: 'blur(140px)' }}
      />
      <div
        className="fixed bottom-[-200px] right-[-100px] w-[500px] h-[500px] rounded-full pointer-events-none z-0"
        style={{ background: 'rgba(0,255,148,0.04)', filter: 'blur(130px)' }}
      />

      {/* ── HERO ── */}
      <section className="relative z-10 min-h-screen flex flex-col items-center justify-center text-center px-6 pt-24 pb-16">
        <div
          className="inline-flex items-center gap-2 border rounded-full px-4 py-1.5 text-xs font-medium mb-8"
          style={{
            background: 'rgba(0,200,255,0.08)',
            borderColor: 'rgba(0,200,255,0.2)',
            color: '#00C8FF',
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Campus Biometric Attendance Portal
        </div>

        <h1
          className="font-black tracking-tighter leading-[1] mb-6"
          style={{ fontSize: 'clamp(48px,7.5vw,86px)' }}
        >
          Smart Campus
          <br />
          <span
            style={{
              color: 'transparent',
              WebkitTextStroke: '1.5px rgba(0,200,255,0.35)',
            }}
          >
            Attendance
          </span>
        </h1>

        <p className="max-w-lg text-slate-400 text-base md:text-lg font-light leading-relaxed mb-10">
          Verified student attendance through real-time face recognition, live lecture sessions,
          and automated 75% compliance tracking.
        </p>

        <div className="flex gap-3 flex-wrap justify-center mb-16">
          {user ? (
            <>
              <Link
                to={portalHomePath}
                className="flex items-center gap-2 font-semibold text-sm px-7 py-3.5 rounded-lg transition-all hover:opacity-90 hover:-translate-y-0.5"
                style={{ background: '#00C8FF', color: '#04080F' }}
              >
                {isStaff ? 'Open Admin Panel →' : 'Open Student Dashboard →'}
              </Link>
              <Link
                to="/scan"
                className="flex items-center gap-2 text-sm px-7 py-3.5 rounded-lg transition-all hover:bg-white/5"
                style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
              >
                📷 {isStaff ? 'Open Classroom Kiosk' : 'Mark Attendance'}
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="flex items-center gap-2 font-semibold text-sm px-7 py-3.5 rounded-lg transition-all hover:opacity-90 hover:-translate-y-0.5"
                style={{ background: '#00C8FF', color: '#04080F' }}
              >
                Student / Staff Login →
              </Link>
              <Link
                to="/register"
                className="flex items-center gap-2 text-sm px-7 py-3.5 rounded-lg transition-all hover:bg-white/5"
                style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
              >
                New Student Registration
              </Link>
            </>
          )}
        </div>

        {/* Real Portal Summary Metrics */}
        <div className="flex flex-wrap gap-8 md:gap-14 justify-center">
          {[
            {
              num: portalStats.departments !== null ? String(portalStats.departments) : '—',
              unit: '',
              label: 'Active Departments',
            },
            {
              num: portalStats.subjects !== null ? String(portalStats.subjects) : '—',
              unit: '',
              label: 'Active Subjects',
            },
            {
              num: String(portalStats.threshold),
              unit: '%',
              label: 'Minimum Attendance Rule',
            },
            {
              num: '3',
              unit: '-Pose',
              label: 'Biometric Verification',
            },
          ].map((s, i) => (
            <div key={i} className="text-center">
              <div className="text-3xl font-bold tracking-tight leading-none">
                {s.num}
                <span style={{ color: '#00C8FF' }}>{s.unit}</span>
              </div>
              <div className="text-xs text-slate-500 mt-1.5">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── PORTAL CAPABILITIES ── */}
      <section className="relative z-10 max-w-6xl mx-auto px-6 md:px-12 py-20" id="features">
        <div className="flex items-center gap-3 text-xs uppercase tracking-widest mb-3" style={{ color: '#00C8FF' }}>
          <span className="w-5 h-px" style={{ background: '#00C8FF' }} />
          Campus Portal Modules
        </div>
        <h2
          className="font-black tracking-tighter text-white mb-12 max-w-xl leading-tight"
          style={{ fontSize: 'clamp(30px,4vw,44px)' }}
        >
          Built for real{' '}
          <span style={{ color: '#00C8FF' }}>academic attendance</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Primary Biometric Verification Card */}
          <div
            className="md:col-span-2 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-1"
            style={{ background: '#0A1221', border: '1px solid rgba(0,200,255,0.1)' }}
          >
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center mb-5"
              style={{ background: 'rgba(0,200,255,0.1)', border: '1px solid rgba(0,200,255,0.18)' }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00C8FF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="3" />
                <path d="M3 3h3v3M18 3h3v3M3 21h3v-3M18 21h3v-3" />
              </svg>
            </div>
            <h3 className="text-white font-bold text-lg mb-2">
              3-Pose Verification &amp; Liveness Check
            </h3>
            <p className="text-slate-400 text-sm leading-relaxed mb-6">
              Supports both personal student scanning and classroom kiosk mode. Requires 3 consistent facial frames plus natural blink or head motion before marking attendance.
            </p>

            <div
              className="rounded-xl h-40 flex items-center justify-center relative overflow-hidden"
              style={{ background: '#000', border: '1px solid rgba(0,200,255,0.12)' }}
            >
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    'linear-gradient(rgba(0,200,255,0.04) 1px,transparent 1px),linear-gradient(90deg,rgba(0,200,255,0.04) 1px,transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
              />
              <div
                className="absolute left-0 right-0 h-px"
                style={{
                  background: 'linear-gradient(90deg,transparent,#00FF94,transparent)',
                  animation: 'scanMove 2s linear infinite',
                }}
              />
              <div
                className="relative z-10 w-16 h-16 rounded-full flex items-center justify-center"
                style={{ border: '2px solid #00FF94', animation: 'pulse 2s ease-in-out infinite' }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#00FF94" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                </svg>
              </div>
              <div className="absolute top-2 left-2 w-3 h-3" style={{ borderTop: '2px solid #00C8FF', borderLeft: '2px solid #00C8FF' }} />
              <div className="absolute top-2 right-2 w-3 h-3" style={{ borderTop: '2px solid #00C8FF', borderRight: '2px solid #00C8FF' }} />
              <div className="absolute bottom-2 left-2 w-3 h-3" style={{ borderBottom: '2px solid #00C8FF', borderLeft: '2px solid #00C8FF' }} />
              <div className="absolute bottom-2 right-2 w-3 h-3" style={{ borderBottom: '2px solid #00C8FF', borderRight: '2px solid #00C8FF' }} />
            </div>
          </div>

          {features.map((f, i) => (
            <div
              key={i}
              className="rounded-2xl p-7 transition-all duration-300 hover:-translate-y-1"
              style={{ background: '#0A1221', border: '1px solid rgba(0,200,255,0.1)' }}
            >
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center mb-5"
                style={{
                  background: f.green ? 'rgba(0,255,148,0.08)' : 'rgba(0,200,255,0.08)',
                  border: f.green ? '1px solid rgba(0,255,148,0.18)' : '1px solid rgba(0,200,255,0.18)',
                }}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={f.green ? '#00FF94' : '#00C8FF'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={f.icon} />
                </svg>
              </div>
              <h3 className="text-white font-bold text-base mb-2">{f.title}</h3>
              <p className="text-slate-400 text-sm leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── WORKFLOW ── */}
      <section className="relative z-10 max-w-6xl mx-auto px-6 md:px-12 py-20" id="how">
        <div className="flex items-center gap-3 text-xs uppercase tracking-widest mb-3" style={{ color: '#00C8FF' }}>
          <span className="w-5 h-px" style={{ background: '#00C8FF' }} />
          Student Workflow
        </div>
        <h2
          className="font-black tracking-tighter text-white mb-12 leading-tight"
          style={{ fontSize: 'clamp(30px,4vw,44px)' }}
        >
          Four steps to <span style={{ color: '#00C8FF' }}>mark attendance</span>
        </h2>

        <div
          className="grid grid-cols-1 md:grid-cols-4 rounded-2xl overflow-hidden"
          style={{ background: '#0A1221', border: '1px solid rgba(0,200,255,0.1)' }}
        >
          {steps.map((s, i) => (
            <div
              key={i}
              className="p-7 transition-all hover:bg-[#0F1A2E]"
              style={{ borderRight: i < 3 ? '1px solid rgba(0,200,255,0.08)' : 'none' }}
            >
              <div className="text-xs tracking-widest mb-4 flex items-center gap-3" style={{ color: '#00C8FF' }}>
                {s.num}
                <span className="flex-1 h-px" style={{ background: 'rgba(0,200,255,0.15)' }} />
              </div>
              <div className="w-9 h-9 rounded-lg flex items-center justify-center mb-4" style={{ background: 'rgba(0,200,255,0.08)' }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#00C8FF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={s.icon} />
                </svg>
              </div>
              <h3 className="text-white font-bold text-sm mb-2">{s.title}</h3>
              <p className="text-slate-400 text-xs leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── PORTAL ACCESS CTA ── */}
      <section className="relative z-10 text-center px-6 py-20">
        <div
          className="inline-flex items-center gap-2 border rounded-full px-4 py-1.5 text-xs font-medium mb-6"
          style={{ background: 'rgba(0,200,255,0.08)', borderColor: 'rgba(0,200,255,0.2)', color: '#00C8FF' }}
        >
          Academic Year 2026–27
        </div>
        <h2
          className="font-black tracking-tighter text-white mb-5 leading-tight"
          style={{ fontSize: 'clamp(32px,4.5vw,52px)' }}
        >
          Access your <span style={{ color: '#00C8FF' }}>attendance portal</span>
        </h2>
        <p className="text-slate-400 font-light text-base mb-10 max-w-md mx-auto">
          Students can register their 3-pose face profile and monitor subject percentages. Faculty can manage live sessions and attendance reports.
        </p>
        <div className="flex gap-3 justify-center flex-wrap">
          {user ? (
            <Link
              to={portalHomePath}
              className="flex items-center gap-2 font-semibold text-sm px-8 py-3.5 rounded-lg hover:opacity-90 hover:-translate-y-0.5 transition-all"
              style={{ background: '#00C8FF', color: '#04080F' }}
            >
              Go to {isStaff ? 'Admin Panel' : 'Dashboard'} →
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="flex items-center gap-2 font-semibold text-sm px-8 py-3.5 rounded-lg hover:opacity-90 hover:-translate-y-0.5 transition-all"
                style={{ background: '#00C8FF', color: '#04080F' }}
              >
                Login to Portal →
              </Link>
              <Link
                to="/register"
                className="text-sm px-8 py-3.5 rounded-lg transition-all hover:bg-white/5"
                style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#fff' }}
              >
                Student Registration
              </Link>
            </>
          )}
        </div>
      </section>

      {/* ── INSTITUTIONAL FOOTER ── */}
      <footer className="relative z-10 border-t border-cyan-500/10 bg-[#04080F]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <span className="text-base font-black text-white">
              Face<span className="text-cyan-400">Attend</span>
            </span>
            <span className="text-xs text-slate-500">· Campus Attendance Management Portal</span>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-400">
            <Link to="/login" className="hover:text-cyan-400 transition-colors">
              Portal Login
            </Link>
            <Link to="/register" className="hover:text-cyan-400 transition-colors">
              Student Signup
            </Link>
            <Link to="/admin-register" className="hover:text-amber-400 transition-colors">
              Faculty / Staff
            </Link>
          </div>
        </div>
      </footer>

      <style>{`
        @keyframes scanMove {
          0%   { top: 15%; }
          100% { top: 85%; }
        }
        @keyframes pulse {
          0%, 100% { border-color: #00FF94; }
          50%      { border-color: rgba(0,255,148,0.3); }
        }
      `}</style>
    </div>
  )
}

export default Home
