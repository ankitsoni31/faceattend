const express = require('express');
const Department = require('../models/Department');
const Enrollment = require('../models/Enrollment');
const ClassSchedule = require('../models/ClassSchedule');
const Subject = require('../models/Subject');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/authMiddleware');
const { isValidObjectId, parseTimeToMinutes, logAudit } = require('../utils/helpers');

const departmentsRouter = express.Router();
const enrollmentsRouter = express.Router();
const schedulesRouter = express.Router();

// ════════════ DEPARTMENTS ════════════
departmentsRouter.get('/', async (req, res) => {
  try {
    const departments = await Department.find({ isActive: true })
      .populate('headOfDepartment', 'name rollNumber')
      .sort({ name: 1 });

    const deptIds = departments.map((d) => d._id);
    const [studentCounts, subjectCounts] = await Promise.all([
      User.aggregate([
        { $match: { department: { $in: deptIds }, role: 'student', isActive: true } },
        { $group: { _id: '$department', count: { $sum: 1 } } }
      ]),
      Subject.aggregate([
        { $match: { department: { $in: deptIds }, isActive: true } },
        { $group: { _id: '$department', count: { $sum: 1 } } }
      ])
    ]);

    const stuMap = new Map(studentCounts.map((c) => [String(c._id), c.count]));
    const subMap = new Map(subjectCounts.map((c) => [String(c._id), c.count]));

    res.json(
      departments.map((d) => ({
        ...d.toObject(),
        studentCount: stuMap.get(String(d._id)) || 0,
        subjectCount: subMap.get(String(d._id)) || 0
      }))
    );
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

departmentsRouter.post('/', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, code, minAttendancePercentage } = req.body;
    if (!name || !code) {
      return res.status(400).json({ message: 'Department name and code are required' });
    }
    const cleanCode = String(code).trim().toUpperCase();
    const existing = await Department.findOne({ $or: [{ code: cleanCode }, { name: name.trim() }] });
    if (existing) {
      return res.status(400).json({ message: 'Department already exists' });
    }

    const dept = await Department.create({
      name: name.trim(),
      code: cleanCode,
      minAttendancePercentage: Number(minAttendancePercentage) || 75,
      headOfDepartment: req.user._id
    });

    res.status(201).json({ message: '✅ Department created', department: dept });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

departmentsRouter.patch('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid department ID' });
    }
    const allowed = {};
    if (req.body.name) allowed.name = String(req.body.name).trim();
    if (req.body.code) allowed.code = String(req.body.code).trim().toUpperCase();
    if (req.body.minAttendancePercentage !== undefined) {
      allowed.minAttendancePercentage = Math.min(100, Math.max(0, Number(req.body.minAttendancePercentage)));
    }
    const updated = await Department.findByIdAndUpdate(req.params.id, allowed, { returnDocument: 'after' });
    if (!updated) return res.status(404).json({ message: 'Department not found' });
    res.json({ message: '✅ Department updated', department: updated });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

departmentsRouter.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid department ID' });
    }
    const [hasStudents, hasSubjects] = await Promise.all([
      User.exists({ department: req.params.id, isActive: true }),
      Subject.exists({ department: req.params.id, isActive: true })
    ]);
    if (hasStudents || hasSubjects) {
      return res.status(400).json({
        message: 'Cannot delete a department that still has active students or subjects'
      });
    }
    const deleted = await Department.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Department not found' });
    res.json({ message: '✅ Department deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ════════════ ENROLLMENTS ════════════
enrollmentsRouter.get('/', protect, async (req, res) => {
  try {
    const query = { status: 'active' };
    if (req.user.role === 'student') {
      query.student = req.user._id;
    } else {
      if (req.query.subjectId && isValidObjectId(req.query.subjectId)) {
        query.subject = req.query.subjectId;
      }
      if (req.query.studentId && isValidObjectId(req.query.studentId)) {
        query.student = req.query.studentId;
      }
    }

    const list = await Enrollment.find(query)
      .populate('student', 'name rollNumber email semester isFaceRegistered')
      .populate('subject', 'name code semester minAttendancePercentage')
      .sort({ createdAt: -1 });

    res.json(list);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

enrollmentsRouter.post('/bulk', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const { subjectId, studentIds, academicYear = '2026-27', semester = 6 } = req.body;
    if (!subjectId || !isValidObjectId(subjectId) || !Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Valid subjectId and non-empty studentIds array required' });
    }

    const validIds = studentIds.filter(isValidObjectId);
    const students = await User.find({ _id: { $in: validIds }, role: 'student', isActive: true }).select('_id');

    let addedCount = 0;
    for (const s of students) {
      const resOp = await Enrollment.updateOne(
        { student: s._id, subject: subjectId, academicYear },
        {
          $setOnInsert: {
            student: s._id,
            subject: subjectId,
            academicYear,
            semester: Number(semester) || 6,
            status: 'active',
            enrolledAt: new Date()
          }
        },
        { upsert: true }
      );
      if (resOp.upsertedCount > 0) addedCount++;
    }

    await logAudit({
      actor: req.user._id,
      action: 'ENROLLMENT_UPDATED',
      targetCollection: 'enrollments',
      targetId: subjectId,
      metadata: { addedCount, totalRequested: students.length }
    });

    res.json({ message: `✅ Enrolled ${addedCount} new student(s)`, addedCount });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

enrollmentsRouter.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid enrollment ID' });
    }
    const removed = await Enrollment.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ message: 'Enrollment not found' });

    await logAudit({
      actor: req.user._id,
      action: 'ENROLLMENT_UPDATED',
      targetCollection: 'enrollments',
      targetId: removed._id,
      metadata: { removedStudent: removed.student, subject: removed.subject }
    });

    res.json({ message: '✅ Student unenrolled' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ════════════ CLASS SCHEDULES ════════════
schedulesRouter.get('/', protect, async (req, res) => {
  try {
    const query = { isActive: true };
    if (req.query.subjectId && isValidObjectId(req.query.subjectId)) {
      query.subject = req.query.subjectId;
    }
    if (req.query.dayOfWeek) {
      query.dayOfWeek = req.query.dayOfWeek;
    }

    // For students, show only schedules of their enrolled subjects
    if (req.user.role === 'student' && !query.subject) {
      const enrollments = await Enrollment.find({ student: req.user._id, status: 'active' }).select('subject');
      query.subject = { $in: enrollments.map((e) => e.subject) };
    }

    const schedules = await ClassSchedule.find(query)
      .populate({
        path: 'subject',
        select: 'name code semester teacher',
        populate: { path: 'teacher', select: 'name rollNumber' }
      })
      .sort({ dayOfWeek: 1, startTime: 1 });

    res.json(schedules);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

schedulesRouter.post('/', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const { subjectId, dayOfWeek, startTime, endTime, room, graceMinutes } = req.body;
    if (!subjectId || !isValidObjectId(subjectId) || !dayOfWeek || !startTime || !endTime) {
      return res.status(400).json({ message: 'subjectId, dayOfWeek, startTime and endTime are required' });
    }

    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    if (startMin === null || endMin === null || endMin <= startMin) {
      return res.status(400).json({ message: 'Use valid 24h HH:MM times with endTime after startTime' });
    }

    const schedule = await ClassSchedule.create({
      subject: subjectId,
      dayOfWeek,
      startTime: startTime.trim(),
      endTime: endTime.trim(),
      room: (room || '').trim(),
      graceMinutes: Number(graceMinutes) >= 0 ? Number(graceMinutes) : 10
    });

    res.status(201).json({ message: '✅ Schedule added', schedule });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

schedulesRouter.delete('/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid schedule ID' });
    }
    const deleted = await ClassSchedule.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Schedule not found' });
    res.json({ message: '✅ Schedule deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = {
  departmentsRouter,
  enrollmentsRouter,
  schedulesRouter
};
