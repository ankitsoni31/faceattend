const mongoose = require('mongoose');

const faceProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    descriptors: {
      type: [[Number]],
      required: true,
      validate: {
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.length >= 1 &&
          arr.length <= 5 &&
          arr.every((d) => Array.isArray(d) && d.length === 128 && d.every((n) => typeof n === 'number' && Number.isFinite(n))),
        message: 'Each face descriptor must be a valid 128-element number array (1 to 5 poses)'
      }
    },
    captureCount: {
      type: Number,
      default: 1,
      min: 1,
      max: 5
    },
    qualityScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    modelVersion: {
      type: String,
      default: 'face-api-tiny-v1'
    },
    status: {
      type: String,
      enum: ['active', 'pending_reverify', 'revoked'],
      default: 'active'
    },
    registeredAt: {
      type: Date,
      default: Date.now
    },
    lastMatchedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true, collection: 'face_profiles' }
);

faceProfileSchema.index({ status: 1 });

module.exports = mongoose.model('FaceProfile', faceProfileSchema);
