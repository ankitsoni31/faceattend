const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema(
  {
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AttendanceSession',
      required: true
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true
    },
    date: {
      type: String, // IST "YYYY-MM-DD"
      required: true
    },
    time: {
      type: String, // "10:30 am"
      required: true
    },
    markedAt: {
      type: Date,
      default: Date.now
    },
    status: {
      type: String,
      enum: ['present', 'late', 'absent', 'excused'],
      default: 'present'
    },
    confidence: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    livenessVerified: {
      type: Boolean,
      default: false
    },
    markedMethod: {
      type: String,
      enum: ['face_scan', 'manual_admin', 'auto_absent'],
      default: 'face_scan'
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    remarks: {
      type: String,
      default: '',
      trim: true
    }
  },
  { timestamps: true }
);

attendanceSchema.index({ session: 1, student: 1 }, { unique: true });
attendanceSchema.index({ student: 1, subject: 1, date: -1 });
attendanceSchema.index({ date: -1, status: 1 });

module.exports = mongoose.model('Attendance', attendanceSchema);
