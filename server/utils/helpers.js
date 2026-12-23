const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Return current date, formatted 12h time, day of week, and minutes from midnight in IST (UTC+5:30).
 */
const getISTDateTime = (baseDate = new Date()) => {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(baseDate.getTime() + istOffsetMs);

  const date = ist.toISOString().split('T')[0];
  const hours = ist.getUTCHours();
  const minutes = ist.getUTCMinutes();
  const ampm = hours >= 12 ? 'pm' : 'am';
  const hrs12 = hours % 12 || 12;
  const time = `${hrs12}:${String(minutes).padStart(2, '0')} ${ampm}`;
  const dayOfWeek = DAYS_SHORT[ist.getUTCDay()];
  const minutesFromMidnight = hours * 60 + minutes;

  return { date, time, dayOfWeek, minutesFromMidnight };
};

/**
 * Parse "HH:MM" (24h) into minutes from midnight, returning null if invalid.
 */
const parseTimeToMinutes = (hhmm) => {
  if (typeof hhmm !== 'string' || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) return null;
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
};

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const isValidEmail = (email) =>
  typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/**
 * Record an audit log entry without blocking primary request flow on failure.
 */
const logAudit = async ({ actor, action, targetCollection, targetId = null, metadata = {} }) => {
  try {
    if (!actor) return;
    await AuditLog.create({
      actor,
      action,
      targetCollection,
      targetId,
      metadata
    });
  } catch (err) {
    console.error('AuditLog write warning:', err.message);
  }
};

/**
 * Create a low-attendance notification if a student falls below threshold and has no unread alert for that subject today.
 */
const notifyLowAttendanceIfNeeded = async ({ studentId, subjectId, subjectName, percentage, threshold = 75 }) => {
  try {
    if (percentage >= threshold) return;

    const { date } = getISTDateTime();
    const startOfDay = new Date(`${date}T00:00:00.000+05:30`);

    const existing = await Notification.findOne({
      recipient: studentId,
      type: 'low_attendance',
      relatedSubject: subjectId,
      createdAt: { $gte: startOfDay }
    });

    if (existing) return;

    await Notification.create({
      recipient: studentId,
      type: 'low_attendance',
      title: `Low Attendance Alert: ${subjectName}`,
      message: `Your attendance in ${subjectName} is ${percentage}%, which is below the required ${threshold}%. Please attend upcoming lectures.`,
      relatedSubject: subjectId
    });
  } catch (err) {
    console.error('Notification write warning:', err.message);
  }
};

module.exports = {
  getISTDateTime,
  parseTimeToMinutes,
  isValidObjectId,
  isValidEmail,
  logAudit,
  notifyLowAttendanceIfNeeded
};
