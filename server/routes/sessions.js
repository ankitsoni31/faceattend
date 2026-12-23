const express = require('express');
const router = express.Router();
const AttendanceSession = require('../models/AttendanceSession');
const Attendance = require('../models/Attendance');
const Subject = require('../models/Subject');
const ClassSchedule = require('../models/ClassSchedule');
const Enrollment = require('../models/Enrollment');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/authMiddleware');
const { getISTDateTime, isValidObjectId, logAudit, notifyLowAttendanceIfNeeded } = require('../utils/helpers');
const { computeStudentSubjectStats } = require('../utils/attendanceStats');

// ── GET SESSIONS (filtered by status/date/subject)
router.get('/', protect, async (req, res) => {
  try {
    const query = {};
    if (req.query.status && req.query.status !== 'all') {
      query.status = req.query.status;
    }
    if (req.query.date) {
      query.sessionDate = req.query.date;
    }
    if (req.query.subjectId && isValidObjectId(req.query.subjectId)) {
      query.subject = req.query.subjectId;
    }

    if (req.user.role === 'student' && !query.subject) {
      const enrollments = await Enrollment.find({ student: req.user._id, status: 'active' }).select('subject');
      query.subject = { $in: enrollments.map((e) => e.subject) };
    }

    const sessions = await AttendanceSession.find(query)
      .populate({
        path: 'subject',
        select: 'name code semester minAttendancePercentage department',
        populate: { path: 'department', select: 'name code' }
      })
      .populate('schedule', 'dayOfWeek startTime endTime room graceMinutes')
      .populate('conductedBy', 'name rollNumber')
      .sort({ startedAt: -1 })
      .limit(50);

    // Attach student's own attendance status if caller is a student
    if (req.user.role === 'student' && sessions.length > 0) {
      const marks = await Attendance.find({
        student: req.user._id,
        session: { $in: sessions.map((s) => s._id) }
      }).select('session status time confidence');
      const markMap = new Map(marks.map((m) => [String(m.session), m]));

      return res.json(
        sessions.map((s) => {
          const m = markMap.get(String(s._id));
          return {
            ...s.toObject(),
            myAttendance: m || null
          };
        })
      );
    }

    res.json(sessions);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── OPEN NEW ATTENDANCE SESSION (Admin / Teacher)
router.post('/open', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const { subjectId, scheduleId } = req.body;
    if (!subjectId || !isValidObjectId(subjectId)) {
      return res.status(400).json({ message: 'Valid subjectId is required' });
    }

    const subject = await Subject.findById(subjectId);
    if (!subject || subject.isActive === false) {
      return res.status(404).json({ message: 'Active subject not found' });
    }

    const { date, dayOfWeek } = getISTDateTime();

    const existingOpen = await AttendanceSession.findOne({
      subject: subject._id,
      sessionDate: date,
      status: 'open'
    });
    if (existingOpen) {
      return res.status(400).json({
        message: `An attendance session for ${subject.name} is already open today`,
        session: existingOpen
      });
    }

    let resolvedScheduleId = null;
    if (scheduleId && isValidObjectId(scheduleId)) {
      resolvedScheduleId = scheduleId;
    } else {
      const matchingSchedule = await ClassSchedule.findOne({
        subject: subject._id,
        dayOfWeek,
        isActive: true
      });
      if (matchingSchedule) resolvedScheduleId = matchingSchedule._id;
    }

    const session = await AttendanceSession.create({
      subject: subject._id,
      schedule: resolvedScheduleId,
      conductedBy: req.user._id,
      sessionDate: date,
      startedAt: new Date(),
      status: 'open'
    });

    // Notify enrolled students that session is open
    const enrollments = await Enrollment.find({ subject: subject._id, status: 'active' }).select('student');
    if (enrollments.length > 0) {
      await Notification.insertMany(
        enrollments.map((e) => ({
          recipient: e.student,
          type: 'session_opened',
          title: `Attendance Open: ${subject.name}`,
          message: `${req.user.name} opened attendance for ${subject.name} (${subject.code}). Scan your face now.`,
          relatedSubject: subject._id
        }))
      ).catch(() => {});
    }

    await logAudit({
      actor: req.user._id,
      action: 'SESSION_OPENED',
      targetCollection: 'attendance_sessions',
      targetId: session._id,
      metadata: { subject: subject.name, sessionDate: date }
    });

    const populated = await AttendanceSession.findById(session._id)
      .populate('subject', 'name code semester')
      .populate('schedule', 'dayOfWeek startTime endTime room graceMinutes')
      .populate('conductedBy', 'name rollNumber');

    res.status(201).json({
      message: `✅ Attendance session opened for ${subject.name}`,
      session: populated
    });
  } catch (err) {
    console.error('OPEN SESSION ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

// ── CLOSE ATTENDANCE SESSION & AUTO-MARK ABSENT FOR UNSCANNED ENROLLED STUDENTS
router.post('/:id/close', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid session ID' });
    }

    const session = await AttendanceSession.findById(req.params.id).populate('subject', 'name code minAttendancePercentage');
    if (!session) return res.status(404).json({ message: 'Session not found' });
    if (session.status !== 'open') {
      return res.status(400).json({ message: `Session is already ${session.status}` });
    }

    const { time } = getISTDateTime();
    const enrolled = await Enrollment.find({ subject: session.subject._id, status: 'active' }).select('student');
    const existingMarks = await Attendance.find({ session: session._id }).select('student status');
    const markedSet = new Set(existingMarks.map((m) => String(m.student)));

    const absentDocs = enrolled
      .filter((e) => !markedSet.has(String(e.student)))
      .map((e) => ({
        session: session._id,
        student: e.student,
        subject: session.subject._id,
        date: session.sessionDate,
        time,
        markedAt: new Date(),
        status: 'absent',
        confidence: 0,
        livenessVerified: false,
        markedMethod: 'auto_absent',
        remarks: 'Auto-marked absent when session closed'
      }));

    if (absentDocs.length > 0) {
      await Attendance.insertMany(absentDocs, { ordered: false }).catch(() => {});
    }

    const [totalPresent, totalAbsent] = await Promise.all([
      Attendance.countDocuments({ session: session._id, status: { $in: ['present', 'late'] } }),
      Attendance.countDocuments({ session: session._id, status: 'absent' })
    ]);

    session.status = 'closed';
    session.closedAt = new Date();
    session.totalPresent = totalPresent;
    session.totalAbsent = totalAbsent;
    await session.save();

    // Check low attendance alerts for newly marked absent students
    const threshold = session.subject.minAttendancePercentage || 75;
    for (const absDoc of absentDocs) {
      const stats = await computeStudentSubjectStats(absDoc.student);
      const subjStat = stats.find((s) => String(s.subjectId) === String(session.subject._id));
      if (subjStat && subjStat.isBelowThreshold) {
        await notifyLowAttendanceIfNeeded({
          studentId: absDoc.student,
          subjectId: session.subject._id,
          subjectName: session.subject.name,
          percentage: subjStat.percentage,
          threshold
        });
      }
    }

    await logAudit({
      actor: req.user._id,
      action: 'SESSION_CLOSED',
      targetCollection: 'attendance_sessions',
      targetId: session._id,
      metadata: {
        subject: session.subject.name,
        totalPresent,
        totalAbsent,
        autoMarkedAbsent: absentDocs.length
      }
    });

    res.json({
      message: `✅ Session closed. Present: ${totalPresent}, Absent marked: ${absentDocs.length}`,
      session
    });
  } catch (err) {
    console.error('CLOSE SESSION ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
