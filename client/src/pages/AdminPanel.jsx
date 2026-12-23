import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../config/api'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'

const getTodayIST = () => {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000)
  return ist.toISOString().split('T')[0]
}

const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`

const downloadCsv = (filename, headers, rows) => {
  const csv = [headers.map(escapeCsv), ...rows.map((r) => r.map(escapeCsv))]
    .map((row) => row.join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const STATUS_BADGE = {
  present: { bg: 'rgba(0,255,148,0.1)', border: 'rgba(0,255,148,0.25)', color: '#00FF94', label: '✓ Present' },
  late:    { bg: 'rgba(240,219,79,0.1)', border: 'rgba(240,219,79,0.25)', color: '#F0DB4F', label: '⏱ Late' },
  excused: { bg: 'rgba(0,200,255,0.1)', border: 'rgba(0,200,255,0.25)', color: '#00C8FF', label: 'ℹ Excused' },
  absent:  { bg: 'rgba(255,68,68,0.1)', border: 'rgba(255,68,68,0.25)', color: '#FF4444', label: '✗ Absent' },
}

const AdminPanel = () => {
  const { user } = useAuth()
  const navigate = useNavigate()
  const isAdmin = user?.role === 'admin'
  const isStaff = user?.role === 'admin' || user?.role === 'teacher'

  const [records, setRecords] = useState([])
  const [students, setStudents] = useState([])
  const [subjects, setSubjects] = useState([])
  const [sessions, setSessions] = useState([])
  const [defaulters, setDefaulters] = useState([])
  const [departments, setDepartments] = useState([])
  const [auditLogs, setAuditLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [activeTab, setActiveTab] = useState('overview')
  const [toast, setToast] = useState({ text: '', type: 'info' })

  // Global Department Filter ('all' or department _id)
  const [deptFilter, setDeptFilter] = useState('all')

  // Departments Tab
  const [deptForm, setDeptForm] = useState({ name: '', code: '', minAttendancePercentage: '75' })
  const [deptModal, setDeptModal] = useState({ open: false, dept: null, name: '', code: '', minAttendancePercentage: '75' })

  // Overview: Open Session
  const [openSubjectId, setOpenSubjectId] = useState('')
  const [sessionBusy, setSessionBusy] = useState(false)

  // Subjects & Schedule Forms
  const [subjectForm, setSubjectForm] = useState({
    name: '',
    code: '',
    departmentId: '',
    semester: '6',
    minAttendancePercentage: '75',
    dayOfWeek: 'Mon',
    startTime: '10:00',
    endTime: '11:00',
    room: ''
  })
  const [subjectLoading, setSubjectLoading] = useState(false)
  const [scheduleForm, setScheduleForm] = useState({
    subjectId: '',
    dayOfWeek: 'Mon',
    startTime: '10:00',
    endTime: '11:00',
    room: '',
    graceMinutes: '10'
  })

  // Students: Search, Sort, Edit Dept/Sem Modal, Enroll, Staff Modal, Delete Confirm
  const [searchQuery, setSearchQuery] = useState('')
  const [studentSort, setStudentSort] = useState('name_asc')
  const [editStudentModal, setEditStudentModal] = useState({ open: false, student: null, departmentId: '', semester: '6' })
  const [deleteModal, setDeleteModal] = useState({ open: false, student: null })
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [enrollForm, setEnrollForm] = useState({ subjectId: '', studentId: '' })
  const [staffModal, setStaffModal] = useState(false)
  const [staffForm, setStaffForm] = useState({
    name: '',
    rollNumber: '',
    email: '',
    password: '',
    role: 'teacher',
    departmentId: ''
  })

  // Records Filters, Sort, Pagination, Manual Edit Modal
  const [recFilters, setRecFilters] = useState({
    search: '',
    subjectId: '',
    status: '',
    dateFrom: '',
    dateTo: '',
    sortBy: 'date_desc'
  })
  const [page, setPage] = useState(1)
  const pageSize = 25
  const [editRecordModal, setEditRecordModal] = useState({ open: false, record: null, status: 'present', remarks: '' })

  const showToast = (text, type = 'info') => {
    setToast({ text, type })
    setTimeout(() => setToast((prev) => (prev.text === text ? { text: '', type: 'info' } : prev)), 4500)
  }

  const applyFetchedData = useCallback((recRes, stuRes, subRes, sessRes, defRes, deptRes, auditRes) => {
    setRecords(recRes.data || [])
    setStudents(stuRes.data || [])
    const subList = subRes.data || []
    setSubjects(subList)
    if (subList.length > 0) {
      setOpenSubjectId((prev) => (subList.some((s) => s._id === prev) ? prev : subList[0]._id))
      setScheduleForm((prev) => ({
        ...prev,
        subjectId: subList.some((s) => s._id === prev.subjectId) ? prev.subjectId : subList[0]._id
      }))
      setEnrollForm((prev) => ({
        ...prev,
        subjectId: subList.some((s) => s._id === prev.subjectId) ? prev.subjectId : subList[0]._id
      }))
    }
    setSessions(sessRes.data || [])
    setDefaulters(defRes.data || [])
    const deptList = deptRes.data || []
    setDepartments(deptList)
    if (deptList.length > 0) {
      setSubjectForm((prev) => ({
        ...prev,
        departmentId: deptList.some((d) => d._id === prev.departmentId) ? prev.departmentId : deptList[0]._id
      }))
      setStaffForm((prev) => ({
        ...prev,
        departmentId: deptList.some((d) => d._id === prev.departmentId) ? prev.departmentId : deptList[0]._id
      }))
    }
    setAuditLogs(auditRes.data || [])
  }, [])

  const fetchData = useCallback(async () => {
    try {
      setLoadError('')
      const results = await Promise.allSettled([
        api.get('/api/attendance/all'),
        api.get('/api/auth/users?role=student'),
        api.get('/api/subjects'),
        api.get('/api/sessions?status=all'),
        api.get('/api/attendance/defaulters'),
        api.get('/api/departments'),
        isAdmin ? api.get('/api/audit-logs?limit=60') : Promise.resolve({ data: [] }),
      ])
      const ok = (idx, fallback = []) =>
        results[idx].status === 'fulfilled' ? results[idx].value : { data: fallback }
      applyFetchedData(ok(0), ok(1), ok(2), ok(3), ok(4), ok(5), ok(6))

      const failed = results.find((r) => r.status === 'rejected')
      if (failed) {
        const status = failed.reason?.response?.status
        const msg =
          status === 403
            ? 'Access denied (403): Active login session is not Admin/Teacher (you may have logged in as a Student in another tab). Please Logout and Login as Admin.'
            : failed.reason?.response?.data?.message ||
              'Some dashboard data failed to load. Ensure local backend is running.'
        setLoadError(msg)
        showToast(`⚠️ ${msg}`, 'error')
      }
    } finally {
      setLoading(false)
    }
  }, [isAdmin, applyFetchedData])

  useEffect(() => {
    if (!user) {
      navigate('/login')
      return
    }
    if (!isStaff) {
      navigate('/dashboard')
      return
    }
    let active = true
    Promise.allSettled([
      api.get('/api/attendance/all'),
      api.get('/api/auth/users?role=student'),
      api.get('/api/subjects'),
      api.get('/api/sessions?status=all'),
      api.get('/api/attendance/defaulters'),
      api.get('/api/departments'),
      isAdmin ? api.get('/api/audit-logs?limit=60') : Promise.resolve({ data: [] }),
    ])
      .then((results) => {
        if (!active) return
        const ok = (idx, fallback = []) =>
          results[idx].status === 'fulfilled' ? results[idx].value : { data: fallback }
        applyFetchedData(ok(0), ok(1), ok(2), ok(3), ok(4), ok(5), ok(6))
        const failed = results.find((r) => r.status === 'rejected')
        if (failed) {
          const status = failed.reason?.response?.status
          const msg =
            status === 403
              ? 'Access denied (403): Active login session is not Admin/Teacher (you may have logged in as a Student in another tab). Please Logout and Login as Admin.'
              : failed.reason?.response?.data?.message ||
                'Some dashboard data failed to load. Ensure local backend is running.'
          setLoadError(msg)
          showToast(`⚠️ ${msg}`, 'error')
        } else {
          setLoadError('')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, navigate, isStaff, isAdmin, applyFetchedData])

  const selectedDeptObj = useMemo(
    () => departments.find((d) => d._id === deptFilter) || null,
    [departments, deptFilter]
  )
  const deptTag = selectedDeptObj ? selectedDeptObj.code : 'ALL'

  // Scoped datasets based on global Department Filter
  const scopedSubjects = useMemo(() => {
    if (deptFilter === 'all') return subjects
    return subjects.filter((s) => String(s.department?._id || s.department) === deptFilter)
  }, [subjects, deptFilter])

  const scopedStudents = useMemo(() => {
    if (deptFilter === 'all') return students
    return students.filter((s) => String(s.department?._id || s.department) === deptFilter)
  }, [students, deptFilter])

  const scopedSessions = useMemo(() => {
    if (deptFilter === 'all') return sessions
    return sessions.filter((s) => String(s.subject?.department?._id || s.subject?.department) === deptFilter)
  }, [sessions, deptFilter])

  const scopedRecords = useMemo(() => {
    if (deptFilter === 'all') return records
    return records.filter(
      (r) =>
        String(r.subject?.department?._id || r.subject?.department) === deptFilter ||
        String(r.student?.department?._id || r.student?.department) === deptFilter
    )
  }, [records, deptFilter])

  const scopedDefaulters = useMemo(() => {
    const list =
      deptFilter === 'all'
        ? defaulters
        : defaulters.filter((d) => String(d.student?.department?._id || d.student?.department) === deptFilter)
    return [...list].sort((a, b) => a.overallPercentage - b.overallPercentage)
  }, [defaulters, deptFilter])

  const todayIST = getTodayIST()
  const openSessions = useMemo(() => scopedSessions.filter((s) => s.status === 'open'), [scopedSessions])
  const todayRecords = useMemo(() => scopedRecords.filter((r) => r.date === todayIST), [scopedRecords, todayIST])
  const uniquePresentToday = useMemo(() => {
    const ids = new Set(
      todayRecords
        .filter((r) => r.status === 'present' || r.status === 'late')
        .map((r) => String(r.student?._id || r.student))
    )
    return ids.size
  }, [todayRecords])

  const defaulterMap = useMemo(() => {
    const map = new Map()
    for (const d of scopedDefaulters) {
      map.set(String(d.student?._id), d)
    }
    return map
  }, [scopedDefaulters])

  // Sorted & filtered Students
  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = scopedStudents
      .filter((s) => !q || s.name?.toLowerCase().includes(q) || s.rollNumber?.toLowerCase().includes(q))
      .map((s) => {
        const stuRecs = records.filter((r) => String(r.student?._id || r.student) === String(s._id))
        const attended = stuRecs.filter((r) => r.status !== 'absent').length
        const pct = stuRecs.length > 0 ? Math.round((attended / stuRecs.length) * 100) : -1
        return { ...s, _attended: attended, _total: stuRecs.length, _pct: pct }
      })

    list.sort((a, b) => {
      if (studentSort === 'name_asc') return a.name.localeCompare(b.name)
      if (studentSort === 'roll_asc') return a.rollNumber.localeCompare(b.rollNumber)
      if (studentSort === 'pct_asc') return a._pct - b._pct
      if (studentSort === 'pct_desc') return b._pct - a._pct
      if (studentSort === 'sem_asc') return (a.semester || 0) - (b.semester || 0)
      return 0
    })
    return list
  }, [scopedStudents, searchQuery, studentSort, records])

  // Filtered & sorted Records
  const filteredRecords = useMemo(() => {
    const q = recFilters.search.trim().toLowerCase()
    const list = scopedRecords.filter((r) => {
      if (recFilters.subjectId && String(r.subject?._id || r.subject) !== recFilters.subjectId) return false
      if (recFilters.status && r.status !== recFilters.status) return false
      if (recFilters.dateFrom && r.date < recFilters.dateFrom) return false
      if (recFilters.dateTo && r.date > recFilters.dateTo) return false
      if (q) {
        const match =
          r.student?.name?.toLowerCase().includes(q) ||
          r.student?.rollNumber?.toLowerCase().includes(q) ||
          r.subject?.name?.toLowerCase().includes(q) ||
          r.subject?.code?.toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    })

    list.sort((a, b) => {
      if (recFilters.sortBy === 'date_asc') return a.date.localeCompare(b.date)
      if (recFilters.sortBy === 'name_asc') return (a.student?.name || '').localeCompare(b.student?.name || '')
      if (recFilters.sortBy === 'roll_asc') return (a.student?.rollNumber || '').localeCompare(b.student?.rollNumber || '')
      if (recFilters.sortBy === 'subject_asc') return (a.subject?.name || '').localeCompare(b.subject?.name || '')
      return b.date.localeCompare(a.date)
    })
    return list
  }, [scopedRecords, recFilters])

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize))
  const paginatedRecords = filteredRecords.slice((page - 1) * pageSize, page * pageSize)

  // Department Handlers
  const handleAddDepartment = async (e) => {
    e.preventDefault()
    try {
      const res = await api.post('/api/departments', {
        name: deptForm.name,
        code: deptForm.code,
        minAttendancePercentage: Number(deptForm.minAttendancePercentage)
      })
      showToast(res.data.message, 'success')
      setDeptForm({ name: '', code: '', minAttendancePercentage: '75' })
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to add department', 'error')
    }
  }

  const handleUpdateDepartment = async (e) => {
    e.preventDefault()
    if (!deptModal.dept) return
    try {
      const res = await api.patch(`/api/departments/${deptModal.dept._id}`, {
        name: deptModal.name,
        code: deptModal.code,
        minAttendancePercentage: Number(deptModal.minAttendancePercentage)
      })
      showToast(res.data.message, 'success')
      setDeptModal({ open: false, dept: null, name: '', code: '', minAttendancePercentage: '75' })
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to update department', 'error')
    }
  }

  const handleDeleteDepartment = async (deptId) => {
    try {
      const res = await api.delete(`/api/departments/${deptId}`)
      showToast(res.data.message, 'success')
      if (deptFilter === deptId) setDeptFilter('all')
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Cannot delete department', 'error')
    }
  }

  // Session Handlers
  const handleOpenSession = async () => {
    if (!openSubjectId) return
    setSessionBusy(true)
    try {
      const res = await api.post('/api/sessions/open', { subjectId: openSubjectId })
      showToast(res.data.message, 'success')
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Could not open session', 'error')
    } finally {
      setSessionBusy(false)
    }
  }

  const handleCloseSession = async (sessionId) => {
    setSessionBusy(true)
    try {
      const res = await api.post(`/api/sessions/${sessionId}/close`)
      showToast(res.data.message, 'success')
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Could not close session', 'error')
    } finally {
      setSessionBusy(false)
    }
  }

  // Subject & Schedule Handlers
  const handleAddSubject = async (e) => {
    e.preventDefault()
    setSubjectLoading(true)
    try {
      const res = await api.post('/api/subjects/add', {
        name: subjectForm.name,
        code: subjectForm.code,
        semester: Number(subjectForm.semester),
        minAttendancePercentage: Number(subjectForm.minAttendancePercentage),
        departmentId: subjectForm.departmentId || departments[0]?._id,
        schedule: {
          dayOfWeek: subjectForm.dayOfWeek,
          startTime: subjectForm.startTime,
          endTime: subjectForm.endTime,
          room: subjectForm.room
        },
        autoEnroll: true
      })
      showToast(`${res.data.message} (${res.data.enrolledCount} student(s) auto-enrolled)`, 'success')
      setSubjectForm((prev) => ({
        ...prev,
        name: '',
        code: '',
        room: ''
      }))
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to add subject', 'error')
    } finally {
      setSubjectLoading(false)
    }
  }

  const handleDeleteSubject = async (id) => {
    try {
      const res = await api.delete(`/api/subjects/${id}`)
      showToast(res.data.message, 'success')
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to delete subject', 'error')
    }
  }

  const handleAddSchedule = async (e) => {
    e.preventDefault()
    try {
      await api.post('/api/schedules', {
        ...scheduleForm,
        graceMinutes: Number(scheduleForm.graceMinutes)
      })
      showToast('✅ Timetable slot added', 'success')
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to add schedule', 'error')
    }
  }

  const handleDeleteSchedule = async (scheduleId) => {
    try {
      await api.delete(`/api/schedules/${scheduleId}`)
      showToast('✅ Schedule slot removed', 'success')
      fetchData()
    } catch {
      showToast('❌ Failed to remove schedule', 'error')
    }
  }

  // Student, Enrollment & Staff Handlers
  const handleBulkEnroll = async (e) => {
    e.preventDefault()
    if (!enrollForm.subjectId || !enrollForm.studentId) return
    try {
      const res = await api.post('/api/enrollments/bulk', {
        subjectId: enrollForm.subjectId,
        studentIds: [enrollForm.studentId]
      })
      showToast(res.data.message, 'success')
      setEnrollForm((prev) => ({ ...prev, studentId: '' }))
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Enrollment failed', 'error')
    }
  }

  const handleUpdateStudentAcademic = async (e) => {
    e.preventDefault()
    if (!editStudentModal.student) return
    try {
      const res = await api.patch(`/api/auth/users/${editStudentModal.student._id}`, {
        departmentId: editStudentModal.departmentId,
        semester: Number(editStudentModal.semester)
      })
      showToast(res.data.message, 'success')
      setEditStudentModal({ open: false, student: null, departmentId: '', semester: '6' })
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to update student', 'error')
    }
  }

  const handleResetFace = async (student) => {
    try {
      await api.delete(`/api/faces/reset/${student._id}`)
      showToast(`✅ Face profile reset for ${student.name}`, 'success')
      fetchData()
    } catch {
      showToast('❌ Failed to reset face profile', 'error')
    }
  }

  const confirmDeleteStudent = async () => {
    if (!deleteModal.student) return
    setDeleteLoading(true)
    try {
      const res = await api.delete(`/api/auth/delete-student/${deleteModal.student._id}`)
      showToast(res.data.message, 'success')
      setDeleteModal({ open: false, student: null })
      fetchData()
    } catch {
      showToast('❌ Failed to delete student', 'error')
    } finally {
      setDeleteLoading(false)
    }
  }

  const handleCreateStaff = async (e) => {
    e.preventDefault()
    try {
      const res = await api.post('/api/auth/create-staff', staffForm)
      showToast(res.data.message, 'success')
      setStaffModal(false)
      setStaffForm({
        name: '',
        rollNumber: '',
        email: '',
        password: '',
        role: 'teacher',
        departmentId: departments[0]?._id || ''
      })
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to create staff', 'error')
    }
  }

  const saveRecordOverride = async (e) => {
    e.preventDefault()
    if (!editRecordModal.record) return
    try {
      const res = await api.patch(`/api/attendance/${editRecordModal.record._id}`, {
        status: editRecordModal.status,
        remarks: editRecordModal.remarks
      })
      showToast(res.data.message, 'success')
      setEditRecordModal({ open: false, record: null, status: 'present', remarks: '' })
      fetchData()
    } catch (err) {
      showToast(err.response?.data?.message || '❌ Failed to update status', 'error')
    }
  }

  // Department-wise CSV exports
  const exportRecordsCsv = () => {
    downloadCsv(
      `attendance_${deptTag}_${todayIST}.csv`,
      ['Name', 'Roll Number', 'Department', 'Semester', 'Subject', 'Code', 'Date', 'Time', 'Status', 'Method', 'Confidence'],
      filteredRecords.map((r) => [
        r.student?.name || '',
        r.student?.rollNumber || '',
        r.student?.department?.code || r.subject?.department?.code || '',
        r.student?.semester || '',
        r.subject?.name || '',
        r.subject?.code || '',
        r.date,
        r.time,
        r.status,
        r.markedMethod || 'face_scan',
        r.confidence > 0 ? `${r.confidence}%` : 'N/A'
      ])
    )
  }

  const exportStudentsCsv = () => {
    downloadCsv(
      `students_${deptTag}_${todayIST}.csv`,
      ['Name', 'Roll Number', 'Email', 'Department', 'Semester', 'Face Registered', 'Attended', 'Total Conducted', 'Attendance %'],
      visibleStudents.map((s) => [
        s.name,
        s.rollNumber,
        s.email,
        s.department?.code || '',
        s.semester || '',
        s.isFaceRegistered ? 'Yes' : 'No',
        s._attended,
        s._total,
        s._total > 0 ? `${s._pct}%` : 'N/A'
      ])
    )
  }

  const exportDefaultersCsv = () => {
    downloadCsv(
      `defaulters_${deptTag}_${todayIST}.csv`,
      ['Name', 'Roll Number', 'Department', 'Semester', 'Email', 'Attended', 'Total Conducted', 'Overall %', 'Defaulter Subjects'],
      scopedDefaulters.map((d) => [
        d.student?.name || '',
        d.student?.rollNumber || '',
        d.student?.department?.code || '',
        d.student?.semester || '',
        d.student?.email || '',
        d.overallAttended,
        d.overallTotal,
        `${d.overallPercentage}%`,
        d.belowSubjects.map((s) => `${s.subject} (${s.percentage}%)`).join(' | ')
      ])
    )
  }

  const getStatusColor = (pct) => {
    if (pct >= 75) return '#00FF94'
    if (pct >= 60) return '#F0DB4F'
    return '#FF4444'
  }

  const tabs = [
    { id: 'overview', label: 'Overview' },
    ...(isAdmin ? [{ id: 'departments', label: `🏛️ Departments (${departments.length})` }] : []),
    { id: 'subjects', label: `📚 Subjects (${scopedSubjects.length})` },
    { id: 'students', label: `👥 Students (${scopedStudents.length})` },
    { id: 'defaulters', label: `⚠️ Defaulters (${scopedDefaulters.length})` },
    { id: 'records', label: `📋 Records (${filteredRecords.length})` },
    ...(isAdmin ? [{ id: 'audit', label: '🛡️ Audit Logs' }] : []),
  ]

  const startSessionSubjects = scopedSubjects.length > 0 ? scopedSubjects : subjects

  return (
    <div className="bg-[#04080F] min-h-screen text-white">
      <Navbar />

      <div className="fixed inset-0 pointer-events-none z-0 bg-[linear-gradient(rgba(0,200,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(0,200,255,0.025)_1px,transparent_1px)] bg-[size:64px_64px]" />
      <div className="fixed top-[-200px] right-[-100px] w-[600px] h-[600px] rounded-full bg-amber-500/5 blur-[140px] pointer-events-none z-0" />

      {/* DELETE STUDENT MODAL */}
      {deleteModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5 bg-black/85 backdrop-blur-sm">
          <div className="bg-[#0A1221] border border-red-500/25 rounded-2xl p-6 w-full max-w-sm">
            <h3 className="text-white font-black text-lg text-center mb-1">Delete Student?</h3>
            <p className="text-white font-bold text-center text-base mt-2">{deleteModal.student?.name}</p>
            <p className="text-slate-500 text-xs text-center mb-4">Roll: {deleteModal.student?.rollNumber}</p>
            <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-5">
              <p className="text-red-400 text-xs text-center">
                ⚠️ Permanently deletes student, face profile, enrollments, and attendance records.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteModal({ open: false, student: null })}
                className="flex-1 py-2.5 rounded-xl text-sm border border-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteStudent}
                disabled={deleteLoading}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-red-500 hover:bg-red-600 text-white cursor-pointer"
              >
                {deleteLoading ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT DEPARTMENT MODAL */}
      {deptModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5 bg-black/85 backdrop-blur-sm">
          <form onSubmit={handleUpdateDepartment} className="bg-[#0A1221] border border-cyan-500/25 rounded-2xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-white font-bold text-lg">Edit Department</h3>
            <input
              type="text"
              value={deptModal.name}
              onChange={(e) => setDeptModal({ ...deptModal, name: e.target.value })}
              required
              placeholder="Department Name"
              className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={deptModal.code}
                onChange={(e) => setDeptModal({ ...deptModal, code: e.target.value })}
                required
                placeholder="Code (e.g. MBA)"
                className="px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              />
              <input
                type="number"
                min={0}
                max={100}
                value={deptModal.minAttendancePercentage}
                onChange={(e) => setDeptModal({ ...deptModal, minAttendancePercentage: e.target.value })}
                required
                placeholder="Min %"
                className="px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeptModal({ open: false, dept: null, name: '', code: '', minAttendancePercentage: '75' })}
                className="flex-1 py-2.5 rounded-xl text-sm border border-white/10 text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-[#04080F] cursor-pointer">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT STUDENT DEPT/SEM MODAL */}
      {editStudentModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5 bg-black/85 backdrop-blur-sm">
          <form onSubmit={handleUpdateStudentAcademic} className="bg-[#0A1221] border border-cyan-500/25 rounded-2xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-white font-bold text-lg">Update Student Department / Sem</h3>
            <p className="text-xs text-slate-400">
              {editStudentModal.student?.name} ({editStudentModal.student?.rollNumber})
            </p>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5 uppercase">Department</label>
              <select
                value={editStudentModal.departmentId}
                onChange={(e) => setEditStudentModal({ ...editStudentModal, departmentId: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              >
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5 uppercase">Semester</label>
              <select
                value={editStudentModal.semester}
                onChange={(e) => setEditStudentModal({ ...editStudentModal, semester: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={s}>Semester {s}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditStudentModal({ open: false, student: null, departmentId: '', semester: '6' })}
                className="flex-1 py-2.5 rounded-xl text-sm border border-white/10 text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-[#04080F] cursor-pointer">
                Update Student
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANUAL OVERRIDE MODAL */}
      {editRecordModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5 bg-black/85 backdrop-blur-sm">
          <form onSubmit={saveRecordOverride} className="bg-[#0A1221] border border-cyan-500/25 rounded-2xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-white font-bold text-lg">Update Attendance Status</h3>
            <p className="text-xs text-slate-400">
              {editRecordModal.record?.student?.name} ({editRecordModal.record?.student?.rollNumber}) ·{' '}
              {editRecordModal.record?.subject?.name} · {editRecordModal.record?.date}
            </p>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5 uppercase">Status</label>
              <select
                value={editRecordModal.status}
                onChange={(e) => setEditRecordModal({ ...editRecordModal, status: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="excused">Excused</option>
                <option value="absent">Absent</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5 uppercase">Remarks (Optional)</label>
              <input
                type="text"
                value={editRecordModal.remarks}
                onChange={(e) => setEditRecordModal({ ...editRecordModal, remarks: e.target.value })}
                placeholder="e.g. Medical leave approved / camera issue"
                className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditRecordModal({ open: false, record: null, status: 'present', remarks: '' })}
                className="flex-1 py-2.5 rounded-xl text-sm border border-white/10 text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-[#04080F] cursor-pointer">
                Save Change
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE STAFF MODAL */}
      {staffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5 bg-black/85 backdrop-blur-sm">
          <form onSubmit={handleCreateStaff} className="bg-[#0A1221] border border-amber-500/25 rounded-2xl p-6 w-full max-w-md space-y-3.5">
            <h3 className="text-white font-bold text-lg">Create Faculty / Admin Account</h3>
            <input
              type="text"
              placeholder="Full Name"
              value={staffForm.name}
              onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
              required
              className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
            />
            <input
              type="text"
              placeholder="Staff ID (e.g. TCH003)"
              value={staffForm.rollNumber}
              onChange={(e) => setStaffForm({ ...staffForm, rollNumber: e.target.value })}
              required
              className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
            />
            <input
              type="email"
              placeholder="Email"
              value={staffForm.email}
              onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
              required
              className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
            />
            <select
              value={staffForm.departmentId}
              onChange={(e) => setStaffForm({ ...staffForm, departmentId: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
            >
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={staffForm.role}
                onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                className="px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              >
                <option value="teacher">Teacher</option>
                <option value="admin">Admin</option>
              </select>
              <input
                type="password"
                placeholder="Min 6 chars password"
                value={staffForm.password}
                onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                required
                minLength={6}
                className="px-3 py-2.5 rounded-xl bg-[#04080F] border border-white/10 text-sm text-white"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStaffModal(false)}
                className="flex-1 py-2.5 rounded-xl text-sm border border-white/10 text-slate-400 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-amber-400 text-[#04080F] cursor-pointer">
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 md:px-8 pt-24 pb-16">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-amber-400 mb-2">
              <span className="w-4 h-px bg-amber-400" />
              {isAdmin ? 'Admin Control Center' : 'Faculty Panel'}
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight mb-1">
              {isAdmin ? 'Admin ' : 'Faculty '}
              <span className="text-amber-400">Dashboard</span>
            </h1>
            <p className="text-slate-400 text-sm">
              Manage departments (BA, MBA, B.Sc. CS, etc.), live sessions, students &amp; CSV exports
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Global Department Filter */}
            <select
              value={deptFilter}
              onChange={(e) => {
                setDeptFilter(e.target.value)
                setRecFilters((prev) => ({ ...prev, subjectId: '' }))
                setPage(1)
              }}
              className="px-3.5 py-2.5 rounded-xl text-xs font-medium bg-[#0A1221] border border-cyan-500/30 text-cyan-300 outline-none"
              aria-label="Filter by Department"
            >
              <option value="all">🏛️ All Departments ({departments.length})</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>

            {isAdmin && (
              <button
                onClick={() => setStaffModal(true)}
                className="border border-amber-500/25 text-amber-300 text-xs px-3.5 py-2.5 rounded-xl hover:bg-amber-500/10 cursor-pointer"
              >
                + Add Teacher/Admin
              </button>
            )}
            <button
              onClick={exportRecordsCsv}
              className="border border-cyan-500/25 text-cyan-400 text-xs px-4 py-2.5 rounded-xl hover:bg-cyan-500/10 cursor-pointer"
            >
              ⬇️ Export {deptTag} Attendance CSV
            </button>
          </div>
        </div>

        {/* Persistent Load Error Banner */}
        {loadError && (
          <div className="mb-5 p-4 rounded-xl text-sm border bg-red-500/10 border-red-500/30 text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span>⚠️ {loadError}</span>
            <button
              onClick={fetchData}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg text-xs bg-red-500/20 border border-red-500/40 text-red-200 hover:bg-red-500/30 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Toast */}
        {toast.text && (
          <div
            className={`mb-5 p-3.5 rounded-xl text-sm border ${
              toast.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : toast.type === 'error'
                ? 'bg-red-500/10 border-red-500/30 text-red-300'
                : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          {[
            { label: `Students (${deptTag})`, value: scopedStudents.length, color: '#00C8FF' },
            { label: `Open Sessions (${deptTag})`, value: openSessions.length, color: '#00FF94' },
            { label: `Marked Today (${deptTag})`, value: uniquePresentToday, color: '#F0DB4F' },
            { label: `Defaulters (${deptTag})`, value: scopedDefaulters.length, color: '#FF4444' },
          ].map((s, i) => (
            <div key={i} className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-4 sm:p-5">
              <div className="text-xs text-slate-400 mb-2">{s.label}</div>
              <div className="text-2xl sm:text-3xl font-black tracking-tight" style={{ color: s.color }}>
                {loading ? '...' : s.value}
              </div>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-6 bg-[#0A1221] border border-cyan-500/10 rounded-xl p-1 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                activeTab === tab.id ? 'bg-amber-400 text-[#04080F]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ── OVERVIEW TAB ── */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-[#0A1221] border border-emerald-500/15 rounded-2xl p-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
                <div>
                  <h3 className="text-white font-bold text-base">🟢 Live Class Attendance Sessions</h3>
                  <p className="text-slate-400 text-xs mt-1">
                    Open a session before students scan. Closing a session auto-marks absent students.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={openSubjectId}
                    onChange={(e) => setOpenSubjectId(e.target.value)}
                    className="min-w-[190px] px-3 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                  >
                    {startSessionSubjects.length === 0 ? (
                      <option value="">No subjects available</option>
                    ) : (
                      startSessionSubjects.map((sub) => (
                        <option key={sub._id} value={sub._id}>
                          {sub.department?.code ? `[${sub.department.code}] ` : ''}
                          {sub.name} ({sub.code})
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    onClick={handleOpenSession}
                    disabled={sessionBusy || !openSubjectId}
                    className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-400 text-[#04080F] hover:opacity-90 cursor-pointer disabled:opacity-50"
                  >
                    ▶ Start Session
                  </button>
                </div>
              </div>

              {openSessions.length === 0 ? (
                <div className="bg-[#04080F] border border-white/5 rounded-xl p-4 text-xs text-slate-400 text-center">
                  No class session is open right now for {deptTag}. Select a subject above and click <b>Start Session</b>.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {openSessions.map((sess) => {
                    const sessMarked = records.filter(
                      (r) => String(r.session?._id || r.session) === String(sess._id) && r.status !== 'absent'
                    )
                    return (
                      <div key={sess._id} className="bg-[#04080F] border border-emerald-500/25 rounded-xl p-4 flex flex-col gap-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-white font-semibold text-sm">
                              {sess.subject?.department?.code && (
                                <span className="mr-1.5 text-[11px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300">
                                  {sess.subject.department.code}
                                </span>
                              )}
                              {sess.subject?.name} <span className="text-xs text-cyan-400">({sess.subject?.code})</span>
                            </p>
                            <p className="text-xs text-slate-400 mt-1">
                              Date: {sess.sessionDate} · Marked Present: <b className="text-emerald-400">{sessMarked.length || sess.totalPresent}</b>
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => navigate(`/scan?sessionId=${sess._id}`)}
                              className="px-3 py-2 rounded-lg text-xs border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                            >
                              📷 Kiosk
                            </button>
                            <button
                              onClick={() => handleCloseSession(sess._id)}
                              disabled={sessionBusy}
                              className="px-3 py-2 rounded-lg text-xs bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 cursor-pointer"
                            >
                              ⏹ Close &amp; Mark Absent
                            </button>
                          </div>
                        </div>
                        {sessMarked.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/5">
                            {sessMarked.map((m) => (
                              <span
                                key={m._id}
                                className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-300"
                              >
                                ✓ {m.student?.name} ({m.time})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <h3 className="text-white font-bold mb-4 text-sm sm:text-base">
                Today&apos;s Attendance ({todayIST} · {deptTag}) — {todayRecords.length} record(s)
              </h3>
              {loading ? (
                <p className="text-slate-400 text-sm">Loading...</p>
              ) : todayRecords.length === 0 ? (
                <p className="text-slate-500 text-sm text-center py-10">No attendance records marked today yet</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-white/10">
                        {['Student', 'Roll No', 'Dept', 'Subject', 'Time', 'Confidence', 'Status'].map((h) => (
                          <th key={h} className="text-left text-xs text-slate-400 uppercase pb-3 pr-4 font-medium">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {todayRecords.map((r) => {
                        const badge = STATUS_BADGE[r.status] || STATUS_BADGE.present
                        return (
                          <tr key={r._id} className="hover:bg-white/5">
                            <td className="py-3 pr-4 text-white font-medium">{r.student?.name}</td>
                            <td className="py-3 pr-4 text-slate-400">{r.student?.rollNumber}</td>
                            <td className="py-3 pr-4 text-xs text-cyan-300">
                              {r.student?.department?.code || r.subject?.department?.code || '—'}
                            </td>
                            <td className="py-3 pr-4 text-slate-300">{r.subject?.name}</td>
                            <td className="py-3 pr-4 text-slate-400">{r.time}</td>
                            <td className="py-3 pr-4 text-emerald-400">
                              {r.confidence > 0 ? `${r.confidence}%` : '—'}
                            </td>
                            <td className="py-3">
                              <span
                                className="px-2.5 py-1 rounded-full text-xs font-medium"
                                style={{ background: badge.bg, border: `1px solid ${badge.border}`, color: badge.color }}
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
          </div>
        )}

        {/* ── DEPARTMENTS TAB (Admin only) ── */}
        {activeTab === 'departments' && isAdmin && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#0A1221] border border-amber-500/15 rounded-2xl p-5 h-fit">
              <h3 className="text-white font-bold mb-2">🏛️ Add New Department</h3>
              <p className="text-xs text-slate-400 mb-4">
                Add BA, MBA, BCA, B.Sc. IT, etc. so students, subjects, and CSVs stay separated by department.
              </p>
              <form onSubmit={handleAddDepartment} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-slate-400 mb-1 uppercase">Department Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Master of Business Administration"
                    value={deptForm.name}
                    onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                    required
                    className="w-full px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 uppercase">Short Code</label>
                    <input
                      type="text"
                      placeholder="e.g. MBA or BA"
                      value={deptForm.code}
                      onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                      required
                      className="w-full px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 uppercase">Min Attendance %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={deptForm.minAttendancePercentage}
                      onChange={(e) => setDeptForm({ ...deptForm, minAttendancePercentage: e.target.value })}
                      required
                      className="w-full px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-3 rounded-xl text-sm font-semibold bg-amber-400 text-[#04080F] hover:opacity-90 cursor-pointer"
                >
                  ➕ Create Department
                </button>
              </form>
            </div>

            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <h3 className="text-white font-bold mb-4">Active Departments ({departments.length})</h3>
              <div className="space-y-3">
                {departments.map((d) => (
                  <div key={d._id} className="p-4 bg-[#04080F] rounded-xl border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                          {d.code}
                        </span>
                        <p className="text-white text-sm font-semibold">{d.name}</p>
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5">
                        {d.studentCount || 0} student(s) · {d.subjectCount || 0} subject(s) · Min {d.minAttendancePercentage}%
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setDeptFilter(d._id)
                          setActiveTab('overview')
                        }}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-cyan-500/25 text-cyan-300 hover:bg-cyan-500/10 cursor-pointer"
                      >
                        View
                      </button>
                      <button
                        onClick={() =>
                          setDeptModal({
                            open: true,
                            dept: d,
                            name: d.name,
                            code: d.code,
                            minAttendancePercentage: String(d.minAttendancePercentage || 75)
                          })
                        }
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteDepartment(d._id)}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── SUBJECTS & TIMETABLE TAB ── */}
        {activeTab === 'subjects' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-6">
              {isAdmin && (
                <div className="bg-[#0A1221] border border-amber-500/15 rounded-2xl p-5">
                  <h3 className="text-white font-bold mb-4">➕ Add New Subject</h3>
                  <form onSubmit={handleAddSubject} className="space-y-3.5">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1 uppercase">Department</label>
                      <select
                        value={subjectForm.departmentId}
                        onChange={(e) => setSubjectForm({ ...subjectForm, departmentId: e.target.value })}
                        required
                        className="w-full px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                      >
                        {departments.map((d) => (
                          <option key={d._id} value={d._id}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Subject Name (e.g. Financial Accounting)"
                        value={subjectForm.name}
                        onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                        required
                        className="px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                      />
                      <input
                        type="text"
                        placeholder="Subject Code (e.g. MBA101)"
                        value={subjectForm.code}
                        onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                        required
                        className="px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        value={subjectForm.semester}
                        onChange={(e) => setSubjectForm({ ...subjectForm, semester: e.target.value })}
                        className="px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                          <option key={s} value={s}>Semester {s}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="Min % (75)"
                        value={subjectForm.minAttendancePercentage}
                        onChange={(e) => setSubjectForm({ ...subjectForm, minAttendancePercentage: e.target.value })}
                        className="px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                      />
                    </div>
                    <p className="text-xs text-slate-400 pt-1">Initial Timetable Slot</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <select
                        value={subjectForm.dayOfWeek}
                        onChange={(e) => setSubjectForm({ ...subjectForm, dayOfWeek: e.target.value })}
                        className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                      >
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                      <input
                        type="time"
                        value={subjectForm.startTime}
                        onChange={(e) => setSubjectForm({ ...subjectForm, startTime: e.target.value })}
                        className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                      />
                      <input
                        type="time"
                        value={subjectForm.endTime}
                        onChange={(e) => setSubjectForm({ ...subjectForm, endTime: e.target.value })}
                        className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                      />
                      <input
                        type="text"
                        placeholder="Room"
                        value={subjectForm.room}
                        onChange={(e) => setSubjectForm({ ...subjectForm, room: e.target.value })}
                        className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={subjectLoading}
                      className="w-full py-3 rounded-xl text-sm font-semibold bg-amber-400 text-[#04080F] hover:opacity-90 cursor-pointer"
                    >
                      {subjectLoading ? 'Adding...' : '➕ Add Subject & Auto-Enroll Dept Students'}
                    </button>
                  </form>
                </div>
              )}

              <div className="bg-[#0A1221] border border-cyan-500/15 rounded-2xl p-5">
                <h3 className="text-white font-bold mb-4 text-sm">🗓️ Add Weekly Class Schedule</h3>
                <form onSubmit={handleAddSchedule} className="space-y-3">
                  <select
                    value={scheduleForm.subjectId}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, subjectId: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#04080F] border border-white/10 rounded-xl text-white"
                  >
                    {scopedSubjects.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.department?.code ? `[${s.department.code}] ` : ''}{s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <select
                      value={scheduleForm.dayOfWeek}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, dayOfWeek: e.target.value })}
                      className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                    >
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <input
                      type="time"
                      value={scheduleForm.startTime}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, startTime: e.target.value })}
                      className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                    />
                    <input
                      type="time"
                      value={scheduleForm.endTime}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, endTime: e.target.value })}
                      className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                    />
                    <input
                      type="text"
                      placeholder="Room"
                      value={scheduleForm.room}
                      onChange={(e) => setScheduleForm({ ...scheduleForm, room: e.target.value })}
                      className="px-2.5 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl text-xs font-semibold border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10 cursor-pointer"
                  >
                    + Add Class Slot
                  </button>
                </form>
              </div>
            </div>

            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <h3 className="text-white font-bold mb-4">📚 Subjects ({deptTag}: {scopedSubjects.length})</h3>
              {scopedSubjects.length === 0 ? (
                <p className="text-slate-500 text-sm text-center py-8">No subjects found for {deptTag}</p>
              ) : (
                <div className="space-y-3">
                  {scopedSubjects.map((s) => (
                    <div key={s._id} className="p-4 bg-[#04080F] rounded-xl border border-white/5 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-white text-sm font-semibold">{s.name}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {s.department?.code && (
                              <span className="text-xs text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded">
                                {s.department.code}
                              </span>
                            )}
                            <span className="text-xs text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded">{s.code}</span>
                            <span className="text-xs text-slate-400">Sem {s.semester}</span>
                            <span className="text-xs text-emerald-400">{s.enrolledCount || 0} enrolled</span>
                            <span className="text-xs text-slate-500">Min {s.minAttendancePercentage}%</span>
                          </div>
                        </div>
                        {isAdmin && (
                          <button
                            onClick={() => handleDeleteSubject(s._id)}
                            className="text-red-400 text-xs border border-red-500/20 hover:bg-red-500/10 px-3 py-1.5 rounded-lg cursor-pointer"
                          >
                            Archive / Delete
                          </button>
                        )}
                      </div>
                      {s.schedules?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {s.schedules.map((sc) => (
                            <span
                              key={sc._id}
                              className="inline-flex items-center gap-1.5 text-[11px] bg-white/5 border border-white/10 text-slate-300 px-2 py-0.5 rounded-md"
                            >
                              {sc.dayOfWeek} {sc.startTime}-{sc.endTime} {sc.room && `(${sc.room})`}
                              <button
                                onClick={() => handleDeleteSchedule(sc._id)}
                                className="text-red-400 hover:text-red-300 ml-1 cursor-pointer"
                                title="Remove slot"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── STUDENTS TAB ── */}
        {activeTab === 'students' && (
          <div className="space-y-5">
            <form onSubmit={handleBulkEnroll} className="bg-[#0A1221] border border-cyan-500/15 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <span className="text-xs text-cyan-400 font-semibold uppercase tracking-wider whitespace-nowrap">
                Enroll Student:
              </span>
              <select
                value={enrollForm.studentId}
                onChange={(e) => setEnrollForm({ ...enrollForm, studentId: e.target.value })}
                required
                className="flex-1 px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-xl text-white"
              >
                <option value="">Select Student...</option>
                {scopedStudents.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.rollNumber}) {s.department?.code ? `- ${s.department.code}` : ''}
                  </option>
                ))}
              </select>
              <select
                value={enrollForm.subjectId}
                onChange={(e) => setEnrollForm({ ...enrollForm, subjectId: e.target.value })}
                required
                className="flex-1 px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-xl text-white"
              >
                {scopedSubjects.map((sub) => (
                  <option key={sub._id} value={sub._id}>
                    {sub.department?.code ? `[${sub.department.code}] ` : ''}{sub.name} ({sub.code})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-400 text-[#04080F] cursor-pointer"
              >
                + Enroll
              </button>
            </form>

            <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
                <h3 className="text-white font-bold">
                  Students ({deptTag}: {visibleStudents.length})
                </h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Search name or roll..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full sm:w-48 px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-xl text-white outline-none focus:border-cyan-500/50"
                  />
                  <select
                    value={studentSort}
                    onChange={(e) => setStudentSort(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-xl text-white"
                  >
                    <option value="name_asc">Sort: Name (A–Z)</option>
                    <option value="roll_asc">Sort: Roll No</option>
                    <option value="sem_asc">Sort: Semester</option>
                    <option value="pct_asc">Sort: Attendance % (Low→High)</option>
                    <option value="pct_desc">Sort: Attendance % (High→Low)</option>
                  </select>
                  <button
                    onClick={exportStudentsCsv}
                    disabled={visibleStudents.length === 0}
                    className="px-3 py-2 rounded-xl text-xs border border-cyan-500/25 text-cyan-300 hover:bg-cyan-500/10 cursor-pointer disabled:opacity-40"
                  >
                    ⬇️ Students CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10">
                      {['Name', 'Roll No', 'Dept / Sem', 'AI Face', 'Attendance %', 'Actions'].map((h) => (
                        <th key={h} className="text-left text-xs text-slate-400 uppercase pb-3 pr-4 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {visibleStudents.map((s) => {
                      const def = defaulterMap.get(String(s._id))
                      return (
                        <tr key={s._id} className="hover:bg-white/5">
                          <td className="py-3 pr-4">
                            <p className="text-white font-medium">{s.name}</p>
                            <p className="text-slate-500 text-xs">{s.email}</p>
                          </td>
                          <td className="py-3 pr-4 text-slate-400">{s.rollNumber}</td>
                          <td className="py-3 pr-4 text-xs">
                            <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300">
                              {s.department?.code || '—'}
                            </span>
                            <span className="ml-1.5 text-slate-400">Sem {s.semester || '—'}</span>
                          </td>
                          <td className="py-3 pr-4">
                            {s.isFaceRegistered ? (
                              <span className="text-xs px-2 py-1 rounded-full text-emerald-400 bg-emerald-400/10 border border-emerald-400/20">
                                ✓ {s.faceProfile?.captureCount || 1} pose(s)
                              </span>
                            ) : (
                              <span className="text-xs px-2 py-1 rounded-full text-slate-400 bg-white/5 border border-white/10">
                                ✗ Not set
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <span className="font-semibold" style={{ color: s._total > 0 ? getStatusColor(s._pct) : '#94a3b8' }}>
                              {s._total > 0 ? `${s._pct}% (${s._attended}/${s._total})` : '—'}
                            </span>
                            {def && <span className="ml-1.5 text-xs text-amber-400">⚠️</span>}
                          </td>
                          <td className="py-3 flex flex-wrap gap-1.5">
                            {isAdmin && (
                              <button
                                onClick={() =>
                                  setEditStudentModal({
                                    open: true,
                                    student: s,
                                    departmentId: s.department?._id || departments[0]?._id || '',
                                    semester: String(s.semester || 6)
                                  })
                                }
                                className="text-xs px-2.5 py-1 rounded-lg border border-white/10 text-slate-300 hover:border-cyan-500/40 cursor-pointer"
                              >
                                ✏️ Dept/Sem
                              </button>
                            )}
                            {isAdmin && s.isFaceRegistered && (
                              <button
                                onClick={() => handleResetFace(s)}
                                className="text-xs px-2.5 py-1 rounded-lg border border-amber-500/25 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                              >
                                Reset Face
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                onClick={() => setDeleteModal({ open: true, student: s })}
                                className="text-xs px-2.5 py-1 rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10 cursor-pointer"
                              >
                                🗑️
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ── DEFAULTERS TAB ── */}
        {activeTab === 'defaulters' && (
          <div className="bg-[#0A1221] border border-red-500/15 rounded-2xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-white font-bold">⚠️ Defaulters ({deptTag})</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Sorted lowest attendance first · Export matches active department filter
                </p>
              </div>
              <button
                onClick={exportDefaultersCsv}
                disabled={scopedDefaulters.length === 0}
                className="px-4 py-2 rounded-xl text-xs border border-red-500/30 text-red-300 hover:bg-red-500/10 cursor-pointer disabled:opacity-50"
              >
                ⬇️ Export {deptTag} Defaulters CSV
              </button>
            </div>

            {scopedDefaulters.length === 0 ? (
              <p className="text-emerald-400 text-sm text-center py-10">
                🎉 No attendance defaulters in {deptTag}!
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10">
                      {['Student', 'Roll No', 'Dept / Sem', 'Overall', 'Subjects Below Threshold'].map((h) => (
                        <th key={h} className="text-left text-xs text-slate-400 uppercase pb-3 pr-4 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {scopedDefaulters.map((d) => (
                      <tr key={d.student._id} className="hover:bg-white/5">
                        <td className="py-3 pr-4 text-white font-medium">{d.student.name}</td>
                        <td className="py-3 pr-4 text-slate-400">{d.student.rollNumber}</td>
                        <td className="py-3 pr-4 text-xs text-cyan-300">
                          {d.student.department?.code || '—'} · Sem {d.student.semester || '—'}
                        </td>
                        <td className="py-3 pr-4">
                          <span className="font-bold text-red-400">
                            {d.overallPercentage}% ({d.overallAttended}/{d.overallTotal})
                          </span>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {d.belowSubjects.map((bs) => (
                              <span
                                key={bs.subjectId}
                                className="text-xs px-2 py-0.5 rounded bg-red-500/10 border border-red-500/25 text-red-300"
                              >
                                {bs.subject}: {bs.percentage}%
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── RECORDS TAB ── */}
        {activeTab === 'records' && (
          <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
            <div className="flex flex-col gap-3 mb-5">
              <div className="flex items-center justify-between">
                <h3 className="text-white font-bold">Records ({deptTag}: {filteredRecords.length})</h3>
                <button
                  onClick={exportRecordsCsv}
                  className="px-3 py-1.5 rounded-lg text-xs border border-cyan-500/25 text-cyan-300 hover:bg-cyan-500/10 cursor-pointer"
                >
                  ⬇️ Export CSV
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <input
                  type="text"
                  placeholder="Search student..."
                  value={recFilters.search}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, search: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                />
                <select
                  value={recFilters.subjectId}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, subjectId: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                >
                  <option value="">All Subjects</option>
                  {scopedSubjects.map((s) => (
                    <option key={s._id} value={s._id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={recFilters.status}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, status: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                >
                  <option value="">All Status</option>
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="excused">Excused</option>
                </select>
                <select
                  value={recFilters.sortBy}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, sortBy: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                >
                  <option value="date_desc">Sort: Newest Date</option>
                  <option value="date_asc">Sort: Oldest Date</option>
                  <option value="name_asc">Sort: Student Name</option>
                  <option value="roll_asc">Sort: Roll No</option>
                  <option value="subject_asc">Sort: Subject</option>
                </select>
                <input
                  type="date"
                  value={recFilters.dateFrom}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, dateFrom: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                />
                <input
                  type="date"
                  value={recFilters.dateTo}
                  onChange={(e) => {
                    setRecFilters({ ...recFilters, dateTo: e.target.value })
                    setPage(1)
                  }}
                  className="px-3 py-2 text-xs bg-[#04080F] border border-white/10 rounded-lg text-white"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10">
                    {['Student', 'Roll No', 'Dept', 'Subject', 'Date', 'Time', 'Conf', 'Status', 'Action'].map((h) => (
                      <th key={h} className="text-left text-xs text-slate-400 uppercase pb-3 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {paginatedRecords.map((r) => {
                    const badge = STATUS_BADGE[r.status] || STATUS_BADGE.present
                    return (
                      <tr key={r._id} className="hover:bg-white/5">
                        <td className="py-3 pr-3 text-white font-medium">{r.student?.name}</td>
                        <td className="py-3 pr-3 text-slate-400">{r.student?.rollNumber}</td>
                        <td className="py-3 pr-3 text-xs text-cyan-300">
                          {r.student?.department?.code || r.subject?.department?.code || '—'}
                        </td>
                        <td className="py-3 pr-3 text-slate-300">{r.subject?.name || 'Subject'}</td>
                        <td className="py-3 pr-3 text-slate-400">{r.date}</td>
                        <td className="py-3 pr-3 text-slate-400">{r.time}</td>
                        <td className="py-3 pr-3 text-emerald-400">
                          {r.confidence > 0 ? `${r.confidence}%` : '—'}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className="px-2.5 py-1 rounded-full text-xs font-medium"
                            style={{ background: badge.bg, border: `1px solid ${badge.border}`, color: badge.color }}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3">
                          <button
                            onClick={() =>
                              setEditRecordModal({
                                open: true,
                                record: r,
                                status: r.status,
                                remarks: r.remarks || ''
                              })
                            }
                            className="text-xs px-2.5 py-1 rounded-lg border border-white/10 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 cursor-pointer"
                          >
                            ✏️ Edit
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-5 pt-4 border-t border-white/10 text-xs text-slate-400">
                <span>
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-3 py-1.5 rounded-lg border border-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="px-3 py-1.5 rounded-lg border border-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── AUDIT LOGS TAB ── */}
        {activeTab === 'audit' && isAdmin && (
          <div className="bg-[#0A1221] border border-cyan-500/10 rounded-2xl p-5">
            <h3 className="text-white font-bold mb-4">🛡️ System Audit Logs ({auditLogs.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10">
                    {['Time', 'Actor', 'Action', 'Collection', 'Details'].map((h) => (
                      <th key={h} className="text-left text-xs text-slate-400 uppercase pb-3 pr-4 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {auditLogs.map((log) => (
                    <tr key={log._id} className="hover:bg-white/5">
                      <td className="py-2.5 pr-4 text-xs text-slate-400 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-white">
                        {log.actor?.name || 'System'} ({log.actor?.rollNumber || '—'})
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className="text-xs px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-300">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-cyan-400">{log.targetCollection}</td>
                      <td className="py-2.5 text-xs text-slate-400 max-w-xs truncate">
                        {JSON.stringify(log.metadata || {})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default AdminPanel
