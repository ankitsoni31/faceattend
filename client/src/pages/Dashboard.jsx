import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../config/api'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'
import FaceRegister from '../components/FaceRegister'

const STATUS_BADGE = {
  present: { bg: 'rgba(0,255,148,0.1)', border: 'rgba(0,255,148,0.25)', color: '#00FF94', label: '✓ Present' },
  late:    { bg: 'rgba(240,219,79,0.1)', border: 'rgba(240,219,79,0.25)', color: '#F0DB4F', label: '⏱ Late' },
  excused: { bg: 'rgba(0,200,255,0.1)', border: 'rgba(0,200,255,0.25)', color: '#00C8FF', label: 'ℹ Excused' },
  absent:  { bg: 'rgba(255,68,68,0.1)', border: 'rgba(255,68,68,0.25)', color: '#FF4444', label: '✗ Absent' },
}

const Dashboard = () => {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [records, setRecords] = useState([])
  const [stats, setStats] = useState([])
  const [openSessions, setOpenSessions] = useState([])
  const [schedules, setSchedules] = useState([])
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [activeTab, setActiveTab] = useState('overview')

  // Password change state
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' })
  const [pwMsg, setPwMsg] = useState('')
  const [pwLoading, setPwLoading] = useState(false)

  const applyData = useCallback((recRes, statRes, sessRes, schedRes, notifRes) => {
    setErrorMsg('')
    setRecords(recRes.data || [])
    setStats(statRes.data || [])
    setOpenSessions(sessRes.data || [])
    setSchedules(schedRes.data || [])
    setNotifications(notifRes.data?.notifications || [])
    setUnreadCount(notifRes.data?.unreadCount || 0)
  }, [])

  const fetchData = useCallback(async () => {
    const uid = user?.id
    if (!uid) return
    try {
      const results = await Promise.all([
        api.get(`/api/attendance/student/${uid}`),
        api.get(`/api/attendance/stats/${uid}`),
        api.get('/api/sessions?status=open'),
        api.get('/api/schedules'),
        api.get('/api/notifications'),
      ])
      applyData(...results)
    } catch {
      setErrorMsg('Failed to load dashboard data. Please refresh.')
    } finally {
      setLoading(false)
    }
  }, [user, applyData])

  useEffect(() => {
    if (!user) {
      navigate('/login')
      return
    }
    let active = true
    Promise.all([
      api.get(`/api/attendance/student/${user.id}`),
      api.get(`/api/attendance/stats/${user.id}`),
      api.get('/api/sessions?status=open'),
      api.get('/api/schedules'),
      api.get('/api/notifications'),
    ])
      .then((results) => {
        if (active) applyData(...results)
      })
      .catch(() => {
        if (active) setErrorMsg('Failed to load dashboard data. Please refresh.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, navigate, applyData])

  const markAllRead = async () => {
    try {
      await api.patch('/api/notifications/read-all')
      setUnreadCount(0)
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
    } catch {
      // ignore
    }
  }

  const handlePasswordChange = async (e) => {
    e.preventDefault()
    setPwMsg('')
    setPwLoading(true)
    try {
      const res = await api.put('/api/auth/change-password', pwForm)
      setPwMsg(res.data.message)
      setPwForm({ currentPassword: '', newPassword: '' })
    } catch (err) {
      setPwMsg(err.response?.data?.message || '❌ Password update failed')
    } finally {
      setPwLoading(false)
    }
  }

  const totalAttended = stats.reduce((s, x) => s + x.attended, 0)
  const totalAbsent = stats.reduce((s, x) => s + x.absent, 0)
  const totalConducted = stats.reduce((s, x) => s + x.total, 0)
  const overallPct = totalConducted > 0 ? Math.round((totalAttended / totalConducted) * 100) : 0
  const lowSubjects = stats.filter((s) => s.isBelowThreshold)

  const todayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()]
  const todaySchedules = schedules.filter((sc) => sc.dayOfWeek === todayShort)

  const getStatusColor = (pct) => {
    if (pct >= 75) return '#00FF94'
    if (pct >= 60) return '#F0DB4F'
    return '#FF4444'
  }

  return (
    <div className="bg-[#04080F] min-h-screen text-white">
      <Navbar />

      <div className="fixed inset-0 pointer-events-none z-0 bg-[linear-gradient(rgba(0,200,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(0,200,255,0.025)_1px,transparent_1px)] bg-[size:64px_64px]" />
      <div className="fixed top-[-200px] left-[-100px] w-[600px] h-[600px] rounded-full bg-cyan-500/5 blur-[140px] pointer-events-none z-0" />

      <div className="relative z-10 max-w-6xl mx-auto px-4 md:px-8 pt-24 pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-cyan-400 mb-2">
              <span className="w-5 h-px bg-cyan-400" />
              Student Dashboard
            </div>
            <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-1">
              Welcome, <span className="text-cyan-400">{user?.name?.split(' ')[0]}</span> 👋
            </h1>
            <p className="text-slate-400 text-sm">
              Roll: {user?.rollNumber}
              {user?.department?.name ? ` · ${user.department.name}` : ''}
              {user?.semester ? ` · Sem ${user.semester}` : ''}
            </p>
          </div>
          <button
            onClick={() => navigate('/scan')}
            className="flex items-center justify-center gap-2 bg-cyan-400 text-[#04080F] font-semibold text-sm px-6 py-3 rounded-xl hover:opacity-90 transition-all cursor-pointer w-full sm:w-auto"
          >
            📷 Mark Attendance {openSessions.length > 0 && `(${openSessions.length} Live)`}
          </button>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mb-6 bg-red-500/10 border border-red-500/30 rounded-xl p-4 flex items-center justify-between text-sm text-red-300">
            <span>{errorMsg}</span>
            <button onClick={fetchData} className="text-xs px-3 py-1 rounded bg-red-500/20 cursor-pointer">
              Retry
            </button>
          </div>
        )}

        {/* Low Attendance Warning Banner */}
        {!loading && lowSubjects.length > 0 && (
          <div className="mb-6 bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3">
            <span className="text-xl">⚠️</span>
            <div className="text-sm">
              <p className="text-amber-300 font-semibold">
                Low Attendance Warning in {lowSubjects.length} subject(s)
              </p>
              <p className="text-slate-300 text-xs mt-1">
                {lowSubjects.map((s) => `${s.subject} (${s.percentage}%)`).join(' · ')}
              </p>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 mb-6 bg-[#0A1221] border border-cyan-500/10 rounded-xl p-1 w-full sm:w-fit overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'records', label: 'Records' },
            { id: 'alerts', label: `🔔 Alerts${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
            { id: 'face', label: '📸 Face & Security' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                activeTab === tab.id ? 'bg-cyan-400 text-[#04080F]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Live Open Sessions */}
            {openSessions.length > 0 && (
              <div className="bg-emerald-500/5 border border-emerald-500/25 rounded-2xl p-5">
                <h3 className="text-emerald-400 font-bold text-sm mb-3 uppercase tracking-wider">
                  🟢 Live Attendance Sessions Open Now
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {openSessions.map((s) => (
                    <div key={s._id} className="bg-[#04080F] border border-white/10 rounded-xl p-4 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-white font-semibold text-sm">{s.subject?.name}</p>
                        <p className="text-slate-400 text-xs mt-0.5">
                          {s.subject?.code} · By {s.conductedBy?.name}
                        </p>
                      </div>
                      {s.myAttendance ? (
                        <span className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                          ✓ {s.myAttendance.status}
                        </span>
                      ) : (
                        <button
                          onClick={() => navigate(`/scan?sessionId=${s._id}`)}
                          className="text-xs px-4 py-2 rounded-lg bg-cyan-400 text-[#04080F] font-semibold cursor-pointer hover:opacity-90"
                        >
                          Scan Now →
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Stats Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Overall %', value: `${overallPct}%`, color: getStatusColor(overallPct) },
                { label: 'Attended', value: totalAttended, color: '#00FF94' },
                { label: 'Absent', value: totalAbsent, color: '#FF4444' },
                { label: 'Total Conducted', value: totalConducted, color: '#00C8FF' },
              ].map((s, i) => (
                <div key={i} className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-4">
                  <div className="text-xs text-slate-400 mb-2">{s.label}</div>
                  <div className="text-2xl md:text-3xl font-black tracking-tight" style={{ color: s.color }}>
                    {loading ? '...' : s.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Subject Stats */}
              <div className="lg:col-span-2 bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
                <h3 className="text-white font-bold mb-5">Subject-wise Attendance</h3>
                {loading ? (
                  <p className="text-slate-400 text-sm">Loading...</p>
                ) : stats.length === 0 ? (
                  <div className="text-center py-10">
                    <p className="text-slate-500 text-sm">No enrolled subjects or attendance records yet</p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {stats.map((s) => (
                      <div key={s.subjectId} className="bg-[#04080F] border border-white/5 rounded-xl p-4">
                        <div className="flex justify-between items-center mb-2">
                          <div>
                            <span className="text-sm text-white font-semibold">{s.subject}</span>
                            <span className="ml-2 text-xs text-cyan-400">{s.code}</span>
                            {!s.isActive && <span className="ml-2 text-[10px] text-slate-500">(Archived)</span>}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs text-slate-400">{s.attended}/{s.total} classes</span>
                            <span className="text-base font-bold" style={{ color: getStatusColor(s.percentage) }}>
                              {s.percentage}%
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 bg-white/10 rounded-full overflow-hidden mb-2.5">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${s.percentage}%`, background: getStatusColor(s.percentage) }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <div className="flex gap-3">
                            <span className="text-emerald-400">P: {s.present}</span>
                            <span className="text-amber-300">L: {s.late}</span>
                            <span className="text-red-400">A: {s.absent}</span>
                            <span className="text-cyan-400">E: {s.excused}</span>
                          </div>
                          {s.total > 0 && (
                            s.isBelowThreshold ? (
                              <span className="text-amber-400">
                                ⚠️ Attend next {s.neededForThreshold} class(es) for {s.threshold}%
                              </span>
                            ) : (
                              <span className="text-emerald-400/80">
                                Safe margin: can miss {s.safeToMiss} class(es)
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Today's Schedule */}
              <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
                <h3 className="text-white font-bold mb-4">Today's Timetable ({todayShort})</h3>
                {todaySchedules.length === 0 ? (
                  <p className="text-slate-500 text-sm py-6 text-center">No scheduled lectures today</p>
                ) : (
                  <div className="space-y-3">
                    {todaySchedules.map((sc) => (
                      <div key={sc._id} className="bg-[#04080F] border border-white/5 rounded-xl p-3.5">
                        <p className="text-white text-sm font-semibold">{sc.subject?.name}</p>
                        <p className="text-cyan-400 text-xs mt-1">
                          🕐 {sc.startTime} – {sc.endTime} {sc.room && `· ${sc.room}`}
                        </p>
                        {sc.subject?.teacher?.name && (
                          <p className="text-slate-500 text-xs mt-1">Faculty: {sc.subject.teacher.name}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* RECORDS TAB */}
        {activeTab === 'records' && (
          <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
            <h3 className="text-white font-bold mb-5">Attendance Log ({records.length})</h3>
            {loading ? (
              <p className="text-slate-400 text-sm">Loading...</p>
            ) : records.length === 0 ? (
              <div className="text-center py-10">
                <p className="text-slate-500 text-sm">No records found</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10">
                      {['Date', 'Subject', 'Time', 'Method', 'Confidence', 'Status'].map((h) => (
                        <th key={h} className="text-left text-xs text-slate-400 uppercase tracking-wider pb-3 pr-4 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {records.map((r) => {
                      const badge = STATUS_BADGE[r.status] || STATUS_BADGE.present
                      return (
                        <tr key={r._id} className="hover:bg-white/5 transition-colors">
                          <td className="py-3 pr-4 text-slate-300">{r.date}</td>
                          <td className="py-3 pr-4 text-white font-medium">{r.subject?.name || 'Subject'}</td>
                          <td className="py-3 pr-4 text-slate-400">{r.time}</td>
                          <td className="py-3 pr-4 text-xs text-slate-400 capitalize">
                            {(r.markedMethod || 'face_scan').replace('_', ' ')}
                          </td>
                          <td className="py-3 pr-4 text-emerald-400">
                            {r.confidence > 0 ? `${r.confidence}%` : '—'}
                          </td>
                          <td className="py-3">
                            <span
                              className="px-2.5 py-1 rounded-full text-xs font-medium"
                              style={{
                                background: badge.bg,
                                border: `1px solid ${badge.border}`,
                                color: badge.color,
                              }}
                            >
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ALERTS TAB */}
        {activeTab === 'alerts' && (
          <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-white font-bold">Notifications ({notifications.length})</h3>
              {unreadCount > 0 && (
                <button
                  onClick={markAllRead}
                  className="text-xs px-3 py-1.5 rounded-lg border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                >
                  Mark all read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-slate-500 text-sm text-center py-8">No notifications yet</p>
            ) : (
              <div className="space-y-3">
                {notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`p-4 rounded-xl border ${
                      n.isRead ? 'bg-[#04080F] border-white/5' : 'bg-cyan-500/5 border-cyan-500/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="text-white text-sm font-semibold">{n.title}</p>
                      <span className="text-[11px] text-slate-500">
                        {new Date(n.createdAt).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <p className="text-slate-400 text-xs">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* FACE & SECURITY TAB */}
        {activeTab === 'face' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <FaceRegister />

            <div className="bg-[#0A1221] border border-cyan-500/15 rounded-2xl p-6 h-fit">
              <h3 className="text-white font-bold text-base mb-1">Change Password</h3>
              <p className="text-slate-400 text-xs mb-5">Update your account login password</p>

              {pwMsg && (
                <div className="mb-4 p-3 rounded-xl text-xs bg-white/5 border border-white/10 text-slate-200">
                  {pwMsg}
                </div>
              )}

              <form onSubmit={handlePasswordChange} className="space-y-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5 uppercase tracking-wider">
                    Current Password
                  </label>
                  <input
                    type="password"
                    value={pwForm.currentPassword}
                    onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                    required
                    className="w-full px-4 py-3 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white outline-none focus:border-cyan-500/50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5 uppercase tracking-wider">
                    New Password (min 6 chars)
                  </label>
                  <input
                    type="password"
                    value={pwForm.newPassword}
                    onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                    required
                    minLength={6}
                    className="w-full px-4 py-3 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white outline-none focus:border-cyan-500/50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pwLoading}
                  className="w-full py-3 rounded-xl text-sm font-semibold bg-cyan-400 text-[#04080F] hover:opacity-90 cursor-pointer"
                >
                  {pwLoading ? 'Updating...' : '🔒 Update Password'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default Dashboard
