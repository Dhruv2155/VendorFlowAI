const mongoose = require('mongoose');

const stepSchema = new mongoose.Schema({
  stepNumber: { type: Number, required: true },
  stepName: { type: String, required: true },
  status: {
    type: String,
    enum: ['PENDING', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED', 'WARNING', 'MANUAL_REVIEW'],
    default: 'PENDING'
  },
  startedAt: { type: Date },
  completedAt: { type: Date },
  explanation: { type: String, default: '' },
  warnings: [{ type: String }],
  output: { type: mongoose.Schema.Types.Mixed },
  error: { type: String }
}, { _id: false });

const workflowExecutionSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  runNumber: { type: Number, default: 1 },
  triggerType: {
    type: String,
    enum: ['INITIAL_SUBMISSION', 'RESUBMISSION', 'ADMIN_RERUN'],
    default: 'INITIAL_SUBMISSION'
  },
  steps: [stepSchema],
  overallStatus: {
    type: String,
    enum: ['RUNNING', 'COMPLETED', 'FAILED'],
    default: 'RUNNING'
  },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date }
});

module.exports = mongoose.model('WorkflowExecution', workflowExecutionSchema);
