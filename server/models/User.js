const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    rollNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    password: {
      type: String,
      required: true,
      select: false
    },
    role: {
      type: String,
      enum: ['student', 'teacher', 'admin'],
      default: 'student'
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null
    },
    semester: {
      type: Number,
      min: 1,
      max: 8,
      default: null
    },
    isFaceRegistered: {
      type: Boolean,
      default: false
    },
    isActive: {
      type: Boolean,
      default: true
    },
    lastLoginAt: {
      type: Date,
      default: null
    },
    // Legacy field kept temporarily non-selected during migration from v1
    faceDescriptor: {
      type: [Number],
      select: false,
      default: undefined
    }
  },
  { timestamps: true }
);

userSchema.index({ role: 1, department: 1, isActive: 1 });

module.exports = mongoose.model('User', userSchema);
