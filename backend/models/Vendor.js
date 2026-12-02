const mongoose = require('mongoose');

const documentSubSchema = new mongoose.Schema({
  filename: { type: String },
  originalName: { type: String },
  path: { type: String },
  mimeType: { type: String },
  fileSize: { type: Number },
  sha256: { type: String },
  extractedText: { type: String },
  extractedFields: { type: mongoose.Schema.Types.Mixed, default: {} },
  authenticity: { type: mongoose.Schema.Types.Mixed, default: {} },
  extractionSuccess: { type: Boolean },
  extractionError: { type: String }
}, { _id: false });

const aiVerificationResultSchema = new mongoose.Schema({
  verificationStatus: {
    type: String,
    enum: ['MATCHED', 'MISMATCHED', 'UNCERTAIN', 'UNAVAILABLE', 'SKIPPED'],
    default: 'SKIPPED'
  },
  confidence: { type: Number, default: 0 },
  matchedFields: [{ type: String }],
  mismatchedFields: [{ type: String }],
  issues: [{ type: String }],
  explanation: { type: String }
}, { _id: false });

const verificationCheckSchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ['VERIFIED', 'FAILED', 'MANUAL_REVIEW', 'PENDING', 'NOT_APPLICABLE'],
    default: 'PENDING'
  },
  provider: { type: String, default: 'unconfigured' },
  providerConfigured: { type: Boolean, default: false },
  referenceId: { type: String, default: null },
  verifiedAt: { type: Date, default: null },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  discrepancies: [{ type: String }],
  error: { type: String, default: null },
  explanation: { type: String, default: '' },
  fourLayerDistinction: {
    extractedFromDocument: { type: Boolean, default: false },
    matchedForm: { type: Boolean, default: null },
    verifiedAgainstExternalSource: { type: Boolean, default: false },
    documentAuthenticityVerified: { type: Boolean, default: false }
  }
}, { _id: false });

const auditTrailEntrySchema = new mongoose.Schema({
  action: { type: String, required: true },
  actor: { type: String, default: 'SYSTEM' },
  previousStatus: { type: String },
  newStatus: { type: String },
  notes: { type: String },
  timestamp: { type: Date, default: Date.now },
  metadata: { type: mongoose.Schema.Types.Mixed }
}, { _id: false });

const sentMessageSchema = new mongoose.Schema({
  subject: { type: String, required: true },
  body: { type: String, required: true },
  sentBy: { type: String, default: 'Admin' },
  sentAt: { type: Date, default: Date.now },
  channel: { type: String, default: 'PORTAL_EMAIL_LOG' },
  deliveryStatus: { type: String, default: 'SENT' }
}, { _id: false });

const vendorSchema = new mongoose.Schema({
  applicationId: {
    type: String,
    trim: true,
    index: true,
    default: () => `VF-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
  },

  // Company Info
  companyName: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true },
  companyEmail: { type: String, required: true, trim: true, lowercase: true },
  contactPerson: { type: String, required: true, trim: true },
  phoneNumber: { type: String, required: true, trim: true },
  companyRegistrationNumber: { type: String, trim: true, uppercase: true, default: '' },

  // Tax Info
  taxRegistrationNumber: { type: String, required: true, trim: true, uppercase: true },
  taxRegistrationType: { type: String, required: true, trim: true },

  // Bank Info (store masked display alongside raw/hashed for secure handling)
  bankAccountHolderName: { type: String, required: true, trim: true },
  bankName: { type: String, required: true, trim: true },
  accountNumber: { type: String, required: true, trim: true },
  maskedAccountNumber: { type: String, trim: true },
  accountNumberHash: { type: String, index: true },
  ifscCode: { type: String, trim: true, uppercase: true },

  // Documents
  documents: {
    companyRegistrationCert: { type: documentSubSchema, default: null },
    taxRegistrationCert: { type: documentSubSchema, default: null },
    bankProof: { type: documentSubSchema, default: null }
  },

  // Granular External & Cross-Document Verification
  verificationChecks: {
    gst: { type: verificationCheckSchema, default: () => ({}) },
    companyRegistration: { type: verificationCheckSchema, default: () => ({}) },
    bankAccount: { type: verificationCheckSchema, default: () => ({}) }
  },

  crossDocumentAnalysis: {
    status: {
      type: String,
      enum: ['VERIFIED', 'FAILED', 'MANUAL_REVIEW', 'PENDING', 'NOT_APPLICABLE'],
      default: 'PENDING'
    },
    normalizedCompanyName: { type: String, default: '' },
    checks: [{ type: mongoose.Schema.Types.Mixed }],
    summary: { type: String, default: '' }
  },

  fraudAnalysis: {
    riskLevel: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'LOW' },
    flags: [{ type: mongoose.Schema.Types.Mixed }],
    duplicateDocumentHashes: [{ type: String }],
    reusedIdentifiers: [{ type: String }]
  },

  // AI Verification & Explanation
  aiVerificationResult: { type: aiVerificationResultSchema, default: () => ({}) },

  // Status
  status: {
    type: String,
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
    default: 'PENDING'
  },
  manualReviewRequired: { type: Boolean, default: false },
  verificationMode: {
    type: String,
    enum: ['LIVE', 'PARTIAL_LIVE', 'UNCONFIGURED_PROVIDERS', 'SYNTHETIC_DEMO'],
    default: 'LIVE'
  },

  // Decision
  decisionReasons: [{ type: String }],
  decisionExplanation: { type: String },

  // Vendor Communication
  communication: {
    draftSubject: { type: String, default: '' },
    draftMessage: { type: String, default: '' },
    missingOrActionItems: [{ type: String }],
    generatedBy: { type: String, default: 'deterministic-template' },
    additionalInfoRequested: { type: Boolean, default: false },
    additionalInfoSubmittedAt: { type: Date, default: null },
    sentMessages: [sentMessageSchema]
  },

  // Audit Trail
  auditTrail: [auditTrailEntrySchema],

  // Duplicate detection
  isDuplicate: { type: Boolean, default: false },
  duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },

  // Timestamps
  submittedAt: { type: Date, default: Date.now },
  processedAt: { type: Date },

  // Demo flag
  isSyntheticDemo: { type: Boolean, default: false }
});

module.exports = mongoose.model('Vendor', vendorSchema);
