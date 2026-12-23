import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { api } from '../config/api'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'
import {
  loadFaceModels,
  analyzeSingleFace,
  drawFaceOverlay,
  clearOverlay,
  buildFaceMatcher,
} from '../utils/faceAI'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const Scan = () => {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const videoRef = useRef(null)
  const overlayRef = useRef(null)
  const streamRef = useRef(null)
  const scanningRef = useRef(false)

  const [modelsLoaded, setModelsLoaded] = useState(false)
  const [cameraOn, setCameraOn] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [livenessEnabled, setLivenessEnabled] = useState(true)
  const [facingMode, setFacingMode] = useState('user')

  const [sessions, setSessions] = useState([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [profiles, setProfiles] = useState([])

  const [status, setStatus] = useState('idle') // idle | scanning | matched | marked | notfound
  const [verifyProgress, setVerifyProgress] = useState(0) // 0..3 frames
  const [matchedUser, setMatchedUser] = useState(null)
  const [confidence, setConfidence] = useState(0)
  const [livenessPassed, setLivenessPassed] = useState(false)
  const [alreadyMarked, setAlreadyMarked] = useState(false)
  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState('')
  const [sessionMarks, setSessionMarks] = useState([])

  const isStaff = user?.role === 'admin' || user?.role === 'teacher'

  const stopCamera = () => {
    scanningRef.current = false
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    clearOverlay(overlayRef.current)
    setCameraOn(false)
    setScanning(false)
    setVerifyProgress(0)
  }

  useEffect(() => {
    if (!user) {
      navigate('/login')
      return
    }

    let active = true
    const init = async () => {
      try {
        setMessage('Loading AI face recognition models...')
        setMessageType('info')
        await loadFaceModels()
        if (!active) return
        setModelsLoaded(true)
        setMessage('')
      } catch {
        if (active) {
          setMessage('❌ Failed to load AI models.')
          setMessageType('error')
        }
      }
    }
    init()

    return () => {
      active = false
      stopCamera()
    }
  }, [user, navigate])

  const loadOpenSessions = useCallback(async () => {
    try {
      const res = await api.get('/api/sessions?status=open')
      const list = res.data || []
      setSessions(list)

      const paramId = searchParams.get('sessionId')
      if (paramId && list.some((s) => s._id === paramId)) {
        setSelectedSessionId(paramId)
      } else if (list.length > 0) {
        setSelectedSessionId((prev) => (list.some((s) => s._id === prev) ? prev : list[0]._id))
      } else {
        setSelectedSessionId('')
      }
    } catch {
      setMessage('❌ Failed to load open attendance sessions.')
      setMessageType('error')
    } finally {
      setSessionsLoading(false)
    }
  }, [searchParams])

  useEffect(() => {
    if (!user) return
    let active = true
    api
      .get('/api/sessions?status=open')
      .then((res) => {
        if (!active) return
        const list = res.data || []
        setSessions(list)
        const paramId = searchParams.get('sessionId')
        if (paramId && list.some((s) => s._id === paramId)) {
          setSelectedSessionId(paramId)
        } else if (list.length > 0) {
          setSelectedSessionId((prev) => (list.some((s) => s._id === prev) ? prev : list[0]._id))
        } else {
          setSelectedSessionId('')
        }
      })
      .catch(() => {
        if (active) {
          setMessage('❌ Failed to load open attendance sessions.')
          setMessageType('error')
        }
      })
      .finally(() => {
        if (active) setSessionsLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, searchParams])

  // Load face descriptors (and existing marks for staff) whenever selected session changes
  useEffect(() => {
    if (!selectedSessionId) return
    let active = true
    api
      .get(`/api/faces/descriptors?sessionId=${selectedSessionId}`)
      .then((res) => {
        if (active) setProfiles(res.data || [])
      })
      .catch(() => {
        if (active) setProfiles([])
      })

    if (isStaff) {
      api
        .get(`/api/attendance/all?sessionId=${selectedSessionId}`)
        .then((res) => {
          if (active) setSessionMarks(res.data || [])
        })
        .catch(() => {
          if (active) setSessionMarks([])
        })
    }
    return () => {
      active = false
    }
  }, [selectedSessionId, isStaff])

  const activeProfiles = selectedSessionId ? profiles : []

  // Live preview overlay while camera is on & idle
  useEffect(() => {
    if (!cameraOn || !modelsLoaded || scanning) return
    let cancelled = false
    let timerId = null

    const previewLoop = async () => {
      if (cancelled || scanningRef.current || !videoRef.current || videoRef.current.readyState < 2) {
        if (!cancelled) timerId = setTimeout(previewLoop, 280)
        return
      }
      try {
        const res = await analyzeSingleFace(videoRef.current)
        if (!cancelled && !scanningRef.current) {
          if (res.detection) {
            drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
              color: res.ok ? '#00C8FF' : '#F0DB4F',
              label: res.ok ? `Ready (${res.qualityScore}%)` : 'Adjust Face',
              showLandmarks: true,
              mirror: facingMode === 'user',
            })
          } else {
            clearOverlay(overlayRef.current)
          }
        }
      } catch {
        // Ignore transient frame errors
      }
      if (!cancelled) timerId = setTimeout(previewLoop, 250)
    }

    timerId = setTimeout(previewLoop, 250)
    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [cameraOn, modelsLoaded, scanning, facingMode])

  const startCamera = async (mode = facingMode) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      setCameraOn(true)
      setStatus('idle')
      setMatchedUser(null)
      setAlreadyMarked(false)
      setMessage('Camera started — click Verify & Mark Attendance')
      setMessageType('info')
    } catch {
      setMessage('❌ Camera access denied.')
      setMessageType('error')
    }
  }

  const switchCamera = async () => {
    const newMode = facingMode === 'user' ? 'environment' : 'user'
    setFacingMode(newMode)
    stopCamera()
    setTimeout(() => startCamera(newMode), 250)
  }

  const selectedSession = sessions.find((s) => s._id === selectedSessionId) || null

  const scanFace = async () => {
    if (!modelsLoaded || !cameraOn || scanning) return
    if (!selectedSession) {
      setMessage('❌ No open class session selected.')
      setMessageType('error')
      return
    }
    if (activeProfiles.length === 0) {
      setStatus('notfound')
      setMessage(
        user.role === 'student'
          ? '❌ You have not registered your face yet. Go to Dashboard → Face tab first.'
          : '❌ No registered face profiles found for enrolled students.'
      )
      setMessageType('error')
      return
    }

    const faceMatcher = buildFaceMatcher(activeProfiles, 0.45)
    if (!faceMatcher) {
      setStatus('notfound')
      setMessage('❌ No valid face profiles loaded.')
      setMessageType('error')
      return
    }

    scanningRef.current = true
    setScanning(true)
    setStatus('scanning')
    setVerifyProgress(0)
    setAlreadyMarked(false)
    setLivenessPassed(false)
    setMessage(
      livenessEnabled
        ? '🔍 Verifying 3 AI frames — blink naturally or hold steady...'
        : '🔍 Verifying 3 AI frames...'
    )
    setMessageType('info')

    try {
      const matchedSamples = []
      const earSamples = []
      const nosePoints = []
      let lastReason = 'No face detected. Look directly at the camera.'

      for (let attempt = 0; attempt < 12; attempt++) {
        if (!scanningRef.current || !videoRef.current) break

        const res = await analyzeSingleFace(videoRef.current)
        if (!res.ok) {
          lastReason = res.reason
          if (res.detection) {
            drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
              color: '#F0DB4F',
              label: 'Adjust Face',
              showLandmarks: true,
              mirror: facingMode === 'user',
            })
          }
          await sleep(220)
          continue
        }

        const bestMatch = faceMatcher.findBestMatch(new Float32Array(res.descriptor))
        if (bestMatch.label === 'unknown') {
          lastReason = 'Face not recognized. Please register your face or improve lighting.'
          drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
            color: '#FF4444',
            label: 'Unknown Face',
            showLandmarks: true,
            mirror: facingMode === 'user',
          })
          await sleep(220)
          continue
        }

        if (user.role === 'student' && String(bestMatch.label) !== String(user.id)) {
          lastReason = 'Face does not match the logged-in student account.'
          drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
            color: '#FF4444',
            label: 'Account Mismatch',
            showLandmarks: true,
            mirror: facingMode === 'user',
          })
          await sleep(220)
          continue
        }

        earSamples.push(res.ear)
        nosePoints.push(res.noseTip)
        matchedSamples.push({
          userId: bestMatch.label,
          distance: bestMatch.distance,
          confidence: Math.round((1 - bestMatch.distance) * 100),
          detection: res.detection,
        })

        // Keep only consensus frames matching the latest candidate
        const consistent = matchedSamples.filter((m) => m.userId === bestMatch.label)
        setVerifyProgress(Math.min(3, consistent.length))

        const candidate = activeProfiles.find((p) => String(p.userId) === String(bestMatch.label))
        drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
          color: '#00FF94',
          label: `${candidate?.name || 'Matched'} (${consistent.length}/3)`,
          showLandmarks: true,
          mirror: facingMode === 'user',
        })

        if (consistent.length >= 3) {
          // Evaluate liveness (blink OR subtle natural head motion across frames)
          const minEar = Math.min(...earSamples)
          const maxEar = Math.max(...earSamples)
          const earBlink = maxEar - minEar >= 0.025 || minEar < 0.23
          let maxShift = 0
          for (let i = 1; i < nosePoints.length; i++) {
            const d = Math.hypot(
              nosePoints[i].x - nosePoints[0].x,
              nosePoints[i].y - nosePoints[0].y
            )
            if (d > maxShift) maxShift = d
          }
          const motionOk = maxShift >= 3.0
          const isLive = earBlink || motionOk

          if (livenessEnabled && !isLive && attempt < 11) {
            setMessage('👁️ Face matched! Blink once or move head slightly to confirm liveness...')
            setMessageType('info')
            await sleep(250)
            continue
          }

          if (livenessEnabled && !isLive) {
            setStatus('notfound')
            setMessage('⚠️ Liveness check did not detect blink or natural movement. Please blink and retry.')
            setMessageType('warning')
            scanningRef.current = false
            setScanning(false)
            return
          }

          const avgConf = Math.round(
            consistent.reduce((sum, s) => sum + s.confidence, 0) / consistent.length
          )
          setMatchedUser(candidate)
          setConfidence(avgConf)
          setLivenessPassed(isLive)
          setStatus('matched')

          await markAttendance(candidate, avgConf, isLive)
          scanningRef.current = false
          setScanning(false)
          return
        }

        await sleep(220)
      }

      setStatus('notfound')
      setMessage(`❌ ${lastReason}`)
      setMessageType('error')
    } catch {
      setStatus('idle')
      setMessage('❌ Scan failed. Please try again.')
      setMessageType('error')
    } finally {
      scanningRef.current = false
      setScanning(false)
    }
  }

  const markAttendance = async (person, conf, liveOk) => {
    try {
      const res = await api.post('/api/attendance/mark', {
        sessionId: selectedSession._id,
        studentId: person.userId,
        confidence: conf,
        livenessVerified: liveOk,
      })

      const att = res.data.attendance
      setStatus('marked')
      setMessage(
        `🎉 ${person.name} marked ${att?.status === 'late' ? 'LATE' : 'PRESENT'} for ${selectedSession.subject?.name} (${conf}% match)!`
      )
      setMessageType('success')

      if (isStaff) {
        api
          .get(`/api/attendance/all?sessionId=${selectedSession._id}`)
          .then((r) => setSessionMarks(r.data || []))
          .catch(() => {})
      } else {
        loadOpenSessions()
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to mark attendance.'
      if (msg.toLowerCase().includes('already marked')) {
        setAlreadyMarked(true)
        setStatus('marked')
        setMessage(`⚠️ Attendance already marked for ${selectedSession.subject?.name} in this session.`)
        setMessageType('warning')
      } else {
        setStatus('notfound')
        setMessage(`❌ ${msg}`)
        setMessageType('error')
      }
    }
  }

  const getStatusColor = () => {
    if (status === 'matched' || status === 'marked') return '#00FF94'
    if (status === 'notfound') return '#FF4444'
    if (status === 'scanning') return '#00C8FF'
    return '#5A6E92'
  }

  const getStatusText = () => {
    if (status === 'scanning') return `Verifying (${verifyProgress}/3)`
    if (status === 'matched') return 'Face Matched!'
    if (status === 'marked') return alreadyMarked ? 'Already Marked' : 'Attendance Marked!'
    if (status === 'notfound') return 'Not Verified'
    return 'Ready'
  }

  const getMessageStyle = () => {
    switch (messageType) {
      case 'success':
        return 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
      case 'error':
        return 'bg-red-500/10 border-red-500/30 text-red-400'
      case 'warning':
        return 'bg-amber-500/10 border-amber-500/30 text-amber-400'
      default:
        return 'bg-white/5 border-white/10 text-slate-300'
    }
  }

  return (
    <div className="bg-[#04080F] min-h-screen text-white">
      <Navbar />

      <div className="fixed inset-0 pointer-events-none z-0 bg-[linear-gradient(rgba(0,200,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(0,200,255,0.025)_1px,transparent_1px)] bg-[size:64px_64px]" />
      <div className="fixed top-[-200px] left-[-100px] w-[600px] h-[600px] rounded-full bg-cyan-500/5 blur-[140px] pointer-events-none z-0" />

      <div className="relative z-10 max-w-6xl mx-auto px-4 md:px-8 pt-24 pb-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-cyan-400 mb-2">
              <span className="w-5 h-px bg-cyan-400" />
              {isStaff ? 'Classroom Scanner (Admin / Faculty)' : 'Self-Attendance Face Scan'}
            </div>
            <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-1">
              {isStaff ? 'Scan ' : 'Mark Your '}
              <span className="text-cyan-400">{isStaff ? 'Students (Kiosk)' : 'Attendance'}</span>
            </h1>
            <p className="text-slate-400 text-sm">
              {isStaff
                ? 'Select an open session and let enrolled students scan sequentially'
                : 'Select an open class session, verify 3 AI frames + blink liveness'}
            </p>
          </div>
          <button
            onClick={loadOpenSessions}
            className="self-start sm:self-auto px-4 py-2 rounded-xl text-xs border border-white/10 text-slate-300 hover:border-cyan-500/40 hover:text-white cursor-pointer"
          >
            🔄 Refresh Open Sessions
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {/* Open Session Selector */}
            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <label className="text-sm text-slate-400 font-medium">
                  Active Open Class Sessions ({sessions.length})
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={livenessEnabled}
                    onChange={(e) => setLivenessEnabled(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  Blink / Motion Liveness Check
                </label>
              </div>

              {sessionsLoading ? (
                <p className="text-slate-500 text-sm animate-pulse">Checking open sessions...</p>
              ) : sessions.length === 0 ? (
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-sm">
                  <p className="text-amber-400 font-semibold">No live attendance session is open right now!</p>
                  <p className="text-slate-400 text-xs mt-1">
                    {isStaff
                      ? `Go to the ${user?.role === 'admin' ? 'Admin' : 'Faculty'} Panel Overview tab to open a class session first.`
                      : 'Ask your teacher or admin to open the class session before scanning.'}
                  </p>
                  {isStaff && (
                    <Link
                      to="/admin"
                      className="inline-block mt-3 text-xs px-3 py-1.5 rounded-lg bg-amber-400 text-[#04080F] font-semibold"
                    >
                      Open Session in Panel →
                    </Link>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sessions.map((sess) => {
                    const marked = Boolean(sess.myAttendance)
                    return (
                      <button
                        key={sess._id}
                        onClick={() => setSelectedSessionId(sess._id)}
                        className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border text-left ${
                          selectedSessionId === sess._id
                            ? 'bg-cyan-400 text-[#04080F] border-cyan-400'
                            : 'bg-[#04080F] text-slate-300 border-white/10 hover:border-cyan-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span>{sess.subject?.name}</span>
                          <span className="text-xs opacity-70">({sess.subject?.code})</span>
                          {marked && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                              ✓ {sess.myAttendance.status}
                            </span>
                          )}
                        </div>
                        {sess.schedule && (
                          <div className="text-[11px] opacity-75 mt-0.5">
                            {sess.schedule.startTime}–{sess.schedule.endTime} {sess.schedule.room && `· ${sess.schedule.room}`}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Camera Box */}
            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <div className="relative bg-black rounded-xl overflow-hidden mb-4 aspect-[4/3] md:aspect-video">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                  style={{
                    display: cameraOn ? 'block' : 'none',
                    transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                  }}
                />
                <canvas
                  ref={overlayRef}
                  className="absolute inset-0 w-full h-full pointer-events-none z-10"
                />

                {scanning && (
                  <div
                    className="absolute left-0 right-0 h-0.5 z-20 pointer-events-none"
                    style={{
                      background: 'linear-gradient(90deg,transparent,#00FF94,transparent)',
                      animation: 'scanMove 1.4s linear infinite',
                    }}
                  />
                )}

                {!cameraOn && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
                    <div className="w-20 h-20 border-2 border-slate-600 rounded-full flex items-center justify-center mb-4">
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#5A6E92" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                    </div>
                    <p className="text-slate-500 text-sm">Camera is off</p>
                    <p className="text-slate-600 text-xs mt-1">Click "Start Camera" to begin</p>
                  </div>
                )}

                <div
                  className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap"
                  style={{
                    background: 'rgba(0,0,0,0.75)',
                    border: `1px solid ${getStatusColor()}`,
                    color: getStatusColor(),
                  }}
                >
                  ● {getStatusText()}
                </div>

                {cameraOn && (
                  <button
                    onClick={switchCamera}
                    className="absolute bottom-3 right-3 z-20 w-9 h-9 rounded-full flex items-center justify-center text-white cursor-pointer bg-black/60 border border-white/20"
                    title="Switch camera"
                  >
                    🔄
                  </button>
                )}
              </div>

              <div className="flex gap-3">
                {!cameraOn ? (
                  <button
                    onClick={() => startCamera()}
                    disabled={!modelsLoaded}
                    className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${
                      modelsLoaded
                        ? 'bg-cyan-400 text-[#04080F] hover:opacity-90 cursor-pointer'
                        : 'bg-slate-700 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {modelsLoaded ? '📷 Start Camera' : '⏳ Loading AI Models...'}
                  </button>
                ) : (
                  <>
                    <button
                      onClick={scanFace}
                      disabled={scanning || !selectedSession}
                      className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${
                        scanning || !selectedSession
                          ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                          : 'bg-cyan-400 text-[#04080F] hover:opacity-90 cursor-pointer'
                      }`}
                    >
                      {scanning ? `🔍 Verifying (${verifyProgress}/3)...` : '🔍 Verify & Mark Attendance'}
                    </button>
                    <button
                      onClick={stopCamera}
                      className="px-5 py-3 rounded-xl text-sm border border-red-500/30 text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      Stop
                    </button>
                  </>
                )}
              </div>

              {message && (
                <div className={`mt-4 p-3 rounded-xl text-sm border font-medium ${getMessageStyle()}`}>
                  {message}
                </div>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="flex flex-col gap-5">
            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-6">
              <h3 className="text-sm font-semibold text-slate-400 mb-4 uppercase tracking-widest">
                Verification Result
              </h3>
              {matchedUser ? (
                <div>
                  <div className="w-16 h-16 bg-cyan-500/10 border border-cyan-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#00C8FF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="8" r="4" />
                      <path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                    </svg>
                  </div>
                  <div className="text-center mb-4">
                    <p className="text-white font-bold text-lg">{matchedUser.name}</p>
                    <p className="text-slate-400 text-sm">{matchedUser.rollNumber}</p>
                    <div className="inline-flex items-center gap-1 mt-2 px-3 py-1 rounded-full text-xs bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                      ✓ 3-Frame Consensus {livenessPassed ? '· Live' : ''}
                    </div>
                  </div>
                  <div className="mb-4">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">AI Match Confidence</span>
                      <span className="text-emerald-400 font-medium">{confidence}%</span>
                    </div>
                    <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-400" style={{ width: `${confidence}%` }} />
                    </div>
                  </div>
                  <div className="pt-4 border-t border-white/10 text-xs text-slate-400 space-y-2">
                    <div className="flex justify-between">
                      <span>Subject</span>
                      <span className="text-white">{selectedSession?.subject?.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Status</span>
                      <span className={alreadyMarked ? 'text-amber-400' : 'text-emerald-400'}>
                        {alreadyMarked ? '⚠️ Already marked' : '✅ Recorded'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8">
                  <p className="text-slate-500 text-sm">Waiting for scan</p>
                  <p className="text-slate-600 text-xs mt-1">
                    {activeProfiles.length} active face profile(s) loaded for this session
                  </p>
                </div>
              )}
            </div>

            {isStaff && selectedSession && (
              <div className="bg-[#0A1221] border border-emerald-500/15 rounded-2xl p-5">
                <h3 className="text-xs font-semibold text-emerald-400 mb-3 uppercase tracking-widest">
                  Marked in This Session ({sessionMarks.length})
                </h3>
                {sessionMarks.length === 0 ? (
                  <p className="text-slate-500 text-xs">No student scanned in this session yet.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {sessionMarks.map((m) => (
                      <div key={m._id} className="flex items-center justify-between text-xs bg-[#04080F] px-3 py-2 rounded-lg">
                        <div>
                          <p className="text-white font-medium">{m.student?.name}</p>
                          <p className="text-slate-500">
                            {m.student?.rollNumber} · {m.time} · {m.status}
                          </p>
                        </div>
                        <span className="text-emerald-400 font-semibold">
                          {m.confidence > 0 ? `${m.confidence}%` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              onClick={() => navigate(isStaff ? '/admin' : '/dashboard')}
              className="w-full py-3 rounded-xl text-sm border border-white/10 text-slate-400 hover:border-cyan-500/30 hover:text-white cursor-pointer"
            >
              {user?.role === 'admin'
                ? 'Back to Admin Panel →'
                : isStaff
                ? 'Back to Faculty Panel →'
                : 'View Dashboard →'}
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes scanMove {
          0%   { top: 0%; }
          100% { top: 100%; }
        }
      `}</style>
    </div>
  )
}

export default Scan
