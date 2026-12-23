const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const FaceProfile = require('../models/FaceProfile');
const Department = require('../models/Department');
const Subject = require('../models/Subject');
const Enrollment = require('../models/Enrollment');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const { protect, authorize, rateLimit } = require('../middleware/authMiddleware');
const { isValidObjectId, isValidEmail, logAudit } = require('../utils/helpers');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Too many authentication attempts. Please wait a few minutes.'
});

const sanitizeUser = (u) => ({
  id: u._id,
  _id: u._id,
  name: u.name,
  rollNumber: u.rollNumber,
  email: u.email,
  role: u.role,
  department: u.department,
  semester: u.semester,
  isFaceRegistered: Boolean(u.isFaceRegistered),
  isActive: u.isActive !== false,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt
});

// ── STUDENT REGISTER (role strictly forced to 'student')
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { name, rollNumber, email, password, departmentId, semester } = req.body;

    if (!name || !rollNumber || !email || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const cleanRoll = String(rollNumber).trim().toUpperCase();
    const cleanEmail = String(email).trim().toLowerCase();

    const existing = await User.findOne({
      $or: [{ email: cleanEmail }, { rollNumber: cleanRoll }]
    });
    if (existing) {
      return res.status(400).json({ message: 'User with this email or roll number already exists' });
    }

    let deptDoc = null;
    if (departmentId && isValidObjectId(departmentId)) {
      deptDoc = await Department.findById(departmentId);
    }
    if (!deptDoc) {
      deptDoc = await Department.findOne({ isActive: true }).sort({ createdAt: 1 });
    }

    const semNumber = Number(semester) >= 1 && Number(semester) <= 8 ? Number(semester) : 6;
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: String(name).trim(),
      rollNumber: cleanRoll,
      email: cleanEmail,
      password: hashedPassword,
      role: 'student',
      department: deptDoc ? deptDoc._id : null,
      semester: semNumber
    });

    // Auto-enroll in active subjects of matching department/semester
    if (deptDoc) {
      const matchingSubjects = await Subject.find({
        department: deptDoc._id,
        semester: semNumber,
        isActive: true
      });
      if (matchingSubjects.length > 0) {
        await Enrollment.insertMany(
          matchingSubjects.map((s) => ({
            student: user._id,
            subject: s._id,
            academicYear: '2026-27',
            semester: semNumber,
            status: 'active'
          })),
          { ordered: false }
        ).catch(() => {});
      }
    }

    res.status(201).json({ message: '✅ Registered successfully' });
  } catch (err) {
    console.error('REGISTER ERROR:', err);
    res.status(500).json({ message: 'Registration failed. Please try again.' });
  }
});

// ── ADMIN / TEACHER REGISTER (protected by ADMIN_SECRET)
router.post('/register-admin', authLimiter, async (req, res) => {
  try {
    const { name, rollNumber, email, password, secretCode, role, departmentId } = req.body;

    if (!secretCode || secretCode !== process.env.ADMIN_SECRET) {
      return res.status(403).json({ message: '❌ Invalid secret code' });
    }
    if (!name || !rollNumber || !email || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const cleanRoll = String(rollNumber).trim().toUpperCase();
    const cleanEmail = String(email).trim().toLowerCase();

    const existing = await User.findOne({
      $or: [{ email: cleanEmail }, { rollNumber: cleanRoll }]
    });
    if (existing) {
      return res.status(400).json({ message: 'User already exists' });
    }

    let deptDoc = null;
    if (departmentId && isValidObjectId(departmentId)) {
      deptDoc = await Department.findById(departmentId);
    }
    if (!deptDoc) {
      deptDoc = await Department.findOne({ isActive: true }).sort({ createdAt: 1 });
    }

    const staffRole = role === 'teacher' ? 'teacher' : 'admin';
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: String(name).trim(),
      rollNumber: cleanRoll,
      email: cleanEmail,
      password: hashedPassword,
      role: staffRole,
      department: deptDoc ? deptDoc._id : null
    });

    await logAudit({
      actor: user._id,
      action: 'ADMIN_REGISTERED',
      targetCollection: 'users',
      targetId: user._id,
      metadata: { role: staffRole, rollNumber: cleanRoll }
    });

    res.status(201).json({ message: `✅ ${staffRole === 'teacher' ? 'Teacher' : 'Admin'} registered successfully` });
  } catch (err) {
    console.error('ADMIN REGISTER ERROR:', err);
    res.status(500).json({ message: '❌ Server error' });
  }
});

// ── LOGIN (rollNumber OR email)
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { rollNumber, password } = req.body;
    if (!rollNumber || !password) {
      return res.status(400).json({ message: 'ID/Email and password are required' });
    }

    const raw = String(rollNumber).trim();
    const user = await User.findOne({
      $or: [{ rollNumber: raw.toUpperCase() }, { email: raw.toLowerCase() }]
    })
      .select('+password')
      .populate('department', 'name code minAttendancePercentage');

    if (!user) {
      return res.status(400).json({ message: 'User not found' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: 'Account is deactivated. Contact admin.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Wrong password' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('LOGIN ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

// ── CURRENT USER PROFILE
router.get('/me', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate('department', 'name code minAttendancePercentage');
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── CHANGE PASSWORD
router.put('/change-password', protect, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'Provide current password and new password (min 6 chars)' });
    }

    const user = await User.findById(req.user._id).select('+password');
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    res.json({ message: '✅ Password updated successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET USERS (Admin/Teacher only — no password hashes, includes face status)
router.get('/users', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const roleFilter = req.query.role && req.query.role !== 'all' ? { role: req.query.role } : { role: 'student' };
    const users = await User.find({ ...roleFilter, isActive: true })
      .populate('department', 'name code')
      .sort({ createdAt: -1 });

    const userIds = users.map((u) => u._id);
    const profiles = await FaceProfile.find({ user: { $in: userIds } }).select(
      'user status captureCount qualityScore registeredAt lastMatchedAt'
    );
    const profileMap = new Map(profiles.map((p) => [String(p.user), p]));

    const result = users.map((u) => {
      const fp = profileMap.get(String(u._id));
      return {
        ...sanitizeUser(u),
        faceProfile: fp
          ? {
              status: fp.status,
              captureCount: fp.captureCount,
              qualityScore: fp.qualityScore,
              registeredAt: fp.registeredAt,
              lastMatchedAt: fp.lastMatchedAt
            }
          : null
      };
    });

    res.json(result);
  } catch (err) {
    console.error('GET USERS ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

// ── CREATE TEACHER / ADMIN ACCOUNT (Admin only)
router.post('/create-staff', protect, authorize('admin'), async (req, res) => {
  try {
    const { name, rollNumber, email, password, role, departmentId } = req.body;
    if (!name || !rollNumber || !email || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!['teacher', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Role must be teacher or admin' });
    }
    if (!isValidEmail(email) || String(password).length < 6) {
      return res.status(400).json({ message: 'Valid email and min 6-char password required' });
    }

    const cleanRoll = String(rollNumber).trim().toUpperCase();
    const cleanEmail = String(email).trim().toLowerCase();

    const existing = await User.findOne({ $or: [{ email: cleanEmail }, { rollNumber: cleanRoll }] });
    if (existing) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const staff = await User.create({
      name: String(name).trim(),
      rollNumber: cleanRoll,
      email: cleanEmail,
      password: hashedPassword,
      role,
      department: departmentId && isValidObjectId(departmentId) ? departmentId : null
    });

    await logAudit({
      actor: req.user._id,
      action: 'STAFF_CREATED',
      targetCollection: 'users',
      targetId: staff._id,
      metadata: { role, rollNumber: cleanRoll, name: staff.name }
    });

    res.status(201).json({ message: `✅ ${role} created`, user: sanitizeUser(staff) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── UPDATE STUDENT DEPARTMENT / SEMESTER (Admin only)
router.patch('/users/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const updates = {};
    if (req.body.departmentId && isValidObjectId(req.body.departmentId)) {
      updates.department = req.body.departmentId;
    }
    if (req.body.semester !== undefined) {
      const sem = Number(req.body.semester);
      if (sem >= 1 && sem <= 8) updates.semester = sem;
    }
    if (req.body.name) {
      updates.name = String(req.body.name).trim();
    }

    const updated = await User.findByIdAndUpdate(id, updates, { returnDocument: 'after' }).populate(
      'department',
      'name code minAttendancePercentage'
    );
    if (!updated) return res.status(404).json({ message: 'User not found' });

    await logAudit({
      actor: req.user._id,
      action: 'ENROLLMENT_UPDATED',
      targetCollection: 'users',
      targetId: updated._id,
      metadata: {
        rollNumber: updated.rollNumber,
        department: updated.department?.code || null,
        semester: updated.semester
      }
    });

    res.json({ message: '✅ Student academic details updated', user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE STUDENT (Admin only — cascades FaceProfile, Enrollment, Attendance, Notification + logs Audit)
router.delete('/delete-student/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const studentId = req.params.id;
    if (!isValidObjectId(studentId)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    if (String(req.user._id) === String(studentId)) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }

    const student = await User.findById(studentId);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }

    const attResult = await Attendance.deleteMany({ student: studentId });
    await Promise.all([
      FaceProfile.deleteMany({ user: studentId }),
      Enrollment.deleteMany({ student: studentId }),
      Notification.deleteMany({ recipient: studentId }),
      User.findByIdAndDelete(studentId)
    ]);

    await logAudit({
      actor: req.user._id,
      action: 'STUDENT_DELETED',
      targetCollection: 'users',
      targetId: student._id,
      metadata: {
        name: student.name,
        rollNumber: student.rollNumber,
        deletedAttendanceCount: attResult.deletedCount
      }
    });

    res.json({ message: `✅ ${student.name} deleted successfully` });
  } catch (err) {
    console.error('DELETE STUDENT ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
