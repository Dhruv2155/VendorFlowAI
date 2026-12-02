const EventEmitter = require('events');
const Vendor = require('../models/Vendor');
const WorkflowExecution = require('../models/WorkflowExecution');
const { validateVendorData } = require('./validationService');
const { extractAllDocuments } = require('./documentExtractionService');
const {
  getProviderStatus,
  verifyGstRegistration,
  verifyCompanyRegistration,
  verifyBankAccountDetails
} = require('./providers/verificationProviderManager');
const { runCrossDocumentVerification } = require('./crossDocumentService');
const { runFraudAndAnomalyChecks } = require('./fraudDetectionService');
const { makeOnboardingDecision } = require('./decisionEngineService');
const { verifyVendorWithGemini } = require('./geminiService');
const { generateVendorCommunication } = require('./communicationService');
const { maskAccountNumber, hashAccountNumber } = require('./identifierValidationService');

const workflowEmitter = new EventEmitter();
workflowEmitter.setMaxListeners(100);

const STEP_NAMES = [
  'Vendor submission received',
  'Document upload validation',
  'Document text extraction',
  'GST verification',
  'Company registration verification',
  'Bank account verification',
  'Cross-document consistency checks',
  'Fraud and anomaly checks',
  'Decision engine execution',
  'Final onboarding decision'
];

function initSteps() {
  return STEP_NAMES.map((name, index) => ({
    stepNumber: index + 1,
    stepName: name,
    status: 'PENDING',
    startedAt: null,
    completedAt: null,
    explanation: '',
    warnings: [],
    output: null,
    error: null
  }));
}

function emitWorkflowUpdate(vendorId, workflowExecution) {
  const payload = workflowExecution.toObject ? workflowExecution.toObject() : workflowExecution;
  workflowEmitter.emit(`workflow:${String(vendorId)}`, payload);
}

async function updateStep(workflowExecution, stepIndex, updates, vendorId) {
  const step = workflowExecution.steps[stepIndex];
  if (!step) return;
  if (typeof step.set === 'function') {
    step.set(updates);
  } else {
    Object.assign(step, updates);
  }
  workflowExecution.markModified('steps');
  await workflowExecution.save();
  emitWorkflowUpdate(vendorId, workflowExecution);
}

async function markStepRunning(workflowExecution, stepIndex, vendorId) {
  await updateStep(
    workflowExecution,
    stepIndex,
    {
      status: 'RUNNING',
      startedAt: new Date()
    },
    vendorId
  );
}

async function markStepDone(workflowExecution, stepIndex, { status, output = null, error = null, explanation = '', warnings = [] }, vendorId) {
  await updateStep(
    workflowExecution,
    stepIndex,
    {
      status,
      completedAt: new Date(),
      explanation: explanation || '',
      warnings: Array.isArray(warnings) ? warnings : [],
      output,
      error
    },
    vendorId
  );
}

function mapCheckStatusToStepStatus(checkStatus) {
  if (checkStatus === 'VERIFIED' || checkStatus === 'NOT_APPLICABLE') return 'SUCCESS';
  if (checkStatus === 'FAILED') return 'FAILED';
  return 'MANUAL_REVIEW';
}

function sanitizeExtractedFieldsForOutput(extractedFields) {
  if (!extractedFields) return {};
  const copy = { ...extractedFields };
  if (copy.accountNumber) {
    copy.accountNumber = maskAccountNumber(copy.accountNumber);
  }
  return copy;
}

/**
 * Executes the full 10-stage automated vendor verification & onboarding workflow.
 */
async function runVendorWorkflow(vendor, uploadedFiles, workflowId, customProviders = null) {
  let workflow;
  try {
    workflow = await WorkflowExecution.findById(workflowId);
    if (!workflow) {
      throw new Error(`WorkflowExecution ${workflowId} not found`);
    }
  } catch (err) {
    console.error('Failed to load workflow execution:', err.message);
    return null;
  }

  const vendorId = String(vendor._id);
  emitWorkflowUpdate(vendorId, workflow);

  let validationResult = null;
  let extractionResults = {};
  let gstResult = null;
  let companyRegResult = null;
  let bankResult = null;
  let crossDocumentResult = null;
  let fraudAnalysis = null;
  let aiResult = null;
  let decisionResult = null;
  let communicationDraft = null;

  // Ensure masked & hashed account fields exist without leaking raw account digits
  if (!vendor.maskedAccountNumber && vendor.accountNumber) {
    vendor.maskedAccountNumber = maskAccountNumber(vendor.accountNumber);
  }
  if (!vendor.accountNumberHash && vendor.accountNumber) {
    vendor.accountNumberHash = hashAccountNumber(vendor.accountNumber);
  }

  // ─── Stage 1: Vendor submission received ───────────────────────────────────
  try {
    await markStepRunning(workflow, 0, vendorId);
    const output = {
      applicationId: vendor.applicationId,
      companyName: vendor.companyName,
      companyEmail: vendor.companyEmail,
      country: vendor.country,
      taxRegistrationNumber: vendor.taxRegistrationNumber,
      companyRegistrationNumber: vendor.companyRegistrationNumber || null,
      maskedAccountNumber: vendor.maskedAccountNumber,
      submittedAt: vendor.submittedAt
    };
    await markStepDone(
      workflow,
      0,
      {
        status: 'SUCCESS',
        output,
        explanation: `Application ${vendor.applicationId || vendor._id} received for "${vendor.companyName}".`
      },
      vendorId
    );
  } catch (err) {
    await markStepDone(workflow, 0, { status: 'FAILED', error: err.message, explanation: 'Failed to record submission intake.' }, vendorId).catch(() => {});
  }

  // ─── Stage 2: Document upload validation ───────────────────────────────────
  try {
    await markStepRunning(workflow, 1, vendorId);
    validationResult = validateVendorData(vendor);

    const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
    const uploadedSlots = {};
    const missingDocs = [];
    for (const dt of docTypes) {
      const doc = vendor.documents?.[dt];
      const present = Boolean(doc && doc.path);
      uploadedSlots[dt] = present
        ? { present: true, filename: doc.originalName || doc.filename, fileSize: doc.fileSize || null }
        : { present: false };
      if (!present) missingDocs.push(dt);
    }

    const warnings = [];
    if (!validationResult.isValid) warnings.push(...validationResult.errors);
    if (missingDocs.length > 0) warnings.push(`Missing document(s): ${missingDocs.join(', ')}`);

    const status = !validationResult.isValid || missingDocs.length > 0 ? 'MANUAL_REVIEW' : 'SUCCESS';
    await markStepDone(
      workflow,
      1,
      {
        status,
        warnings,
        output: {
          fieldValidationPassed: validationResult.isValid,
          fieldErrors: validationResult.errors,
          documents: uploadedSlots,
          missingDocuments: missingDocs
        },
        explanation:
          warnings.length === 0
            ? 'All required form fields and 3 PDF upload slots passed initial validation.'
            : `Upload validation flagged issues: ${warnings.join(' | ')}`
      },
      vendorId
    );
  } catch (err) {
    validationResult = { isValid: false, errors: [err.message] };
    await markStepDone(workflow, 1, { status: 'FAILED', error: err.message, explanation: 'Document upload validation crashed.' }, vendorId).catch(() => {});
  }

  // ─── Stage 3: Document text extraction ─────────────────────────────────────
  try {
    await markStepRunning(workflow, 2, vendorId);
    extractionResults = await extractAllDocuments(vendor.documents, uploadedFiles);

    const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
    const extractionSummary = {};
    const warnings = [];

    for (const dt of docTypes) {
      const result = extractionResults[dt];
      if (result && vendor.documents?.[dt]) {
        const safeFields = sanitizeExtractedFieldsForOutput(result.extractedFields);
        vendor.documents[dt].extractedText = result.text || '';
        vendor.documents[dt].sha256 = result.sha256 || null;
        vendor.documents[dt].fileSize = result.fileSize || null;
        vendor.documents[dt].extractedFields = safeFields;
        vendor.documents[dt].authenticity = result.authenticity || {};
        vendor.documents[dt].extractionSuccess = result.success;
        vendor.documents[dt].extractionError = result.error || null;

        extractionSummary[dt] = {
          success: result.success,
          wordCount: result.wordCount,
          sha256Prefix: result.sha256 ? `${result.sha256.slice(0, 12)}...` : null,
          extractedFields: safeFields,
          digitalSignatureStatus: result.authenticity?.digitalSignatureStatus || 'UNKNOWN',
          anomalies: result.authenticity?.anomalies || [],
          error: result.error
        };

        if (!result.success) {
          warnings.push(`${dt}: ${result.error}`);
        }
      } else {
        extractionSummary[dt] = { success: false, error: 'Document not uploaded' };
        warnings.push(`${dt}: Document not uploaded`);
      }
    }

    // Backfill CIN/LLPIN onto vendor if extracted from registration certificate and missing on form
    const extractedCin =
      extractionResults.companyRegistrationCert?.extractedFields?.cin ||
      extractionResults.companyRegistrationCert?.extractedFields?.llpin;
    if (!vendor.companyRegistrationNumber && extractedCin) {
      vendor.companyRegistrationNumber = extractedCin;
    }

    vendor.markModified('documents');
    await vendor.save();

    const anyDocFailed = docTypes.some(dt => !extractionResults[dt] || !extractionResults[dt].success);
    await markStepDone(
      workflow,
      2,
      {
        status: anyDocFailed ? 'MANUAL_REVIEW' : 'SUCCESS',
        warnings,
        output: extractionSummary,
        explanation: anyDocFailed
          ? 'Extraction completed with missing or unreadable documents requiring review.'
          : 'Text, identifiers, SHA-256 fingerprints, and PDF structure metadata extracted from all 3 documents.'
      },
      vendorId
    );
  } catch (err) {
    extractionResults = {};
    await markStepDone(workflow, 2, { status: 'FAILED', error: err.message, explanation: 'PDF extraction error.' }, vendorId).catch(() => {});
  }

  // ─── Stage 4: GST verification ─────────────────────────────────────────────
  try {
    await markStepRunning(workflow, 3, vendorId);
    const taxFields = extractionResults.taxRegistrationCert?.extractedFields || {};
    gstResult = await verifyGstRegistration(
      {
        taxRegistrationNumber: vendor.taxRegistrationNumber,
        taxRegistrationType: vendor.taxRegistrationType,
        formCompanyName: vendor.companyName,
        docGstin: taxFields.gstin || taxFields.taxNumber,
        docCompanyName: taxFields.companyName,
        hasTaxDoc: Boolean(vendor.documents?.taxRegistrationCert?.path)
      },
      customProviders
    );

    vendor.verificationChecks = vendor.verificationChecks || {};
    vendor.verificationChecks.gst = gstResult;
    vendor.markModified('verificationChecks');
    await vendor.save();

    await markStepDone(
      workflow,
      3,
      {
        status: mapCheckStatusToStepStatus(gstResult.status),
        warnings: gstResult.discrepancies || [],
        error: gstResult.status === 'FAILED' ? gstResult.error : null,
        output: {
          verificationStatus: gstResult.status,
          provider: gstResult.provider,
          providerConfigured: gstResult.providerConfigured,
          referenceId: gstResult.referenceId,
          details: gstResult.details,
          fourLayerDistinction: gstResult.fourLayerDistinction
        },
        explanation: gstResult.explanation
      },
      vendorId
    );
  } catch (err) {
    gstResult = {
      status: 'PENDING',
      provider: 'error',
      providerConfigured: false,
      discrepancies: [],
      error: err.message,
      explanation: `GST verification encountered an unexpected error: ${err.message}`
    };
    await markStepDone(workflow, 3, { status: 'FAILED', error: err.message, explanation: gstResult.explanation }, vendorId).catch(() => {});
  }

  // ─── Stage 5: Company registration verification ────────────────────────────
  try {
    await markStepRunning(workflow, 4, vendorId);
    const companyFields = extractionResults.companyRegistrationCert?.extractedFields || {};
    companyRegResult = await verifyCompanyRegistration(
      {
        companyRegistrationNumber: vendor.companyRegistrationNumber,
        formCompanyName: vendor.companyName,
        docCin: companyFields.cin,
        docLlpin: companyFields.llpin,
        docCompanyName: companyFields.companyName,
        hasCompanyDoc: Boolean(vendor.documents?.companyRegistrationCert?.path)
      },
      customProviders
    );

    vendor.verificationChecks.companyRegistration = companyRegResult;
    vendor.markModified('verificationChecks');
    await vendor.save();

    await markStepDone(
      workflow,
      4,
      {
        status: mapCheckStatusToStepStatus(companyRegResult.status),
        warnings: companyRegResult.discrepancies || [],
        error: companyRegResult.status === 'FAILED' ? companyRegResult.error : null,
        output: {
          verificationStatus: companyRegResult.status,
          provider: companyRegResult.provider,
          providerConfigured: companyRegResult.providerConfigured,
          referenceId: companyRegResult.referenceId,
          details: companyRegResult.details,
          fourLayerDistinction: companyRegResult.fourLayerDistinction
        },
        explanation: companyRegResult.explanation
      },
      vendorId
    );
  } catch (err) {
    companyRegResult = {
      status: 'PENDING',
      provider: 'error',
      providerConfigured: false,
      discrepancies: [],
      error: err.message,
      explanation: `Company registration verification encountered an error: ${err.message}`
    };
    await markStepDone(workflow, 4, { status: 'FAILED', error: err.message, explanation: companyRegResult.explanation }, vendorId).catch(() => {});
  }

  // ─── Stage 6: Bank account verification ────────────────────────────────────
  try {
    await markStepRunning(workflow, 5, vendorId);
    const bankFields = extractionResults.bankProof?.extractedFields || {};
    bankResult = await verifyBankAccountDetails(
      {
        country: vendor.country,
        accountNumber: vendor.accountNumber,
        ifscCode: vendor.ifscCode,
        bankName: vendor.bankName,
        accountHolderName: vendor.bankAccountHolderName,
        registeredCompanyName: vendor.companyName,
        docIfsc: bankFields.ifscCode,
        docAccountNumber: bankFields.accountNumber,
        docAccountHolder: bankFields.bankHolder,
        hasBankDoc: Boolean(vendor.documents?.bankProof?.path)
      },
      customProviders
    );

    vendor.verificationChecks.bankAccount = bankResult;
    vendor.markModified('verificationChecks');
    await vendor.save();

    await markStepDone(
      workflow,
      5,
      {
        status: mapCheckStatusToStepStatus(bankResult.status),
        warnings: bankResult.discrepancies || [],
        error: bankResult.status === 'FAILED' ? bankResult.error : null,
        output: {
          verificationStatus: bankResult.status,
          provider: bankResult.provider,
          providerConfigured: bankResult.providerConfigured,
          referenceId: bankResult.referenceId,
          details: bankResult.details,
          fourLayerDistinction: bankResult.fourLayerDistinction
        },
        explanation: bankResult.explanation
      },
      vendorId
    );
  } catch (err) {
    bankResult = {
      status: 'PENDING',
      provider: 'error',
      providerConfigured: false,
      discrepancies: [],
      error: err.message,
      explanation: `Bank account verification encountered an error: ${err.message}`
    };
    await markStepDone(workflow, 5, { status: 'FAILED', error: err.message, explanation: bankResult.explanation }, vendorId).catch(() => {});
  }

  // ─── Stage 7: Cross-document consistency checks ────────────────────────────
  try {
    await markStepRunning(workflow, 6, vendorId);
    crossDocumentResult = runCrossDocumentVerification({
      vendor,
      extractionResults,
      gstResult,
      companyRegResult,
      bankResult
    });

    vendor.crossDocumentAnalysis = crossDocumentResult;
    await vendor.save();

    const warnings = [
      ...(crossDocumentResult.criticalDiscrepancies || []),
      ...(crossDocumentResult.ambiguousDiscrepancies || [])
    ];

    await markStepDone(
      workflow,
      6,
      {
        status: mapCheckStatusToStepStatus(crossDocumentResult.status),
        warnings,
        output: {
          status: crossDocumentResult.status,
          normalizedCompanyName: crossDocumentResult.normalizedCompanyName,
          checksCount: crossDocumentResult.checks.length,
          checks: crossDocumentResult.checks
        },
        explanation: crossDocumentResult.summary
      },
      vendorId
    );
  } catch (err) {
    crossDocumentResult = {
      status: 'PENDING',
      checks: [],
      criticalDiscrepancies: [],
      ambiguousDiscrepancies: [err.message],
      summary: `Cross-document verification error: ${err.message}`
    };
    await markStepDone(workflow, 6, { status: 'FAILED', error: err.message, explanation: crossDocumentResult.summary }, vendorId).catch(() => {});
  }

  // ─── Stage 8: Fraud and anomaly checks ─────────────────────────────────────
  try {
    await markStepRunning(workflow, 7, vendorId);
    fraudAnalysis = await runFraudAndAnomalyChecks({
      vendor,
      extractionResults,
      gstResult,
      companyRegResult,
      bankResult
    });

    vendor.fraudAnalysis = {
      riskLevel: fraudAnalysis.riskLevel,
      flags: fraudAnalysis.flags,
      duplicateDocumentHashes: fraudAnalysis.duplicateDocumentHashes,
      reusedIdentifiers: fraudAnalysis.reusedIdentifiers
    };

    if (fraudAnalysis.duplicateVendorRef) {
      vendor.isDuplicate = true;
      vendor.duplicateOf = fraudAnalysis.duplicateVendorRef._id;
    } else {
      vendor.isDuplicate = false;
      vendor.duplicateOf = null;
    }
    await vendor.save();

    const stepStatus =
      fraudAnalysis.riskLevel === 'HIGH'
        ? 'FAILED'
        : fraudAnalysis.riskLevel === 'MEDIUM'
        ? 'MANUAL_REVIEW'
        : 'SUCCESS';

    await markStepDone(
      workflow,
      7,
      {
        status: stepStatus,
        warnings: fraudAnalysis.flags.map(f => f.message),
        output: {
          riskLevel: fraudAnalysis.riskLevel,
          flagsCount: fraudAnalysis.flags.length,
          flags: fraudAnalysis.flags,
          reusedIdentifiers: fraudAnalysis.reusedIdentifiers
        },
        explanation:
          fraudAnalysis.flags.length === 0
            ? 'No duplicate documents, reused identifiers, or PDF editing anomalies detected.'
            : `${fraudAnalysis.flags.length} risk/anomaly signal(s) detected (${fraudAnalysis.riskLevel} risk).`
      },
      vendorId
    );
  } catch (err) {
    fraudAnalysis = { riskLevel: 'MEDIUM', flags: [{ code: 'CHECK_ERROR', severity: 'MEDIUM', message: err.message }], duplicateDocumentHashes: [], reusedIdentifiers: [] };
    await markStepDone(workflow, 7, { status: 'FAILED', error: err.message, explanation: 'Fraud check failed.' }, vendorId).catch(() => {});
  }

  // ─── Stage 9: Decision engine execution (+ AI explanation & draft comms) ────
  try {
    await markStepRunning(workflow, 8, vendorId);

    decisionResult = makeOnboardingDecision({
      validationResult,
      extractionResults,
      gstResult,
      companyRegResult,
      bankResult,
      crossDocumentResult,
      fraudAnalysis
    });

    // Optional AI document comparison & explanation (never overrides deterministic rules)
    aiResult = customProviders?.skipAi
      ? { verificationStatus: 'SKIPPED', confidence: 0, matchedFields: [], mismatchedFields: [], issues: [], explanation: 'AI comparison skipped in test mode.' }
      : await verifyVendorWithGemini(vendor, extractionResults);
    vendor.aiVerificationResult = aiResult;

    communicationDraft = customProviders?.skipAi
      ? require('./communicationService').buildDeterministicCommunication({
          vendor,
          gstResult,
          companyRegResult,
          bankResult,
          crossDocumentResult,
          fraudAnalysis,
          decisionResult
        })
      : await generateVendorCommunication({
          vendor,
          gstResult,
          companyRegResult,
          bankResult,
          crossDocumentResult,
          fraudAnalysis,
          decisionResult
        });

    const providerMeta = getProviderStatus();
    if (providerMeta.activeProvider === 'unconfigured') {
      vendor.verificationMode = 'UNCONFIGURED_PROVIDERS';
    } else if (gstResult?.providerUnavailable || companyRegResult?.providerUnavailable || bankResult?.providerUnavailable) {
      vendor.verificationMode = 'PARTIAL_LIVE';
    } else {
      vendor.verificationMode = 'LIVE';
    }

    await vendor.save();

    await markStepDone(
      workflow,
      8,
      {
        status: decisionResult.decision === 'REJECTED' ? 'FAILED' : decisionResult.decision === 'PENDING' ? 'MANUAL_REVIEW' : 'SUCCESS',
        output: {
          decision: decisionResult.decision,
          manualReviewRequired: decisionResult.manualReviewRequired,
          verificationMode: vendor.verificationMode,
          aiSummaryStatus: aiResult.verificationStatus,
          reasonCount: decisionResult.reasons.length,
          reasons: decisionResult.reasons
        },
        explanation: decisionResult.explanation
      },
      vendorId
    );
  } catch (err) {
    decisionResult = { decision: 'PENDING', manualReviewRequired: true, reasons: [err.message], explanation: 'Decision engine error; routed to manual review.' };
    await markStepDone(workflow, 8, { status: 'FAILED', error: err.message, explanation: decisionResult.explanation }, vendorId).catch(() => {});
  }

  // ─── Stage 10: Final onboarding decision ───────────────────────────────────
  try {
    await markStepRunning(workflow, 9, vendorId);

    const previousStatus = vendor.status;
    vendor.status = decisionResult.decision;
    vendor.manualReviewRequired = Boolean(decisionResult.manualReviewRequired);
    vendor.decisionReasons = decisionResult.reasons;
    vendor.decisionExplanation = communicationDraft?.summaryExplanation
      ? `${decisionResult.explanation} ${communicationDraft.summaryExplanation}`.trim()
      : decisionResult.explanation;
    vendor.processedAt = new Date();

    const existingComm = vendor.communication?.toObject
      ? vendor.communication.toObject()
      : (vendor.communication || {});

    vendor.communication = {
      ...existingComm,
      draftSubject: communicationDraft?.followUpSubject || '',
      draftMessage: communicationDraft?.followUpMessage || '',
      missingOrActionItems: communicationDraft?.missingOrActionItems || [],
      generatedBy: communicationDraft?.generatedBy || 'deterministic-template',
      additionalInfoRequested: Boolean(existingComm.additionalInfoRequested),
      sentMessages: existingComm.sentMessages || []
    };
    vendor.markModified('communication');

    vendor.auditTrail = vendor.auditTrail || [];
    vendor.auditTrail.push({
      action: workflow.runNumber > 1 ? 'AUTOMATED_REVERIFICATION_COMPLETED' : 'AUTOMATED_ONBOARDING_COMPLETED',
      actor: 'SYSTEM',
      previousStatus,
      newStatus: vendor.status,
      notes: decisionResult.explanation,
      timestamp: new Date(),
      metadata: {
        workflowId: workflow._id,
        runNumber: workflow.runNumber,
        verificationMode: vendor.verificationMode
      }
    });

    await vendor.save();

    await markStepDone(
      workflow,
      9,
      {
        status: vendor.status === 'APPROVED' ? 'SUCCESS' : vendor.status === 'REJECTED' ? 'FAILED' : 'MANUAL_REVIEW',
        output: {
          finalDecision: vendor.status,
          manualReviewRequired: vendor.manualReviewRequired,
          processedAt: vendor.processedAt,
          actionItemsCount: vendor.communication.missingOrActionItems.length
        },
        explanation: `Final onboarding decision persisted: ${vendor.status}.`
      },
      vendorId
    );
  } catch (err) {
    await markStepDone(workflow, 9, { status: 'FAILED', error: err.message, explanation: 'Failed to save final onboarding decision.' }, vendorId).catch(() => {});
  }

  // ─── Finalize Workflow Execution ───────────────────────────────────────────
  try {
    workflow.overallStatus = 'COMPLETED';
    workflow.completedAt = new Date();
    await workflow.save();
    emitWorkflowUpdate(vendorId, workflow);
    workflowEmitter.emit(`workflow:done:${vendorId}`, workflow.toObject ? workflow.toObject() : workflow);
  } catch (err) {
    console.error('[Workflow] Failed to finalize workflow:', err.message);
  }

  return workflow;
}

module.exports = {
  runVendorWorkflow,
  initSteps,
  workflowEmitter
};
