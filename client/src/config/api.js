import axios from 'axios'

/** Base URL for FaceAttend backend API; defaults to Render when VITE_API_URL is unset. */
const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'https://faceattend-backend-kbrz.onrender.com'
).replace(/\/$/, '')

export const api = axios.create({
  baseURL: API_BASE_URL,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status
    const url = error?.config?.url || ''
    if (status === 401 && !url.includes('/api/auth/login')) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

export default API_BASE_URL
