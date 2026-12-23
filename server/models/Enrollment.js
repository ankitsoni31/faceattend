const mongoose = require('mongoose');

const enrollmentSchema = new mongoose.Schema(
  {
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
    academicYear: {
      type: String,
      default: '2026-27',
      trim: true
    },
    semester: {
      type: Number,
      default: 6,
      min: 1,
      max: 8
    },
    status: {
      type: String,
      enum: ['active', 'dropped', 'completed'],
      default: 'active'
    },
    enrolledAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

enrollmentSchema.index({ student: 1, subject: 1, academicYear: 1 }, { unique: true });
enrollmentSchema.index({ subject: 1, status: 1 });

module.exports = mongoose.model('Enrollment', enrollmentSchema);
