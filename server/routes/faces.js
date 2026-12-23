const express = require('express');
const router = express.Router();
const FaceProfile = require('../models/FaceProfile');
const User = require('../models/User');
const Enrollment = require('../models/Enrollment');
const AttendanceSession = require('../models/AttendanceSession');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/authMiddleware');
const { isValidObjectId, logAudit } = require('../utils/helpers');

const isValidDescriptor = (d) =>
  Array.isArray(d) && d.length === 128 && d.every((n) => typeof n === 'number' && Number.isFinite(n));

// ── REGISTER OR UPDATE OWN FACE PROFILE (1 to 5 pose descriptors)
router.post('/register', protect, async (req, res) => {
  try {
    const { descriptors, faceDescriptor, qualityScore, modelVersion, userId } = req.body;

    // Students can only register their own face; admins can optionally register for a specific user
    const targetUserId =
      req.user.role === 'admin' && userId && isValidObjectId(userId) ? userId : req.user._id;

    const rawList = Array.isArray(descriptors)
      ? descriptors
      : isValidDescriptor(faceDescriptor)
      ? [faceDescriptor]
      : [];

    if (rawList.length === 0 || rawList.length > 5 || !rawList.every(isValidDescriptor)) {
      return res.status(400).json({
        message: 'Invalid face descriptor data. Expected 1 to 5 valid 128-point descriptors.'
      });
    }

    const profile = await FaceProfile.findOneAndUpdate(
      { user: targetUserId },
      {
        user: targetUserId,
        descriptors: rawList,
        captureCount: rawList.length,
        qualityScore: typeof qualityScore === 'number' ? Math.min(100, Math.max(0, Math.round(qualityScore))) : 85,
        modelVersion: modelVersion || 'face-api-tiny-v1',
        status: 'active',
        registeredAt: new Date()
      },
      { upsert: true, new: true, runValidators: true }
    );

    await User.findByIdAndUpdate(targetUserId, { isFaceRegistered: true });

    await Notification.create({
      recipient: targetUserId,
      type: 'face_registered',
      title: 'Face Profile Registered',
      message: `Your ${rawList.length}-pose AI face profile is active and ready for attendance scanning.`
    });

    await logAudit({
      actor: req.user._id,
      action: 'FACE_REGISTERED',
      targetCollection: 'face_profiles',
      targetId: profile._id,
      metadata: { targetUserId, captureCount: rawList.length }
    });

    res.json({
      message: '✅ Face profile saved successfully',
      profile: {
        captureCount: profile.captureCount,
        qualityScore: profile.qualityScore,
        status: profile.status,
        registeredAt: profile.registeredAt
      }
    });
  } catch (err) {
    console.error('FACE REGISTER ERROR:', err);
    res.status(500).json({ message: err.message });
  }
});

// ── GET OWN FACE PROFILE METADATA
router.get('/my-profile', protect, async (req, res) => {
  try {
    const profile = await FaceProfile.findOne({ user: req.user._id }).select(
      'captureCount qualityScore modelVersion status registeredAt lastMatchedAt'
    );
    res.json({
      isFaceRegistered: Boolean(profile && profile.status === 'active'),
      profile: profile || null
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET FACE DESCRIPTORS FOR SCANNING
// Students receive ONLY their own descriptor (prevents leaking classmates' biometrics).
// Teachers/Admins in Classroom Kiosk mode receive active enrolled students' descriptors.
router.get('/descriptors', protect, async (req, res) => {
  try {
    const { sessionId, subjectId } = req.query;

    if (req.user.role === 'student') {
      const own = await FaceProfile.findOne({
        user: req.user._id,
        status: 'active'
      }).populate('user', 'name rollNumber');

      if (!own || !own.user) return res.json([]);
      return res.json([
        {
          userId: own.user._id,
          name: own.user.name,
          rollNumber: own.user.rollNumber,
          descriptors: own.descriptors
        }
      ]);
    }

    // Teacher / Admin Kiosk mode: filter by session's subject or explicit subjectId if provided
    let resolvedSubjectId = subjectId && isValidObjectId(subjectId) ? subjectId : null;
    if (!resolvedSubjectId && sessionId && isValidObjectId(sessionId)) {
      const session = await AttendanceSession.findById(sessionId).select('subject');
      if (session) resolvedSubjectId = session.subject;
    }

    let userIdsFilter = null;
    if (resolvedSubjectId) {
      const enrollments = await Enrollment.find({
        subject: resolvedSubjectId,
        status: 'active'
      }).select('student');
      userIdsFilter = enrollments.map((e) => e.student);
    }

    const query = { status: 'active' };
    if (userIdsFilter) query.user = { $in: userIdsFilter };

    const profiles = await FaceProfile.find(query).populate('user', 'name rollNumber role isActive');

    const formatted = profiles
      .filter((p) => p.user && p.user.isActive !== false && p.user.role === 'student')
      .map((p) => ({
        userId: p.user._id,
        name: p.user.name,
        rollNumber: p.user.rollNumber,
        descriptors: p.descriptors
      }));

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── RESET A STUDENT'S FACE PROFILE (Admin only)
router.delete('/reset/:userId', protect, authorize('admin'), async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const deleted = await FaceProfile.findOneAndDelete({ user: userId });
    await User.findByIdAndUpdate(userId, { isFaceRegistered: false });

    await Notification.create({
      recipient: userId,
      type: 'system',
      title: 'Face Profile Reset',
      message: 'An administrator reset your face profile. Please re-register your face from the Dashboard.'
    });

    await logAudit({
      actor: req.user._id,
      action: 'FACE_RESET',
      targetCollection: 'face_profiles',
      targetId: deleted ? deleted._id : null,
      metadata: { targetUserId: userId }
    });

    res.json({ message: '✅ Face profile reset successfully' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
