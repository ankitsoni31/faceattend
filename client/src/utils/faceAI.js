import * as faceapi from 'face-api.js'

let modelsLoadPromise = null

/**
 * Load face-api.js models once and cache the promise across pages.
 */
export const loadFaceModels = () => {
  if (!modelsLoadPromise) {
    modelsLoadPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ]).catch((err) => {
      modelsLoadPromise = null
      throw err
    })
  }
  return modelsLoadPromise
}

const ptDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Compute Eye Aspect Ratio (EAR) from 68 facial landmarks (left eye 36-41, right eye 42-47).
 */
export const computeEAR = (positions) => {
  const eyeRatio = (pts) => {
    const v1 = ptDist(pts[1], pts[5])
    const v2 = ptDist(pts[2], pts[4])
    const h = ptDist(pts[0], pts[3])
    return h > 0 ? (v1 + v2) / (2 * h) : 0.3
  }
  const left = eyeRatio(positions.slice(36, 42))
  const right = eyeRatio(positions.slice(42, 48))
  return (left + right) / 2
}

/**
 * Estimate horizontal head yaw ratio from 68 landmarks:
 * ~0 = facing straight, negative/positive = turned left or right.
 */
export const computeYawRatio = (positions) => {
  const leftEdge = positions[0]
  const rightEdge = positions[16]
  const noseTip = positions[30]
  const leftSpan = ptDist(noseTip, leftEdge)
  const rightSpan = ptDist(noseTip, rightEdge)
  const total = leftSpan + rightSpan
  if (total === 0) return 0
  return (rightSpan - leftSpan) / total
}

/**
 * Sample average brightness (0-255) inside the detected face box using a reusable tiny canvas.
 */
let sampleCanvas = null
export const measureFaceBrightness = (videoEl, box) => {
  try {
    if (!sampleCanvas) sampleCanvas = document.createElement('canvas')
    sampleCanvas.width = 48
    sampleCanvas.height = 48
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(
      videoEl,
      Math.max(0, box.x),
      Math.max(0, box.y),
      Math.max(1, box.width),
      Math.max(1, box.height),
      0,
      0,
      48,
      48
    )
    const { data } = ctx.getImageData(0, 0, 48, 48)
    let sum = 0
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    }
    return sum / (data.length / 4)
  } catch {
    return 128
  }
}

/**
 * Detect a single high-quality face with lighting, framing, pose, and EAR metrics.
 */
export const analyzeSingleFace = async (videoEl) => {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
    return { ok: false, reason: 'Camera frame not ready yet.' }
  }

  const detections = await faceapi
    .detectAllFaces(
      videoEl,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.55 })
    )
    .withFaceLandmarks()
    .withFaceDescriptors()

  if (!detections || detections.length === 0) {
    return { ok: false, reason: 'No face detected. Look directly at the camera.' }
  }

  if (detections.length > 1) {
    return {
      ok: false,
      detections,
      reason: 'Multiple faces detected. Only one person should be in the frame.'
    }
  }

  const det = detections[0]
  const { box, score } = det.detection
  const vw = videoEl.videoWidth
  const vh = videoEl.videoHeight

  if (score < 0.70) {
    return {
      ok: false,
      detection: det,
      reason: 'Face clarity is too low. Hold steady in better lighting.'
    }
  }

  if (box.width / vw < 0.17) {
    return {
      ok: false,
      detection: det,
      reason: 'Face is too far away. Move closer to the camera.'
    }
  }

  const edgePad = 8
  if (
    box.x < edgePad ||
    box.y < edgePad ||
    box.x + box.width > vw - edgePad ||
    box.y + box.height > vh - edgePad
  ) {
    return {
      ok: false,
      detection: det,
      reason: 'Keep your entire face centered inside the frame.'
    }
  }

  const brightness = measureFaceBrightness(videoEl, box)
  if (brightness < 42) {
    return {
      ok: false,
      detection: det,
      reason: 'Lighting is too dark. Turn on a light or face a brighter area.'
    }
  }
  if (brightness > 240) {
    return {
      ok: false,
      detection: det,
      reason: 'Background/face is overexposed. Avoid harsh direct glare.'
    }
  }

  const positions = det.landmarks.positions
  const ear = computeEAR(positions)
  const yawRatio = computeYawRatio(positions)
  const noseTip = positions[30]

  const lightScore = 1 - Math.min(1, Math.abs(brightness - 130) / 130)
  const sizeScore = Math.min(1, (box.width / vw) / 0.35)
  const qualityScore = Math.round((score * 0.55 + lightScore * 0.25 + sizeScore * 0.2) * 100)

  return {
    ok: true,
    detection: det,
    descriptor: Array.from(det.descriptor),
    qualityScore,
    ear,
    yawRatio,
    noseTip,
    brightness,
    score
  }
}

/**
 * Draw sleek AI bounding box & optional facial landmarks onto an overlay canvas synced to video.
 */
export const drawFaceOverlay = (
  canvasEl,
  videoEl,
  detection,
  { color = '#00C8FF', label = '', showLandmarks = true, mirror = false } = {}
) => {
  if (!canvasEl || !videoEl || !videoEl.videoWidth) return
  const width = videoEl.clientWidth || videoEl.videoWidth
  const height = videoEl.clientHeight || videoEl.videoHeight
  if (canvasEl.width !== width || canvasEl.height !== height) {
    canvasEl.width = width
    canvasEl.height = height
  }

  const ctx = canvasEl.getContext('2d')
  ctx.clearRect(0, 0, width, height)
  if (!detection) return

  // Object-fit cover scaling calculation
  const vw = videoEl.videoWidth
  const vh = videoEl.videoHeight
  const scale = Math.max(width / vw, height / vh)
  const offsetX = (width - vw * scale) / 2
  const offsetY = (height - vh * scale) / 2

  const mapX = (x) => {
    const scaled = x * scale + offsetX
    return mirror ? width - scaled : scaled
  }
  const mapY = (y) => y * scale + offsetY

  const { box } = detection.detection
  const rawX1 = mapX(box.x)
  const rawX2 = mapX(box.x + box.width)
  const x = Math.min(rawX1, rawX2)
  const w = Math.abs(rawX2 - rawX1)
  const y = mapY(box.y)
  const h = box.height * scale

  // Subtle translucent box
  ctx.strokeStyle = `${color}55`
  ctx.lineWidth = 1.5
  ctx.strokeRect(x, y, w, h)

  // Glowing corner brackets
  const corner = Math.max(12, Math.min(24, w * 0.18))
  ctx.strokeStyle = color
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(x, y + corner); ctx.lineTo(x, y); ctx.lineTo(x + corner, y)
  ctx.moveTo(x + w - corner, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + corner)
  ctx.moveTo(x, y + h - corner); ctx.lineTo(x, y + h); ctx.lineTo(x + corner, y + h)
  ctx.moveTo(x + w - corner, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - corner)
  ctx.stroke()

  // 68 landmark points
  if (showLandmarks && detection.landmarks?.positions) {
    ctx.fillStyle = `${color}CC`
    for (const p of detection.landmarks.positions) {
      ctx.beginPath()
      ctx.arc(mapX(p.x), mapY(p.y), 1.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Status label pill above box
  if (label) {
    ctx.font = '600 12px system-ui, sans-serif'
    const textW = ctx.measureText(label).width
    const pillW = textW + 16
    const pillH = 22
    const pillX = Math.max(4, Math.min(width - pillW - 4, x))
    const pillY = Math.max(4, y - pillH - 6)
    ctx.fillStyle = 'rgba(4, 8, 15, 0.85)'
    ctx.fillRect(pillX, pillY, pillW, pillH)
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.strokeRect(pillX, pillY, pillW, pillH)
    ctx.fillStyle = color
    ctx.fillText(label, pillX + 8, pillY + 15)
  }
}

export const clearOverlay = (canvasEl) => {
  if (!canvasEl) return
  const ctx = canvasEl.getContext('2d')
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height)
}

export const descriptorDistance = (a, b) =>
  faceapi.euclideanDistance(new Float32Array(a), new Float32Array(b))

/**
 * Build a FaceMatcher supporting multi-descriptor profiles per student.
 */
export const buildFaceMatcher = (profiles, maxDistance = 0.45) => {
  const labeled = profiles
    .filter((p) => Array.isArray(p.descriptors) && p.descriptors.length > 0)
    .map(
      (p) =>
        new faceapi.LabeledFaceDescriptors(
          String(p.userId),
          p.descriptors.map((d) => new Float32Array(d))
        )
    )
  if (labeled.length === 0) return null
  return new faceapi.FaceMatcher(labeled, maxDistance)
}
