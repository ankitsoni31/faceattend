const mongoose = require('mongoose');

const classScheduleSchema = new mongoose.Schema(
  {
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true
    },
    dayOfWeek: {
      type: String,
      enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      required: true
    },
    startTime: {
      type: String,
      required: true,
      trim: true // "10:00"
    },
    endTime: {
      type: String,
      required: true,
      trim: true // "11:00"
    },
    room: {
      type: String,
      default: '',
      trim: true
    },
    graceMinutes: {
      type: Number,
      default: 10,
      min: 0,
      max: 60
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true, collection: 'class_schedules' }
);

classScheduleSchema.index({ subject: 1, dayOfWeek: 1, startTime: 1 });

module.exports = mongoose.model('ClassSchedule', classScheduleSchema);
