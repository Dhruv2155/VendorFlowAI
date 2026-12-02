const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const mongoose = require('mongoose');
const Vendor = require('./models/Vendor');
const WorkflowExecution = require('./models/WorkflowExecution');
const { hashAccountNumber } = require('./services/identifierValidationService');

const now = new Date();
const ago = (mins) => new Date(now.getTime() - mins * 60 * 1000);

function makeTenSteps(overrides = []) {
  const defaults = [
    { stepNumber: 1, stepName: 'Vendor submission received', status: 'SUCCESS', explanation: 'Application intake recorded.', output: { intake: 'ok' } },
    { stepNumber: 2, stepName: 'Document upload validation', status: 'SUCCESS', explanation: 'All 3 PDF documents present.', output: { documentsPresent: 3 } },
    { stepNumber: 3, stepName: 'Document text extraction', status: 'SUCCESS', explanation: 'Text, identifiers, and SHA-256 hashes extracted.', output: { extracted: true } },
    { stepNumber: 4, stepName: 'GST verification', status: 'SUCCESS', explanation: 'GSTIN verified active (synthetic case-study scenario).', output: { verificationStatus: 'VERIFIED', provider: 'synthetic-demo' } },
    { stepNumber: 5, stepName: 'Company registration verification', status: 'SUCCESS', explanation: 'CIN verified active in synthetic case-study dataset.', output: { verificationStatus: 'VERIFIED', provider: 'synthetic-demo' } },
    { stepNumber: 6, stepName: 'Bank account verification', status: 'SUCCESS', explanation: 'IFSC & account holder verified (synthetic case-study scenario).', output: { verificationStatus: 'VERIFIED', provider: 'synthetic-demo' } },
    { stepNumber: 7, stepName: 'Cross-document consistency checks', status: 'SUCCESS', explanation: 'Normalized entity names and identifiers match across documents.', output: { status: 'VERIFIED' } },
    { stepNumber: 8, stepName: 'Fraud and anomaly checks', status: 'SUCCESS', explanation: 'No duplicate uploads, reused identifiers, or PDF anomalies.', output: { riskLevel: 'LOW', flagsCount: 0 } },
    { stepNumber: 9, stepName: 'Decision engine execution', status: 'SUCCESS', explanation: 'Deterministic decision rules executed.', output: { decision: 'APPROVED' } },
    { stepNumber: 10, stepName: 'Final onboarding decision', status: 'SUCCESS', explanation: 'Onboarding decision finalized and audit logged.', output: { finalDecision: 'APPROVED' } }
  ];

  return defaults.map((def) => {
    const ov = overrides.find((o) => o.stepNumber === def.stepNumber) || {};
    return {
      ...def,
      ...ov,
      startedAt: ago(20 - def.stepNumber),
      completedAt: ago(20 - def.stepNumber - 0.3)
    };
  });
}

async function seed() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vendorflow';
  console.log(`Connecting to MongoDB...`);
  await mongoose.connect(uri);
  console.log('✅ MongoDB connected');

  const existingDemoVendors = await Vendor.find({ isSyntheticDemo: true }).select('_id').lean();
  const existingDemoIds = existingDemoVendors.map((v) => v._id);

  if (existingDemoIds.length > 0) {
    await WorkflowExecution.deleteMany({ vendorId: { $in: existingDemoIds } });
    await Vendor.deleteMany({ _id: { $in: existingDemoIds } });
    console.log(`🗑️  Removed ${existingDemoIds.length} previous synthetic demo vendors and their workflows`);
  }

  // ── 1. Scenario 1: Successful Vendor Onboarding (APPROVED — Synthetic Demo) ──
  const v1 = await Vendor.create({
    applicationId: 'VF-2026-DEMO01',
    companyName: 'TechNova Solutions Pvt Ltd',
    country: 'India',
    companyEmail: 'finance@technovasolutions.com',
    contactPerson: 'Priya Sharma',
    phoneNumber: '+91-9876543210',
    companyRegistrationNumber: 'U72200MH2019PTC123456',
    taxRegistrationNumber: '27AABCT3518Q1ZW',
    taxRegistrationType: 'GST',
    bankAccountHolderName: 'TechNova Solutions Pvt Ltd',
    bankName: 'HDFC Bank',
    accountNumber: '**********7890',
    maskedAccountNumber: '**********7890',
    accountNumberHash: hashAccountNumber('50100234567890'),
    ifscCode: 'HDFC0001234',
    status: 'APPROVED',
    manualReviewRequired: false,
    verificationMode: 'SYNTHETIC_DEMO',
    isSyntheticDemo: true,
    decisionReasons: [
      'Form validation passed and all 3 documents extracted.',
      'GSTIN 27AABCT3518Q1ZW active under TechNova Solutions Private Limited (synthetic scenario).',
      'CIN U72200MH2019PTC123456 active in MCA synthetic scenario.',
      'Normalized company name match passed (Pvt Ltd vs Private Limited).',
      'Bank account **********7890 verified under TechNova Solutions Private Limited.'
    ],
    decisionExplanation: 'Synthetic Case Study Scenario 1: Approved after passing all statutory identifier checks, normalized cross-document verification, and bank ownership checks.',
    documents: {
      companyRegistrationCert: {
        filename: 'demo-company-cert.pdf',
        originalName: 'Company_Registration.pdf',
        path: 'uploads/demo-company-cert.pdf',
        extractedText: 'CERTIFICATE OF INCORPORATION\nCIN: U72200MH2019PTC123456\nCompany Name: TechNova Solutions Private Limited',
        extractedFields: { companyName: 'TechNova Solutions Private Limited', cin: 'U72200MH2019PTC123456' },
        authenticity: { validHeader: true, digitalSignatureStatus: 'NO_DIGITAL_SIGNATURE', anomalies: [], authenticityVerified: false },
        extractionSuccess: true
      },
      taxRegistrationCert: {
        filename: 'demo-tax-cert.pdf',
        originalName: 'GST_Certificate.pdf',
        path: 'uploads/demo-tax-cert.pdf',
        extractedText: 'GST REGISTRATION CERTIFICATE\nTax Registration Number: 27AABCT3518Q1ZW\nLegal Name: TechNova Solutions Private Limited',
        extractedFields: { companyName: 'TechNova Solutions Private Limited', gstin: '27AABCT3518Q1ZW' },
        authenticity: { validHeader: true, digitalSignatureStatus: 'NO_DIGITAL_SIGNATURE', anomalies: [], authenticityVerified: false },
        extractionSuccess: true
      },
      bankProof: {
        filename: 'demo-bank-proof.pdf',
        originalName: 'Bank_Statement.pdf',
        path: 'uploads/demo-bank-proof.pdf',
        extractedText: 'HDFC BANK\nBank Account Holder Name: TechNova Solutions Pvt Ltd\nAccount Number: 50100234567890\nIFSC Code: HDFC0001234',
        extractedFields: { bankHolder: 'TechNova Solutions Pvt Ltd', accountNumber: '**********7890', ifscCode: 'HDFC0001234' },
        authenticity: { validHeader: true, digitalSignatureStatus: 'NO_DIGITAL_SIGNATURE', anomalies: [], authenticityVerified: false },
        extractionSuccess: true
      }
    },
    verificationChecks: {
      gst: {
        status: 'VERIFIED',
        provider: 'synthetic-demo',
        providerConfigured: true,
        referenceId: 'DEMO-GST-001',
        verifiedAt: ago(58),
        details: { gstin: '27AABCT3518Q1ZW', legalName: 'TechNova Solutions Private Limited', status: 'Active' },
        discrepancies: [],
        explanation: 'Synthetic Demo: GSTIN verified Active under TechNova Solutions Private Limited.',
        fourLayerDistinction: { extractedFromDocument: true, matchedForm: true, verifiedAgainstExternalSource: true, documentAuthenticityVerified: false }
      },
      companyRegistration: {
        status: 'VERIFIED',
        provider: 'synthetic-demo',
        providerConfigured: true,
        referenceId: 'DEMO-MCA-001',
        verifiedAt: ago(58),
        details: { cin: 'U72200MH2019PTC123456', companyName: 'TechNova Solutions Private Limited', companyStatus: 'Active' },
        discrepancies: [],
        explanation: 'Synthetic Demo: CIN verified Active.',
        fourLayerDistinction: { extractedFromDocument: true, matchedForm: true, verifiedAgainstExternalSource: true, documentAuthenticityVerified: false }
      },
      bankAccount: {
        status: 'VERIFIED',
        provider: 'synthetic-demo',
        providerConfigured: true,
        referenceId: 'DEMO-BNK-001',
        verifiedAt: ago(58),
        details: { maskedAccountNumber: '**********7890', ifsc: 'HDFC0001234', nameAtBank: 'TECHNOVA SOLUTIONS PRIVATE LIMITED', accountStatus: 'VALID' },
        discrepancies: [],
        explanation: 'Synthetic Demo: Bank account active and holder name matches registered entity.',
        fourLayerDistinction: { extractedFromDocument: true, matchedForm: true, verifiedAgainstExternalSource: true, documentAuthenticityVerified: false }
      }
    },
    crossDocumentAnalysis: {
      status: 'VERIFIED',
      normalizedCompanyName: 'technova solutions private limited',
      checks: [
        { checkName: 'Company Name: Form vs Registration Certificate', passed: true, status: 'VERIFIED', formValue: 'TechNova Solutions Pvt Ltd', docValue: 'TechNova Solutions Private Limited', explanation: 'Normalized Pvt Ltd / Private Limited match.' },
        { checkName: 'GSTIN Consistency', passed: true, status: 'VERIFIED', formValue: '27AABCT3518Q1ZW', docValue: '27AABCT3518Q1ZW', explanation: 'GSTIN matches across form, certificate, and official record.' }
      ],
      summary: 'All cross-document checks passed.'
    },
    fraudAnalysis: { riskLevel: 'LOW', flags: [], duplicateDocumentHashes: [], reusedIdentifiers: [] },
    aiVerificationResult: { verificationStatus: 'MATCHED', confidence: 94, matchedFields: ['companyName', 'taxRegistrationNumber', 'bankAccountHolderName'], mismatchedFields: [], issues: [], explanation: 'All submitted data aligns with extracted PDF records.' },
    communication: {
      draftSubject: 'VendorFlow AI: Application VF-2026-DEMO01 Approved',
      draftMessage: 'Dear Priya Sharma,\n\nYour application for TechNova Solutions Pvt Ltd has been verified and APPROVED.',
      missingOrActionItems: [],
      generatedBy: 'deterministic-template'
    },
    auditTrail: [
      { action: 'APPLICATION_SUBMITTED', actor: 'Priya Sharma', newStatus: 'PENDING', notes: 'Submitted 3 PDF documents.', timestamp: ago(60) },
      { action: 'AUTOMATED_ONBOARDING_COMPLETED', actor: 'SYSTEM', previousStatus: 'PENDING', newStatus: 'APPROVED', notes: 'All checks passed (Synthetic Demo).', timestamp: ago(58) }
    ],
    submittedAt: ago(60),
    processedAt: ago(58)
  });

  await WorkflowExecution.create({
    vendorId: v1._id,
    runNumber: 1,
    triggerType: 'INITIAL_SUBMISSION',
    steps: makeTenSteps(),
    overallStatus: 'COMPLETED',
    startedAt: ago(60),
    completedAt: ago(58)
  });

  // ── 2. Scenario 2: Invalid GSTIN (REJECTED — Synthetic Demo) ───────────────
  const v2 = await Vendor.create({
    applicationId: 'VF-2026-DEMO02',
    companyName: 'Apex Fake Traders Pvt Ltd',
    country: 'India',
    companyEmail: 'compliance@apexfake.example',
    contactPerson: 'Suresh Nair',
    phoneNumber: '+91-9811122233',
    companyRegistrationNumber: 'U51909MH2022PTC999999',
    taxRegistrationNumber: '27AABCT3518Q1Z9',
    taxRegistrationType: 'GST',
    bankAccountHolderName: 'Apex Fake Traders Pvt Ltd',
    bankName: 'ICICI Bank',
    accountNumber: '********9012',
    maskedAccountNumber: '********9012',
    accountNumberHash: hashAccountNumber('987654329012'),
    ifscCode: 'ICIC0001234',
    status: 'REJECTED',
    manualReviewRequired: false,
    verificationMode: 'SYNTHETIC_DEMO',
    isSyntheticDemo: true,
    decisionReasons: [
      'GST Verification [FAILED]: GSTIN "27AABCT3518Q1Z9" failed Mod-36 checksum validation and does not exist in GSTN records.'
    ],
    decisionExplanation: 'Application automatically rejected: GSTIN "27AABCT3518Q1Z9" is invalid (checksum failure / non-existent registration).',
    documents: {
      companyRegistrationCert: {
        filename: 'demo-company-cert.pdf',
        originalName: 'Apex_Registration.pdf',
        path: 'uploads/demo-company-cert.pdf',
        extractedText: 'CERTIFICATE OF INCORPORATION\nCompany Name: Apex Fake Traders Pvt Ltd',
        extractionSuccess: true
      },
      taxRegistrationCert: {
        filename: 'demo-invalid-gstin-tax.pdf',
        originalName: 'Invalid_GSTIN_Tax_Certificate.pdf',
        path: 'uploads/demo-invalid-gstin-tax.pdf',
        extractedText: 'GST REGISTRATION\nTax Registration Number: 27AABCT3518Q1Z9\nLegal Name: Apex Fake Traders Pvt Ltd',
        extractedFields: { gstin: '27AABCT3518Q1Z9', companyName: 'Apex Fake Traders Pvt Ltd' },
        extractionSuccess: true
      },
      bankProof: {
        filename: 'demo-abc-bank.pdf',
        originalName: 'Bank_Proof.pdf',
        path: 'uploads/demo-abc-bank.pdf',
        extractedText: 'ICICI BANK\nAccount Holder: Apex Fake Traders Pvt Ltd',
        extractionSuccess: true
      }
    },
    verificationChecks: {
      gst: {
        status: 'FAILED',
        provider: 'local-gstin-checksum',
        providerConfigured: true,
        verifiedAt: ago(45),
        details: { gstin: '27AABCT3518Q1Z9', isValidFormat: true, isValidChecksum: false },
        discrepancies: ['GSTIN Mod-36 checksum mismatch (expected "W", got "9").'],
        error: 'Invalid GSTIN checksum / non-existent GSTIN',
        explanation: 'GSTIN failed official Mod-36 checksum verification and was confirmed invalid.',
        fourLayerDistinction: { extractedFromDocument: true, matchedForm: true, verifiedAgainstExternalSource: false, documentAuthenticityVerified: false }
      },
      companyRegistration: {
        status: 'PENDING',
        provider: 'unconfigured',
        providerConfigured: false,
        explanation: 'MCA credentials not configured.'
      },
      bankAccount: {
        status: 'PENDING',
        provider: 'unconfigured',
        providerConfigured: false,
        explanation: 'Bank penny-drop provider not configured.'
      }
    },
    fraudAnalysis: { riskLevel: 'HIGH', flags: [{ code: 'INVALID_OR_NONEXISTENT_GSTIN', severity: 'HIGH', message: 'Invalid GSTIN checksum' }] },
    communication: {
      missingOrActionItems: ['Provide a valid, active 15-character GSTIN and matching GST Registration Certificate.'],
      draftSubject: 'Action Required: Vendor Onboarding VF-2026-DEMO02 — Apex Fake Traders Pvt Ltd (REJECTED)',
      draftMessage: 'Dear Suresh Nair,\n\nApplication Status: REJECTED\n\nReason:\nThe submitted GSTIN (27AABCT3518Q1Z9) failed official validation and could not be verified as an active registration.\n\nRequired Action:\nPlease verify your GSTIN and re-submit corrected statutory tax registration documents.',
      generatedBy: 'deterministic-template'
    },
    auditTrail: [
      { action: 'APPLICATION_SUBMITTED', actor: 'Suresh Nair', newStatus: 'PENDING', timestamp: ago(46) },
      { action: 'AUTOMATED_ONBOARDING_COMPLETED', actor: 'SYSTEM', previousStatus: 'PENDING', newStatus: 'REJECTED', notes: 'Rejected due to invalid GSTIN.', timestamp: ago(45) }
    ],
    submittedAt: ago(46),
    processedAt: ago(45)
  });

  await WorkflowExecution.create({
    vendorId: v2._id,
    runNumber: 1,
    triggerType: 'INITIAL_SUBMISSION',
    steps: makeTenSteps([
      { stepNumber: 4, stepName: 'GST verification', status: 'FAILED', error: 'Invalid GSTIN Mod-36 checksum', explanation: 'GSTIN 27AABCT3518Q1Z9 failed checksum validation.' },
      { stepNumber: 5, stepName: 'Company registration verification', status: 'MANUAL_REVIEW', explanation: 'MCA provider not configured.' },
      { stepNumber: 6, stepName: 'Bank account verification', status: 'MANUAL_REVIEW', explanation: 'Bank penny-drop provider not configured.' },
      { stepNumber: 8, stepName: 'Fraud and anomaly checks', status: 'FAILED', explanation: 'HIGH risk: invalid GSTIN.' },
      { stepNumber: 9, stepName: 'Decision engine execution', status: 'FAILED', explanation: 'Rejected due to confirmed invalid GSTIN.', output: { decision: 'REJECTED' } },
      { stepNumber: 10, stepName: 'Final onboarding decision', status: 'FAILED', explanation: 'Final status: REJECTED.', output: { finalDecision: 'REJECTED' } }
    ]),
    overallStatus: 'COMPLETED',
    startedAt: ago(46),
    completedAt: ago(45)
  });

  // ── 3. Scenario 3: Bank Account Name Mismatch (PENDING — Synthetic Demo) ───
  const v3 = await Vendor.create({
    applicationId: 'VF-2026-DEMO03',
    companyName: 'Sunrise Enterprises Ltd',
    country: 'India',
    companyEmail: 'billing@sunriseent.com',
    contactPerson: 'Meera Joshi',
    phoneNumber: '+91-8899001122',
    companyRegistrationNumber: 'U51909WB2017PTC234567',
    taxRegistrationNumber: '19AABCS9012E1ZI',
    taxRegistrationType: 'GST',
    bankAccountHolderName: 'XYZ Enterprises',
    bankName: 'Punjab National Bank',
    accountNumber: '************6789',
    maskedAccountNumber: '************6789',
    accountNumberHash: hashAccountNumber('4567890123456789'),
    ifscCode: 'PUNB0012345',
    status: 'PENDING',
    manualReviewRequired: true,
    verificationMode: 'SYNTHETIC_DEMO',
    isSyntheticDemo: true,
    decisionReasons: [
      'Bank Verification [MANUAL_REVIEW]: Verified bank account holder ("XYZ ENTERPRISES") does not sufficiently match registered business name ("Sunrise Enterprises Ltd").'
    ],
    decisionExplanation: 'Application set to PENDING for manual review: bank account holder name does not match the registered legal business name.',
    documents: {
      companyRegistrationCert: {
        filename: 'demo-company-cert.pdf',
        originalName: 'Sunrise_Incorporation.pdf',
        path: 'uploads/demo-company-cert.pdf',
        extractedText: 'CERTIFICATE OF INCORPORATION\nCompany Name: Sunrise Enterprises Ltd',
        extractionSuccess: true
      },
      taxRegistrationCert: {
        filename: 'demo-tax-cert.pdf',
        originalName: 'Sunrise_GST.pdf',
        path: 'uploads/demo-tax-cert.pdf',
        extractedText: 'GST REGISTRATION\nGSTIN: 19AABCS9012E1ZI\nLegal Name: Sunrise Enterprises Ltd',
        extractionSuccess: true
      },
      bankProof: {
        filename: 'demo-sunrise-bank.pdf',
        originalName: 'XYZ_Enterprises_Bank_Proof.pdf',
        path: 'uploads/demo-sunrise-bank.pdf',
        extractedText: 'PUNJAB NATIONAL BANK\nBank Account Holder Name: XYZ Enterprises\nAccount Number: 4567890123456789\nIFSC Code: PUNB0012345',
        extractedFields: { bankHolder: 'XYZ Enterprises', accountNumber: '************6789', ifscCode: 'PUNB0012345' },
        extractionSuccess: true
      }
    },
    verificationChecks: {
      gst: { status: 'VERIFIED', provider: 'synthetic-demo', providerConfigured: true, details: { gstin: '19AABCS9012E1ZI', legalName: 'Sunrise Enterprises Limited', status: 'Active' }, explanation: 'Synthetic Demo: GSTIN Active.' },
      companyRegistration: { status: 'VERIFIED', provider: 'synthetic-demo', providerConfigured: true, details: { cin: 'U51909WB2017PTC234567', companyName: 'Sunrise Enterprises Limited', companyStatus: 'Active' }, explanation: 'Synthetic Demo: CIN Active.' },
      bankAccount: {
        status: 'MANUAL_REVIEW',
        provider: 'synthetic-demo',
        providerConfigured: true,
        details: { maskedAccountNumber: '************6789', ifsc: 'PUNB0012345', nameAtBank: 'XYZ ENTERPRISES', accountStatus: 'VALID' },
        discrepancies: ['Verified bank account holder ("XYZ ENTERPRISES") does not sufficiently match registered business name ("Sunrise Enterprises Ltd").'],
        explanation: 'Bank account is active, but account holder name differs from registered company name.'
      }
    },
    crossDocumentAnalysis: {
      status: 'MANUAL_REVIEW',
      checks: [
        { checkName: 'Bank Account Holder vs Registered Business Name', passed: false, status: 'MANUAL_REVIEW', formValue: 'XYZ Enterprises', docValue: 'XYZ Enterprises', externalValue: 'XYZ ENTERPRISES', explanation: 'Substantive legal name mismatch vs Sunrise Enterprises Ltd.' }
      ],
      summary: 'Bank account holder mismatch requires manual review.'
    },
    fraudAnalysis: { riskLevel: 'LOW', flags: [] },
    communication: {
      missingOrActionItems: ['Provide bank ownership proof in the name of Sunrise Enterprises Ltd or an authorized board resolution / trade-name linkage letter explaining XYZ Enterprises.'],
      draftSubject: 'Action Required: Vendor Onboarding VF-2026-DEMO03 — Sunrise Enterprises Ltd (PENDING)',
      draftMessage: 'Dear Meera Joshi,\n\nApplication Status: PENDING\n\nReason:\nThe bank account-holder name (XYZ Enterprises) does not sufficiently match the registered company name (Sunrise Enterprises Ltd).\n\nRequired Action:\nPlease provide additional bank ownership documentation or clarify the relationship between XYZ Enterprises and Sunrise Enterprises Ltd.',
      generatedBy: 'deterministic-template'
    },
    auditTrail: [
      { action: 'APPLICATION_SUBMITTED', actor: 'Meera Joshi', newStatus: 'PENDING', timestamp: ago(32) },
      { action: 'AUTOMATED_ONBOARDING_COMPLETED', actor: 'SYSTEM', previousStatus: 'PENDING', newStatus: 'PENDING', notes: 'Flagged for manual review due to bank account name mismatch.', timestamp: ago(30) }
    ],
    submittedAt: ago(32),
    processedAt: ago(30)
  });

  await WorkflowExecution.create({
    vendorId: v3._id,
    runNumber: 1,
    triggerType: 'INITIAL_SUBMISSION',
    steps: makeTenSteps([
      { stepNumber: 6, stepName: 'Bank account verification', status: 'MANUAL_REVIEW', warnings: ['Account holder XYZ ENTERPRISES differs from Sunrise Enterprises Ltd'], explanation: 'Bank holder name mismatch.' },
      { stepNumber: 7, stepName: 'Cross-document consistency checks', status: 'MANUAL_REVIEW', warnings: ['Bank account holder mismatch'], explanation: 'Ambiguous/critical entity discrepancy on bank account.' },
      { stepNumber: 9, stepName: 'Decision engine execution', status: 'MANUAL_REVIEW', explanation: 'Routed to PENDING for manual ownership verification.', output: { decision: 'PENDING' } },
      { stepNumber: 10, stepName: 'Final onboarding decision', status: 'MANUAL_REVIEW', explanation: 'Final status: PENDING.', output: { finalDecision: 'PENDING' } }
    ]),
    overallStatus: 'COMPLETED',
    startedAt: ago(32),
    completedAt: ago(30)
  });

  // ── 4. Scenario 4: External API Unavailable (PENDING — Synthetic Demo) ──────
  const v4 = await Vendor.create({
    applicationId: 'VF-2026-DEMO04',
    companyName: 'GlobalTrade Exports Ltd',
    country: 'India',
    companyEmail: 'accounts@globaltrade.in',
    contactPerson: 'Rajan Mehta',
    phoneNumber: '+91-8765432109',
    companyRegistrationNumber: 'U51909KA2018PTC098765',
    taxRegistrationNumber: '29AADCG5678H2Z4',
    taxRegistrationType: 'GST',
    bankAccountHolderName: 'GlobalTrade Exports Ltd',
    bankName: 'State Bank of India',
    accountNumber: '**********3210',
    maskedAccountNumber: '**********3210',
    accountNumberHash: hashAccountNumber('32019876543210'),
    ifscCode: 'SBIN0001234',
    status: 'PENDING',
    manualReviewRequired: true,
    verificationMode: 'PARTIAL_LIVE',
    isSyntheticDemo: true,
    decisionReasons: [
      'GST Verification [PENDING]: External verification API temporarily unavailable (timeout after 10000ms).',
      'Application is not rejected on API outage and is never auto-approved without verification.'
    ],
    decisionExplanation: 'Application set to PENDING for manual review because external GST/Bank verification providers were temporarily unavailable.',
    documents: {
      companyRegistrationCert: {
        filename: 'demo-company-cert.pdf',
        originalName: 'GlobalTrade_Incorporation.pdf',
        path: 'uploads/demo-company-cert.pdf',
        extractedText: 'CERTIFICATE OF INCORPORATION\nCompany Name: GlobalTrade Exports Ltd',
        extractionSuccess: true
      },
      taxRegistrationCert: {
        filename: 'demo-tax-cert.pdf',
        originalName: 'GlobalTrade_GST.pdf',
        path: 'uploads/demo-tax-cert.pdf',
        extractedText: 'GST REGISTRATION\nGSTIN: 29AADCG5678H2Z4\nLegal Name: GlobalTrade Exports Ltd',
        extractionSuccess: true
      },
      bankProof: {
        filename: 'demo-bank-proof.pdf',
        originalName: 'GlobalTrade_Bank.pdf',
        path: 'uploads/demo-bank-proof.pdf',
        extractedText: 'STATE BANK OF INDIA\nAccount Holder: GlobalTrade Exports Ltd',
        extractionSuccess: true
      }
    },
    verificationChecks: {
      gst: { status: 'PENDING', provider: 'cashfree', providerConfigured: true, error: 'Request timed out after 10000ms', explanation: 'External GST API timed out; routed to manual review.' },
      companyRegistration: { status: 'VERIFIED', provider: 'synthetic-demo', providerConfigured: true, details: { cin: 'U51909KA2018PTC098765', companyName: 'GlobalTrade Exports Limited', companyStatus: 'Active' }, explanation: 'CIN verified active.' },
      bankAccount: { status: 'PENDING', provider: 'unconfigured', providerConfigured: false, error: 'External bank penny-drop verification temporarily unavailable.', explanation: 'Bank penny-drop pending retry or manual review.' }
    },
    crossDocumentAnalysis: { status: 'VERIFIED', summary: 'Submitted form and uploaded documents match internally; awaiting external verification confirmation.' },
    fraudAnalysis: { riskLevel: 'LOW', flags: [] },
    communication: {
      missingOrActionItems: ['External GST/Bank verification was temporarily unavailable; admin may re-run verification or complete manual review.'],
      draftSubject: 'Vendor Onboarding VF-2026-DEMO04 — Verification In Progress (GlobalTrade Exports Ltd)',
      draftMessage: 'Dear Rajan Mehta,\n\nYour application VF-2026-DEMO04 is currently PENDING manual review while external verification services complete processing.',
      generatedBy: 'deterministic-template'
    },
    auditTrail: [
      { action: 'APPLICATION_SUBMITTED', actor: 'Rajan Mehta', newStatus: 'PENDING', timestamp: ago(16) },
      { action: 'AUTOMATED_ONBOARDING_COMPLETED', actor: 'SYSTEM', previousStatus: 'PENDING', newStatus: 'PENDING', notes: 'External verification API timeout — safely set to PENDING.', timestamp: ago(15) }
    ],
    submittedAt: ago(16),
    processedAt: ago(15)
  });

  await WorkflowExecution.create({
    vendorId: v4._id,
    runNumber: 1,
    triggerType: 'INITIAL_SUBMISSION',
    steps: makeTenSteps([
      { stepNumber: 4, stepName: 'GST verification', status: 'MANUAL_REVIEW', warnings: ['External GST API timeout'], explanation: 'External GST verification timed out; safe fallback to PENDING.' },
      { stepNumber: 6, stepName: 'Bank account verification', status: 'MANUAL_REVIEW', warnings: ['Provider unavailable'], explanation: 'Bank verification deferred to manual review.' },
      { stepNumber: 9, stepName: 'Decision engine execution', status: 'MANUAL_REVIEW', explanation: 'Routed to PENDING due to API unavailability.', output: { decision: 'PENDING' } },
      { stepNumber: 10, stepName: 'Final onboarding decision', status: 'MANUAL_REVIEW', explanation: 'Final status: PENDING.', output: { finalDecision: 'PENDING' } }
    ]),
    overallStatus: 'COMPLETED',
    startedAt: ago(16),
    completedAt: ago(15)
  });

  console.log('\n🎉 Seeded 4 PS-2 synthetic case-study vendors and 10-stage workflow histories.');
  await mongoose.disconnect();
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  mongoose.disconnect();
  process.exit(1);
});
