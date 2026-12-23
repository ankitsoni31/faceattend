const express = require('express');
const router = express.Router();
const Subject = require('../models/Subject');
const Department = require('../models/Department');
const ClassSchedule = require('../models/ClassSchedule');
const Enrollment = require('../models/Enrollment');
const Attendance = require('../models/Attendance');
const AttendanceSession = require('../models/AttendanceSession');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/authMiddleware');
const { isValidObjectId, parseTimeToMinutes, logAudit } = require('../utils/helpers');

// ── GET ALL SUBJECTS (with schedules & enrolled count)
router.get('/', async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const filter = includeArchived ? {} : { isActive: true };

    const subjects = await Subject.find(filter)
      .populate('department', 'name code minAttendancePercentage')
      .populate('teacher', 'name rollNumber')
      .sort({ createdAt: 1 });

    const subjectIds = subjects.map((s) => s._id);
    const [schedules, enrollmentCounts] = await Promise.all([
      ClassSchedule.find({ subject: { $in: subjectIds }, isActive: true }).sort({ dayOfWeek: 1, startTime: 1 }),
      Enrollment.aggregate([
        { $match: { subject: { $in: subjectIds }, status: 'active' } },
        { $group: { _id: '$subject', count: { $sum: 1 } } }
      ])
    ]);

    const scheduleMap = new Map();
    schedules.forEach((sc) => {
      const k = String(sc.subject);
      if (!scheduleMap.has(k)) scheduleMap.set(k, []);
      scheduleMap.get(k).push(sc);
    });

    const countMap = new Map(enrollmentCounts.map((c) => [String(c._id), c.count]));

    const enriched = subjects.map((s) => ({
      ...s.toObject(),
      schedules: scheduleMap.get(String(s._id)) || [],
      enrolledCount: countMap.get(String(s._id)) || 0
    }));

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── ADD SUBJECT (Admin only)
router.post('/add', protect, authorize('admin'), async (req, res) => {
  try {
    const {
      name,
      code,
      time,
      departmentId,
      teacherId,
      semester,
      minAttendancePercentage,
      schedule,
      autoEnroll = true
    } = req.body;

    if (!name || !code) {
      return res.status(400).json({ message: 'Subject name and code are required' });
    }

    const cleanCode = String(code).trim().toUpperCase();
    const existing = await Subject.findOne({ code: cleanCode });
    if (existing) {
      return res.status(400).json({ message: 'Subject with this code already exists' });
    }

    let deptDoc = null;
    if (departmentId && isValidObjectId(departmentId)) {
      deptDoc = await Department.findById(departmentId);
    }
    if (!deptDoc) {
      deptDoc = await Department.findOne({ isActive: true }).sort({ createdAt: 1 });
    }

    const semNum = Number(semester) >= 1 && Number(semester) <= 8 ? Number(semester) : 6;
    const minPct =
      typeof minAttendancePercentage === 'number' || minAttendancePercentage
        ? Number(minAttendancePercentage)
        : deptDoc?.minAttendancePercentage || 75;

    const subject = await Subject.create({
      name: String(name).trim(),
      code: cleanCode,
      time: (time || '').trim(),
      department: deptDoc ? deptDoc._id : null,
      teacher: teacherId && isValidObjectId(teacherId) ? teacherId : req.user._id,
      semester: semNum,
      minAttendancePercentage: minPct
    });

    // Optional initial timetable slot
    if (schedule && schedule.dayOfWeek && schedule.startTime && schedule.endTime) {
      const sMin = parseTimeToMinutes(schedule.startTime);
      const eMin = parseTimeToMinutes(schedule.endTime);
      if (sMin !== null && eMin !== null && eMin > sMin) {
        await ClassSchedule.create({
          subject: subject._id,
          dayOfWeek: schedule.dayOfWeek,
          startTime: schedule.startTime.trim(),
          endTime: schedule.endTime.trim(),
          room: (schedule.room || '').trim(),
          graceMinutes: Number(schedule.graceMinutes) >= 0 ? Number(schedule.graceMinutes) : 10
        });
      }
    }

    // Optional auto-enroll students in matching department & semester
    let enrolledCount = 0;
    if (autoEnroll && deptDoc) {
      const students = await User.find({
        role: 'student',
        isActive: true,
        department: deptDoc._id,
        semester: semNum
      }).select('_id');

      if (students.length > 0) {
        await Enrollment.insertMany(
          students.map((st) => ({
            student: st._id,
            subject: subject._id,
            academicYear: '2026-27',
            semester: semNum,
            status: 'active'
          })),
          { ordered: false }
        ).catch(() => {});
        enrolledCount = students.length;
      }
    }

    await logAudit({
      actor: req.user._id,
      action: 'SUBJECT_CREATED',
      targetCollection: 'subjects',
      targetId: subject._id,
      metadata: { name: subject.name, code: subject.code, enrolledCount }
    });

    res.status(201).json({ message: '✅ Subject added!', subject, enrolledCount });
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── UPDATE SUBJECT (Admin only)
router.patch('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid subject ID' });
    }

    const allowed = {};
    if (req.body.name) allowed.name = String(req.body.name).trim();
    if (req.body.time !== undefined) allowed.time = String(req.body.time).trim();
    if (req.body.teacherId && isValidObjectId(req.body.teacherId)) allowed.teacher = req.body.teacherId;
    if (req.body.minAttendancePercentage !== undefined) {
      allowed.minAttendancePercentage = Number(req.body.minAttendancePercentage);
    }
    if (req.body.isActive !== undefined) allowed.isActive = Boolean(req.body.isActive);

    const updated = await Subject.findByIdAndUpdate(req.params.id, allowed, { new: true });
    if (!updated) return res.status(404).json({ message: 'Subject not found' });

    await logAudit({
      actor: req.user._id,
      action: 'SUBJECT_UPDATED',
      targetCollection: 'subjects',
      targetId: updated._id,
      metadata: allowed
    });

    res.json({ message: '✅ Subject updated!', subject: updated });
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

// ── DELETE / ARCHIVE SUBJECT (Admin only — preserves historical attendance integrity)
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid subject ID' });
    }

    const subject = await Subject.findById(req.params.id);
    if (!subject) return res.status(404).json({ message: 'Subject not found' });

    const [hasAttendance, hasSessions] = await Promise.all([
      Attendance.exists({ subject: subject._id }),
      AttendanceSession.exists({ subject: subject._id })
    ]);

    if (hasAttendance || hasSessions) {
      subject.isActive = false;
      await subject.save();
      await Enrollment.updateMany({ subject: subject._id, status: 'active' }, { status: 'dropped' });

      await logAudit({
        actor: req.user._id,
        action: 'SUBJECT_DELETED',
        targetCollection: 'subjects',
        targetId: subject._id,
        metadata: { mode: 'archived_to_preserve_history', code: subject.code }
      });

      return res.json({
        message: '✅ Subject archived (existing attendance history preserved)',
        archived: true
      });
    }

    await Promise.all([
      ClassSchedule.deleteMany({ subject: subject._id }),
      Enrollment.deleteMany({ subject: subject._id }),
      Subject.findByIdAndDelete(subject._id)
    ]);

    await logAudit({
      actor: req.user._id,
      action: 'SUBJECT_DELETED',
      targetCollection: 'subjects',
      targetId: subject._id,
      metadata: { mode: 'hard_deleted', code: subject.code }
    });

    res.json({ message: '✅ Subject deleted!', archived: false });
  } catch (err) {
    res.status(500).json({ message: '❌ Server error', error: err.message });
  }
});

module.exports = router;
