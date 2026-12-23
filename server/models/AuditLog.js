const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    action: {
      type: String,
      enum: [
        'ADMIN_REGISTERED',
        'STAFF_CREATED',
        'STUDENT_DELETED',
        'FACE_REGISTERED',
        'FACE_RESET',
        'SUBJECT_CREATED',
        'SUBJECT_UPDATED',
        'SUBJECT_DELETED',
        'SESSION_OPENED',
        'SESSION_CLOSED',
        'ATTENDANCE_OVERRIDDEN',
        'ENROLLMENT_UPDATED'
      ],
      required: true
    },
    targetCollection: {
      type: String,
      required: true
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }
);

auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
