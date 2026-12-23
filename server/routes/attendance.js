const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const AttendanceSession = require('../models/AttendanceSession');
const Enrollment = require('../models/Enrollment');
const FaceProfile = require('../models/FaceProfile');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/authMiddleware');
const {
  getISTDateTime,
  parseTimeToMinutes,
  isValidObjectId,
  logAudit,
  notifyLowAttendanceIfNeeded
} = require('../utils/helpers');
const { computeStudentSubjectStats } = require('../utils/attendanceStats');

// ── MARK ATTENDANCE (Face Scan — requires open session)
router.post('/mark', protect, async (req, res) => {
  try {
    const { sessionId, studentId, confidence, livenessVerified } = req.body;

    if (!sessionId || !isValidObjectId(sessionId)) {
      return res.status(400).json({ message: 'Valid open sessionId is required' });
    }

    const session = await AttendanceSession.findById(sessionId)
      .populate('subject', 'name code minAttendancePercentage')
      .populate('schedule', 'startTime graceMinutes');

    if (!session) {
      return res.status(404).json({ message: 'Attendance session not found' });
    }
    if (session.status !== 'open') {
      return res.status(400).json({ message: 'This attendance session is closed' });
    }

    // Students may only mark their own attendance; teachers/admins can mark any student in Kiosk mode
    const targetStudentId =
      req.user.role === 'student'
        ? req.user._id
        : studentId && isValidObjectId(studentId)
        ? studentId
        : null;

    if (!targetStudentId) {
      return res.status(400).json({ message: 'Valid studentId is required' });
    }

    // Verify student is enrolled in this subject (if enrollments exist for subject)
    const enrollmentCount = await Enrollment.countDocuments({ subject: session.subject._id, status: 'active' });
    if (enrollmentCount > 0) {
      const enrolled = await Enrollment.findOne({
        student: targetStudentId,
        subject: session.subject._id,
        status: 'active'
      });
      if (!enrolled) {
        return res.status(403).json({ message: 'Student is not enrolled in this subject' });
      }
    }

    const existing = await Attendance.findOne({
      session: session._id,
      student: targetStudentId
    });
    if (existing) {
      return res.status(400).json({
        message: 'Attendance already marked for this session'
      });
    }

    const { date, time, minutesFromMidnight } = getISTDateTime();

    // Determine 'present' vs 'late' using schedule startTime + graceMinutes
    let status = 'present';
    if (session.schedule && session.schedule.startTime) {
      const startMin = parseTimeToMinutes(session.schedule.startTime);
      const grace = session.schedule.graceMinutes ?? 10;
      if (startMin !== null && minutesFromMidnight > startMin + grace) {
        status = 'late';
      }
    }

    const cleanConfidence =
      typeof confidence === 'number' && Number.isFinite(confidence)
        ? Math.min(100, Math.max(0, Math.round(confidence)))
        : 0;

    const attendance = await Attendance.create({
      session: session._id,
      student: targetStudentId,
      subject: session.subject._id,
      date,
      time,
      markedAt: new Date(),
      status,
      confidence: cleanConfidence,
      livenessVerified: Boolean(livenessVerified),
      markedMethod: 'face_scan'
    });

    await Promise.all([
      AttendanceSession.findByIdAndUpdate(session._id, { $inc: { totalPresent: 1 } }),
      FaceProfile.findOneAndUpdate({ user: targetStudentId }, { lastMatchedAt: new Date() }),
      Notification.create({
        recipient: targetStudentId,
        type: 'attendance_marked',
        title: `Marked ${status === 'late' ? 'Late' : 'Present'}: ${session.subject.name}`,
        message: `Your attendance for ${session.subject.name} on ${date} at ${time} was recorded (${cleanConfidence}% AI match).`,
        relatedSubject: session.subject._id
      })
    ]);

    const populated = await Attendance.findById(attendance._id)
      .populate('student', 'name rollNumber')
      .populate('subject', 'name code');

    res.status(201).json({
      message: `✅ Attendance marked (${status})!`,
      attendance: populated
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: 'Attendance already marked for this session' });
    }
    console.error('MARK ATTENDANCE ERROR:', err);
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── MANUAL ATTENDANCE OVERRIDE (Admin / Teacher)
router.patch('/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid attendance ID' });
    }

    const { status, remarks } = req.body;
    if (!['present', 'late', 'absent', 'excused'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status value' });
    }

    const record = await Attendance.findById(req.params.id).populate('subject', 'name minAttendancePercentage');
    if (!record) return res.status(404).json({ message: 'Attendance record not found' });

    const prevStatus = record.status;
    record.status = status;
    record.markedMethod = 'manual_admin';
    record.updatedBy = req.user._id;
    if (remarks !== undefined) record.remarks = String(remarks).trim();
    await record.save();

    // Sync session counters
    const [presentCount, absentCount] = await Promise.all([
      Attendance.countDocuments({ session: record.session, status: { $in: ['present', 'late'] } }),
      Attendance.countDocuments({ session: record.session, status: 'absent' })
    ]);
    await AttendanceSession.findByIdAndUpdate(record.session, {
      totalPresent: presentCount,
      totalAbsent: absentCount
    });

    if (status === 'absent' && record.subject) {
      const stats = await computeStudentSubjectStats(record.student);
      const subjStat = stats.find((s) => String(s.subjectId) === String(record.subject._id));
      if (subjStat && subjStat.isBelowThreshold) {
        await notifyLowAttendanceIfNeeded({
          studentId: record.student,
          subjectId: record.subject._id,
          subjectName: record.subject.name,
          percentage: subjStat.percentage,
          threshold: record.subject.minAttendancePercentage || 75
        });
      }
    }

    await logAudit({
      actor: req.user._id,
      action: 'ATTENDANCE_OVERRIDDEN',
      targetCollection: 'attendances',
      targetId: record._id,
      metadata: { previousStatus: prevStatus, newStatus: status, remarks: record.remarks }
    });

    const updated = await Attendance.findById(record._id)
      .populate('student', 'name rollNumber')
      .populate('subject', 'name code')
      .populate('updatedBy', 'name rollNumber');

    res.json({ message: '✅ Attendance updated', attendance: updated });
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── GET STUDENT ATTENDANCE RECORDS (Own or Admin/Teacher)
router.get('/student/:studentId', protect, async (req, res) => {
  try {
    const { studentId } = req.params;
    if (!isValidObjectId(studentId)) {
      return res.status(400).json({ message: 'Invalid student ID' });
    }
    if (req.user.role === 'student' && String(req.user._id) !== String(studentId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const records = await Attendance.find({ student: studentId })
      .populate('subject', 'name code isActive')
      .populate('session', 'sessionDate status')
      .sort({ date: -1, createdAt: -1 });

    res.json(records);
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── GET ACCURATE SUBJECT-WISE STATS FOR STUDENT
router.get('/stats/:studentId', protect, async (req, res) => {
  try {
    const { studentId } = req.params;
    if (!isValidObjectId(studentId)) {
      return res.status(400).json({ message: 'Invalid student ID' });
    }
    if (req.user.role === 'student' && String(req.user._id) !== String(studentId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const stats = await computeStudentSubjectStats(studentId);
    res.json(stats);
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── GET DEFAULTERS LIST (< threshold) FOR ADMIN / TEACHER
router.get('/defaulters', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const userQuery = { role: 'student', isActive: true };
    if (req.query.departmentId && isValidObjectId(req.query.departmentId)) {
      userQuery.department = req.query.departmentId;
    }

    const students = await User.find(userQuery)
      .select('name rollNumber email semester department')
      .populate('department', 'name code minAttendancePercentage');
    const defaulters = [];

    for (const st of students) {
      const stats = await computeStudentSubjectStats(st._id);
      const totalAttended = stats.reduce((sum, s) => sum + s.attended, 0);
      const totalConducted = stats.reduce((sum, s) => sum + s.total, 0);
      const overallPct = totalConducted > 0 ? Math.round((totalAttended / totalConducted) * 100) : 0;
      const belowSubjects = stats.filter((s) => s.isBelowThreshold);
      const deptThreshold = st.department?.minAttendancePercentage || 75;

      if ((totalConducted > 0 && overallPct < deptThreshold) || belowSubjects.length > 0) {
        defaulters.push({
          student: st,
          overallAttended: totalAttended,
          overallTotal: totalConducted,
          overallPercentage: overallPct,
          belowSubjects
        });
      }
    }

    res.json(defaulters);
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── GET ALL ATTENDANCE WITH FILTERS & PAGINATION (Admin / Teacher)
router.get('/all', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const { sessionId, subjectId, departmentId, status, dateFrom, dateTo, search, page, limit } = req.query;
    const query = {};

    if (sessionId && isValidObjectId(sessionId)) query.session = sessionId;
    if (subjectId && isValidObjectId(subjectId)) query.subject = subjectId;
    if (status && ['present', 'late', 'absent', 'excused'].includes(status)) query.status = status;
    if (dateFrom || dateTo) {
      query.date = {};
      if (dateFrom) query.date.$gte = dateFrom;
      if (dateTo) query.date.$lte = dateTo;
    }

    let records = await Attendance.find(query)
      .populate({
        path: 'student',
        select: 'name rollNumber email semester department',
        populate: { path: 'department', select: 'name code' }
      })
      .populate({
        path: 'subject',
        select: 'name code isActive department',
        populate: { path: 'department', select: 'name code' }
      })
      .populate('session', 'sessionDate status')
      .sort({ date: -1, createdAt: -1 });

    if (departmentId && isValidObjectId(departmentId)) {
      records = records.filter(
        (r) =>
          String(r.subject?.department?._id || r.subject?.department) === departmentId ||
          String(r.student?.department?._id || r.student?.department) === departmentId
      );
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      records = records.filter(
        (r) =>
          r.student?.name?.toLowerCase().includes(q) ||
          r.student?.rollNumber?.toLowerCase().includes(q) ||
          r.subject?.name?.toLowerCase().includes(q) ||
          r.subject?.code?.toLowerCase().includes(q)
      );
    }

    // Support optional pagination while keeping flat array fallback if page/limit omitted
    if (page || limit) {
      const p = Math.max(1, Number(page) || 1);
      const l = Math.min(200, Math.max(1, Number(limit) || 25));
      const total = records.length;
      const items = records.slice((p - 1) * l, p * l);
      return res.json({ items, total, page: p, totalPages: Math.max(1, Math.ceil(total / l)) });
    }

    res.json(records);
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

module.exports = router;
