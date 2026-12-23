const mongoose = require('mongoose');

const attendanceSessionSchema = new mongoose.Schema(
  {
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true
    },
    schedule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassSchedule',
      default: null
    },
    conductedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    sessionDate: {
      type: String,
      required: true // IST "YYYY-MM-DD"
    },
    startedAt: {
      type: Date,
      default: Date.now
    },
    closedAt: {
      type: Date,
      default: null
    },
    status: {
      type: String,
      enum: ['open', 'closed', 'cancelled'],
      default: 'open'
    },
    totalPresent: {
      type: Number,
      default: 0
    },
    totalAbsent: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true, collection: 'attendance_sessions' }
);

attendanceSessionSchema.index({ subject: 1, sessionDate: -1 });
attendanceSessionSchema.index({ status: 1, sessionDate: -1 });

module.exports = mongoose.model('AttendanceSession', attendanceSessionSchema);
