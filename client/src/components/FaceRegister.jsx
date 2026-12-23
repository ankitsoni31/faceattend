import { useState, useRef, useEffect } from 'react'
import { api } from '../config/api'
import { useAuth } from '../context/AuthContext'
import {
  loadFaceModels,
  analyzeSingleFace,
  drawFaceOverlay,
  clearOverlay,
  descriptorDistance,
} from '../utils/faceAI'

const POSE_STEPS = [
  { key: 'front', title: 'Pose 1/3: Look Straight', hint: 'Face the camera directly with good lighting' },
  { key: 'turn1', title: 'Pose 2/3: Turn Slightly', hint: 'Turn your head slightly to one side (~15°)' },
  { key: 'turn2', title: 'Pose 3/3: Other Side', hint: 'Now turn your head slightly to the opposite side' },
]

const FaceRegister = () => {
  const { updateUser } = useAuth()
  const videoRef = useRef(null)
  const overlayRef = useRef(null)
  const streamRef = useRef(null)

  const [cameraOn, setCameraOn] = useState(false)
  const [modelsLoaded, setModelsLoaded] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [statusType, setStatusType] = useState('info')
  const [poses, setPoses] = useState([]) // [{ descriptor, yawRatio, qualityScore }]
  const [profileInfo, setProfileInfo] = useState(null)
  const [reRegisterMode, setReRegisterMode] = useState(false)

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    clearOverlay(overlayRef.current)
    setCameraOn(false)
  }

  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        setStatus('Loading AI face models...')
        setStatusType('info')
        await loadFaceModels()
        if (!active) return
        setModelsLoaded(true)
        setStatus('')

        const res = await api.get('/api/faces/my-profile')
        if (!active) return
        if (res.data?.isFaceRegistered && res.data?.profile) {
          setProfileInfo(res.data.profile)
          updateUser({ isFaceRegistered: true })
        }
      } catch {
        if (active) {
          setStatus('❌ Failed to load AI models or profile.')
          setStatusType('error')
        }
      }
    }
    init()

    // Ensure webcam stream stops when navigating away
    return () => {
      active = false
      stopCamera()
    }
  }, [updateUser])

  // Real-time live AI landmark preview loop while camera is on
  useEffect(() => {
    if (!cameraOn || !modelsLoaded) return
    let cancelled = false
    let timerId = null

    const previewTick = async () => {
      if (cancelled || !videoRef.current || videoRef.current.readyState < 2) {
        if (!cancelled) timerId = setTimeout(previewTick, 250)
        return
      }
      try {
        const res = await analyzeSingleFace(videoRef.current)
        if (!cancelled) {
          if (res.detection) {
            drawFaceOverlay(overlayRef.current, videoRef.current, res.detection, {
              color: res.ok ? '#00FF94' : '#F0DB4F',
              label: res.ok ? `Quality ${res.qualityScore}%` : 'Adjust Face',
              showLandmarks: true,
              mirror: true,
            })
          } else {
            clearOverlay(overlayRef.current)
          }
        }
      } catch {
        // Ignore transient frame errors
      }
      if (!cancelled) timerId = setTimeout(previewTick, 220)
    }

    timerId = setTimeout(previewTick, 250)
    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [cameraOn, modelsLoaded])

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      setCameraOn(true)
      setPoses([])
      setStatus(POSE_STEPS[0].hint)
      setStatusType('info')
    } catch {
      setStatus('❌ Camera access denied. Please allow camera permission.')
      setStatusType('error')
    }
  }

  const captureNextPose = async () => {
    if (!modelsLoaded || !cameraOn || capturing || saving) return
    setCapturing(true)

    try {
      const res = await analyzeSingleFace(videoRef.current)
      if (!res.ok) {
        setStatus(`⚠️ ${res.reason}`)
        setStatusType('warning')
        setCapturing(false)
        return
      }

      const stepIdx = poses.length

      // Pose-specific guidance
      if (stepIdx === 0 && Math.abs(res.yawRatio) > 0.25) {
        setStatus('⚠️ For Pose 1, please look straight at the camera.')
        setStatusType('warning')
        setCapturing(false)
        return
      }

      if (stepIdx === 1) {
        if (Math.abs(res.yawRatio) < 0.10) {
          setStatus('⚠️ Turn your head slightly left or right for Pose 2.')
          setStatusType('warning')
          setCapturing(false)
          return
        }
        if (descriptorDistance(poses[0].descriptor, res.descriptor) > 0.52) {
          setStatus('❌ Face does not match Pose 1. Same person must complete all 3 poses.')
          setStatusType('error')
          setCapturing(false)
          return
        }
      }

      if (stepIdx === 2) {
        const turn1Sign = Math.sign(poses[1].yawRatio)
        const yawDiff = Math.abs(res.yawRatio - poses[1].yawRatio)
        if (Math.sign(res.yawRatio) === turn1Sign && yawDiff < 0.22) {
          setStatus('⚠️ Turn slightly toward the opposite side from Pose 2.')
          setStatusType('warning')
          setCapturing(false)
          return
        }
        if (descriptorDistance(poses[0].descriptor, res.descriptor) > 0.52) {
          setStatus('❌ Face does not match Pose 1. Please retry.')
          setStatusType('error')
          setCapturing(false)
          return
        }
      }

      const updated = [
        ...poses,
        { descriptor: res.descriptor, yawRatio: res.yawRatio, qualityScore: res.qualityScore },
      ]
      setPoses(updated)

      if (updated.length < 3) {
        setStatus(`✅ Pose ${updated.length}/3 captured! Next: ${POSE_STEPS[updated.length].hint}`)
        setStatusType('success')
      } else {
        // Save all 3 pose descriptors to backend FaceProfile
        setSaving(true)
        setStatus('Saving 3-pose AI face profile...')
        setStatusType('info')

        const avgQuality = Math.round(
          updated.reduce((sum, p) => sum + p.qualityScore, 0) / updated.length
        )

        const saveRes = await api.post('/api/faces/register', {
          descriptors: updated.map((p) => p.descriptor),
          qualityScore: avgQuality,
          modelVersion: 'face-api-tiny-v1',
        })

        setProfileInfo(saveRes.data.profile)
        updateUser({ isFaceRegistered: true })
        setReRegisterMode(false)
        setStatus('✅ 3-pose AI face profile registered successfully!')
        setStatusType('success')
        stopCamera()
      }
    } catch (err) {
      setStatus(err.response?.data?.message || '❌ Failed to save face profile.')
      setStatusType('error')
    } finally {
      setCapturing(false)
      setSaving(false)
    }
  }

  const isRegistered = Boolean(profileInfo) && !reRegisterMode
  const currentStep = POSE_STEPS[Math.min(poses.length, 2)]

  const statusColor =
    statusType === 'success'
      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
      : statusType === 'error'
      ? 'bg-red-500/10 border-red-500/30 text-red-400'
      : statusType === 'warning'
      ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
      : 'bg-white/5 border-white/10 text-slate-300'

  return (
    <div className="bg-[#0A1221] border border-cyan-500/15 rounded-2xl p-6">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 bg-cyan-500/10 border border-cyan-500/20 rounded-xl flex items-center justify-center">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#00C8FF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8" r="3" />
            <path d="M3 3h3v3M18 3h3v3M3 21h3v-3M18 21h3v-3" />
          </svg>
        </div>
        <div>
          <h3 className="text-white font-bold text-base">AI Face Registration (3-Pose)</h3>
          <p className="text-slate-400 text-xs">Multi-angle capture with quality & lighting check</p>
        </div>
        {profileInfo && (
          <div className="ml-auto px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
            ✓ Active ({profileInfo.captureCount} pose{profileInfo.captureCount > 1 ? 's' : ''})
          </div>
        )}
      </div>

      {/* Already Registered Card */}
      {isRegistered ? (
        <div className="bg-[#04080F] border border-emerald-500/20 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-400">Profile Status</span>
            <span className="text-emerald-400 font-semibold capitalize">{profileInfo.status}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-400">Captured Angles</span>
            <span className="text-white font-medium">{profileInfo.captureCount} / 3 poses</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-400">AI Quality Score</span>
            <span className="text-cyan-400 font-semibold">{profileInfo.qualityScore || 85}%</span>
          </div>
          {profileInfo.registeredAt && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-400">Registered On</span>
              <span className="text-slate-300 text-xs">
                {new Date(profileInfo.registeredAt).toLocaleString('en-IN')}
              </span>
            </div>
          )}
          <button
            onClick={() => {
              setReRegisterMode(true)
              setPoses([])
              setStatus('')
            }}
            className="w-full py-2.5 rounded-xl text-sm border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 transition-all cursor-pointer"
          >
            🔄 Re-register 3-Pose Face Profile
          </button>
        </div>
      ) : (
        <>
          {/* 3-Step Pose Progress Pills */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            {POSE_STEPS.map((st, idx) => {
              const done = idx < poses.length
              const active = idx === poses.length && cameraOn
              return (
                <div
                  key={st.key}
                  className={`px-2.5 py-2 rounded-xl border text-center transition-all ${
                    done
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : active
                      ? 'bg-cyan-500/10 border-cyan-400/50 text-cyan-300'
                      : 'bg-[#04080F] border-white/5 text-slate-500'
                  }`}
                >
                  <p className="text-[11px] font-semibold">
                    {done ? '✓ ' : `${idx + 1}. `}
                    {idx === 0 ? 'Straight' : idx === 1 ? 'Side 1' : 'Side 2'}
                  </p>
                </div>
              )
            })}
          </div>

          {/* Camera Feed + Live Landmark Canvas */}
          <div className="relative bg-black rounded-xl overflow-hidden mb-4 aspect-[4/3]">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
              style={{
                display: cameraOn ? 'block' : 'none',
                transform: 'scaleX(-1)',
              }}
            />
            <canvas
              ref={overlayRef}
              className="absolute inset-0 w-full h-full pointer-events-none z-10"
            />

            {!cameraOn && (
              <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
                <div className="w-16 h-16 rounded-full flex items-center justify-center mb-3 border-2 border-cyan-500/20">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#5A6E92" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                  </svg>
                </div>
                <p className="text-slate-500 text-sm">Camera off</p>
                <p className="text-slate-600 text-xs mt-1">Captures 3 angles for high accuracy</p>
              </div>
            )}

            {cameraOn && (
              <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full text-xs font-medium bg-black/75 border border-cyan-500/30 text-cyan-300 whitespace-nowrap">
                {currentStep.title}
              </div>
            )}
          </div>

          {status && (
            <div className={`mb-4 p-3 rounded-xl text-xs border ${statusColor}`}>{status}</div>
          )}

          <div className="flex gap-3">
            {!cameraOn ? (
              <>
                <button
                  onClick={startCamera}
                  disabled={!modelsLoaded}
                  className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${
                    !modelsLoaded
                      ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                      : 'bg-cyan-400 text-[#04080F] hover:opacity-90 cursor-pointer'
                  }`}
                >
                  {modelsLoaded ? '📷 Open Camera' : '⏳ Loading AI Models...'}
                </button>
                {reRegisterMode && (
                  <button
                    onClick={() => setReRegisterMode(false)}
                    className="px-4 py-3 rounded-xl text-sm border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                  >
                    Back
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  onClick={captureNextPose}
                  disabled={capturing || saving}
                  className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all ${
                    capturing || saving
                      ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                      : 'bg-emerald-400 text-[#04080F] hover:opacity-90 cursor-pointer'
                  }`}
                >
                  {saving
                    ? 'Saving Profile...'
                    : capturing
                    ? 'Analyzing...'
                    : `📸 Capture Pose ${poses.length + 1}/3`}
                </button>
                <button
                  onClick={() => {
                    stopCamera()
                    setPoses([])
                    setStatus('')
                  }}
                  className="px-4 py-3 rounded-xl text-sm border border-red-500/30 text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default FaceRegister
