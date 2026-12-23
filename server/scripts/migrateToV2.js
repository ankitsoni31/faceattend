require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const FaceProfile = require('../models/FaceProfile');
const Department = require('../models/Department');
const Subject = require('../models/Subject');
const Enrollment = require('../models/Enrollment');
const ClassSchedule = require('../models/ClassSchedule');
const AttendanceSession = require('../models/AttendanceSession');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');

/**
 * Parse simple time strings like "10:00AM" or "10:00 AM" into 24-hour "HH:MM".
 */
const to24Hour = (raw) => {
  if (!raw || typeof raw !== 'string') return '09:00';
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!match) return '09:00';
  let h = Number(match[1]);
  const m = Number(match[2]);
  const mer = (match[3] || '').toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const addOneHour = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

async function migrate() {
  await connectDB();
  const db = mongoose.connection.db;

  // 1. Ensure default Department
  let defaultDept = await Department.findOne({ code: 'BSCS' });
  if (!defaultDept) {
    defaultDept = await Department.create({
      name: 'B.Sc. Computer Science',
      code: 'BSCS',
      minAttendancePercentage: 75
    });
    console.log('Created default department:', defaultDept.name);
  }

  // 2. Migrate Users & extract legacy faceDescriptor into FaceProfile
  const rawUsers = await db.collection('users').find({}).toArray();
  const usedRolls = new Set();
  let primaryAdminId = null;

  for (const u of rawUsers) {
    let normalizedRoll = String(u.rollNumber || '').trim().toUpperCase();
    if (!normalizedRoll) normalizedRoll = `USER-${String(u._id).slice(-6).toUpperCase()}`;

    if (usedRolls.has(normalizedRoll)) {
      let suffix = 2;
      while (usedRolls.has(`${normalizedRoll}-${suffix}`)) suffix++;
      const oldRoll = u.rollNumber;
      normalizedRoll = `${normalizedRoll}-${suffix}`;
      console.log(`Normalized duplicate rollNumber "${oldRoll}" -> "${normalizedRoll}" for user ${u.name}`);
    }
    usedRolls.add(normalizedRoll);

    const hasLegacyFace = Array.isArray(u.faceDescriptor) && u.faceDescriptor.length === 128;
    const existingFace = await FaceProfile.findOne({ user: u._id });

    if (hasLegacyFace && !existingFace) {
      await FaceProfile.create({
        user: u._id,
        descriptors: [u.faceDescriptor],
        captureCount: 1,
        qualityScore: 80,
        status: 'active',
        registeredAt: u.createdAt || new Date()
      });
    }

    const isFaceRegistered = Boolean(hasLegacyFace || existingFace);
    if (u.role === 'admin' && !primaryAdminId) {
      primaryAdminId = u._id;
    }

    await db.collection('users').updateOne(
      { _id: u._id },
      {
        $set: {
          rollNumber: normalizedRoll,
          email: String(u.email || '').trim().toLowerCase(),
          department: u.department || defaultDept._id,
          semester: u.role === 'student' ? (u.semester || 6) : null,
          isFaceRegistered,
          isActive: u.isActive !== false
        }
      }
    );
  }

  if (primaryAdminId && !defaultDept.headOfDepartment) {
    defaultDept.headOfDepartment = primaryAdminId;
    await defaultDept.save();
  }

  // 3. Upgrade existing Subjects & create default ClassSchedules
  const rawSubjects = await db.collection('subjects').find({}).toArray();
  for (const s of rawSubjects) {
    await db.collection('subjects').updateOne(
      { _id: s._id },
      {
        $set: {
          code: String(s.code || '').trim().toUpperCase(),
          department: s.department || defaultDept._id,
          teacher: s.teacher || primaryAdminId || null,
          semester: s.semester || 6,
          minAttendancePercentage: s.minAttendancePercentage || 75,
          isActive: s.isActive !== false
        }
      }
    );

    const existingSchedule = await ClassSchedule.findOne({ subject: s._id });
    if (!existingSchedule) {
      const startTime = to24Hour(s.time);
      await ClassSchedule.create({
        subject: s._id,
        dayOfWeek: s.code === 'CS301' ? 'Tue' : 'Mon',
        startTime,
        endTime: addOneHour(startTime),
        room: s.code === 'CS301' ? 'Lab 1' : 'Room 101',
        graceMinutes: 10
      });
    }
  }

  // 4. Backfill AttendanceSessions and convert legacy string Attendance.subject to ObjectId refs
  const rawAttendances = await db.collection('attendances').find({}).toArray();
  const sessionMap = new Map();

  for (const a of rawAttendances) {
    let subjectDoc = null;
    if (typeof a.subject === 'string') {
      subjectDoc = await Subject.findOne({ name: new RegExp(`^${a.subject.trim()}$`, 'i') });
      if (!subjectDoc) {
        const cleanCode = `ARCH-${a.subject.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'SUBJ'}`;
        subjectDoc = await Subject.findOne({ code: cleanCode });
        if (!subjectDoc) {
          subjectDoc = await Subject.create({
            name: a.subject.trim(),
            code: cleanCode,
            department: defaultDept._id,
            teacher: primaryAdminId || null,
            semester: 6,
            isActive: false
          });
          console.log(`Archived legacy subject created: ${subjectDoc.name} (${subjectDoc.code})`);
        }
      }
    } else if (a.subject) {
      subjectDoc = await Subject.findById(a.subject);
    }

    if (!subjectDoc) continue;

    const sessionKey = `${subjectDoc._id}:${a.date}`;
    let sessionDoc = sessionMap.get(sessionKey);
    if (!sessionDoc) {
      sessionDoc = await AttendanceSession.findOne({
        subject: subjectDoc._id,
        sessionDate: a.date
      });
      if (!sessionDoc) {
        sessionDoc = await AttendanceSession.create({
          subject: subjectDoc._id,
          conductedBy: primaryAdminId || a.student,
          sessionDate: a.date,
          startedAt: a.createdAt || new Date(),
          closedAt: a.createdAt || new Date(),
          status: 'closed'
        });
      }
      sessionMap.set(sessionKey, sessionDoc);
    }

    await db.collection('attendances').updateOne(
      { _id: a._id },
      {
        $set: {
          subject: subjectDoc._id,
          session: sessionDoc._id,
          markedMethod: a.markedMethod || 'face_scan',
          markedAt: a.markedAt || a.createdAt || new Date()
        }
      }
    );
  }

  // Recompute session counts
  for (const sessionDoc of sessionMap.values()) {
    const presentCount = await Attendance.countDocuments({
      session: sessionDoc._id,
      status: { $in: ['present', 'late'] }
    });
    const absentCount = await Attendance.countDocuments({
      session: sessionDoc._id,
      status: 'absent'
    });
    sessionDoc.totalPresent = presentCount;
    sessionDoc.totalAbsent = absentCount;
    await sessionDoc.save();
  }

  // 5. Enroll all active students into all active subjects
  const activeStudents = await User.find({ role: 'student', isActive: true });
  const activeSubjects = await Subject.find({ isActive: true });

  for (const student of activeStudents) {
    for (const subject of activeSubjects) {
      await Enrollment.updateOne(
        { student: student._id, subject: subject._id, academicYear: '2026-27' },
        {
          $setOnInsert: {
            student: student._id,
            subject: subject._id,
            academicYear: '2026-27',
            semester: subject.semester || 6,
            status: 'active',
            enrolledAt: new Date()
          }
        },
        { upsert: true }
      );
    }
  }

  // 6. Initialize collections & sync indexes for all 10 models
  await Promise.all([
    User.syncIndexes(),
    FaceProfile.syncIndexes(),
    Department.syncIndexes(),
    Subject.syncIndexes(),
    Enrollment.syncIndexes(),
    ClassSchedule.syncIndexes(),
    AttendanceSession.syncIndexes(),
    Attendance.syncIndexes(),
    Notification.syncIndexes(),
    AuditLog.syncIndexes()
  ]);

  // Seed initial welcome notification & migration audit log if empty
  const auditCount = await AuditLog.countDocuments();
  if (auditCount === 0 && primaryAdminId) {
    await AuditLog.create({
      actor: primaryAdminId,
      action: 'SUBJECT_UPDATED',
      targetCollection: 'departments',
      targetId: defaultDept._id,
      metadata: { note: 'Initial 10-collection schema migration completed' }
    });
  }

  const finalCols = (await db.listCollections().toArray()).map((c) => c.name).sort();
  console.log('Migration complete! Active MongoDB collections:', finalCols.length, finalCols);
  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
