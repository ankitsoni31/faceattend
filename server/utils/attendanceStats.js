const Enrollment = require('../models/Enrollment');
const Attendance = require('../models/Attendance');
const Subject = require('../models/Subject');

/**
 * Compute accurate per-subject attendance statistics for a student across
 * all active enrolled subjects and any historical subjects with attendance records.
 */
const computeStudentSubjectStats = async (studentId) => {
  const [enrollments, records] = await Promise.all([
    Enrollment.find({ student: studentId, status: 'active' }).populate('subject', 'name code semester minAttendancePercentage isActive'),
    Attendance.find({ student: studentId }).populate('subject', 'name code semester minAttendancePercentage isActive')
  ]);

  const subjectMap = new Map();

  for (const enr of enrollments) {
    if (!enr.subject) continue;
    const key = String(enr.subject._id);
    subjectMap.set(key, {
      subjectId: enr.subject._id,
      subject: enr.subject.name,
      code: enr.subject.code,
      isActive: enr.subject.isActive !== false,
      threshold: enr.subject.minAttendancePercentage || 75,
      present: 0,
      late: 0,
      absent: 0,
      excused: 0
    });
  }

  for (const rec of records) {
    if (!rec.subject) continue;
    const key = String(rec.subject._id || rec.subject);
    if (!subjectMap.has(key)) {
      const subObj = typeof rec.subject === 'object' && rec.subject.name
        ? rec.subject
        : await Subject.findById(key).select('name code minAttendancePercentage isActive');
      if (!subObj) continue;
      subjectMap.set(key, {
        subjectId: subObj._id,
        subject: subObj.name,
        code: subObj.code,
        isActive: subObj.isActive !== false,
        threshold: subObj.minAttendancePercentage || 75,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0
      });
    }

    const bucket = subjectMap.get(key);
    if (rec.status === 'present') bucket.present++;
    else if (rec.status === 'late') bucket.late++;
    else if (rec.status === 'excused') bucket.excused++;
    else bucket.absent++;
  }

  const results = [];
  for (const item of subjectMap.values()) {
    const attended = item.present + item.late + item.excused;
    const total = attended + item.absent;
    const percentage = total > 0 ? Math.round((attended / total) * 100) : 0;

    let neededForThreshold = 0;
    let safeToMiss = 0;
    const ratio = item.threshold / 100;

    if (total > 0) {
      if (percentage < item.threshold && ratio < 1) {
        neededForThreshold = Math.max(0, Math.ceil((ratio * total - attended) / (1 - ratio)));
      } else if (percentage >= item.threshold && ratio > 0) {
        safeToMiss = Math.max(0, Math.floor((attended - ratio * total) / ratio));
      }
    }

    results.push({
      ...item,
      attended,
      total,
      percentage,
      isBelowThreshold: total > 0 && percentage < item.threshold,
      neededForThreshold,
      safeToMiss
    });
  }

  return results;
};

module.exports = { computeStudentSubjectStats };
