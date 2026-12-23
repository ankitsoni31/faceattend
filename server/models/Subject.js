const mongoose = require('mongoose');

const subjectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null
    },
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    semester: {
      type: Number,
      default: 6,
      min: 1,
      max: 8
    },
    minAttendancePercentage: {
      type: Number,
      default: 75,
      min: 0,
      max: 100
    },
    // Optional display label (e.g. "10:00 AM") kept for convenience alongside ClassSchedule
    time: {
      type: String,
      default: ''
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

subjectSchema.index({ department: 1, semester: 1, isActive: 1 });

module.exports = mongoose.model('Subject', subjectSchema);
