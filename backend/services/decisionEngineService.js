/**
 * Centralized deterministic Decision Engine for VendorFlow AI.
 * Keeps `makeDecision` for backward-compatible unit tests and provides
 * `makeOnboardingDecision` for the full 10-stage multi-source pipeline.
 */
function makeDecision(validationResult, duplicateResult, extractionResults, aiResult) {
  const reasons = [];

  const validationPassed = validationResult && validationResult.isValid === true;
  if (validationPassed) {
    reasons.push('Field validation passed: all required fields are present and correctly formatted.');
  } else {
    const errList = (validationResult && validationResult.errors && validationResult.errors.length > 0)
      ? validationResult.errors.join('; ')
      : 'Unknown validation errors';
    reasons.push(`Field validation failed: ${errList}`);
  }

  const noDuplicate = duplicateResult && duplicateResult.isDuplicate === false;
  if (noDuplicate) {
    reasons.push('No duplicate vendor found with the same tax registration number.');
  } else if (duplicateResult && duplicateResult.isDuplicate) {
    reasons.push(`Duplicate detected: a vendor with this tax registration number already exists (${duplicateResult.existingCompanyName || duplicateResult.existingVendorId}).`);
  }

  const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
  const presentDocs = docTypes.filter(dt => extractionResults && extractionResults[dt] !== null && extractionResults[dt] !== undefined);
  const allDocsPresent = presentDocs.length === 3;

  if (allDocsPresent) {
    reasons.push('All 3 required documents are present (company registration certificate, tax registration certificate, bank proof).');
  } else {
    const missingDocs = docTypes.filter(dt => !extractionResults || extractionResults[dt] === null || extractionResults[dt] === undefined);
    reasons.push(`Missing documents: ${missingDocs.join(', ')}. All 3 documents are required for auto-approval.`);
  }

  let allExtractedSuccessfully = true;
  const failedExtractions = [];
  for (const dt of presentDocs) {
    const exResult = extractionResults[dt];
    if (!exResult || !exResult.success) {
      allExtractedSuccessfully = false;
      failedExtractions.push(dt);
    }
  }

  if (presentDocs.length > 0) {
    if (allExtractedSuccessfully) {
      reasons.push('All uploaded documents were successfully parsed and text was extracted.');
    } else {
      reasons.push(`Text extraction failed for: ${failedExtractions.join(', ')}. These documents could not be cross-verified.`);
    }
  }

  const aiStatus = aiResult && aiResult.verificationStatus;
  const aiConfidence = aiResult && typeof aiResult.confidence === 'number' ? aiResult.confidence : 0;

  if (aiStatus === 'MATCHED') {
    reasons.push(`AI verification: data MATCHED across documents with ${aiConfidence}% confidence.`);
  } else if (aiStatus === 'MISMATCHED') {
    reasons.push(`AI verification: data MISMATCHED with ${aiConfidence}% confidence.`);
  } else if (aiStatus === 'UNCERTAIN') {
    reasons.push(`AI verification returned UNCERTAIN result with ${aiConfidence}% confidence. ${aiResult.explanation || ''}`);
  } else if (aiStatus === 'UNAVAILABLE') {
    reasons.push(`AI verification service was unavailable. ${aiResult.explanation || 'Manual review required.'}`);
  } else {
    reasons.push('AI verification was skipped or returned an unknown status.');
  }

  const isApproved =
    validationPassed &&
    noDuplicate &&
    allDocsPresent &&
    allExtractedSuccessfully &&
    aiStatus === 'MATCHED' &&
    aiConfidence >= 70;

  if (isApproved) {
    return {
      decision: 'APPROVED',
      reasons,
      explanation:
        'Vendor submission has been automatically approved. All required fields are valid, no duplicates were detected, all documents are present and parseable, and the AI verification confirmed the submitted data matches the documentation.'
    };
  }

  const isRejected =
    validationPassed &&
    aiStatus === 'MISMATCHED' &&
    aiConfidence >= 85 &&
    aiResult.mismatchedFields &&
    (aiResult.mismatchedFields.includes('companyName') || aiResult.mismatchedFields.includes('taxRegistrationNumber'));

  if (isRejected) {
    return {
      decision: 'REJECTED',
      reasons,
      explanation:
        'Vendor submission has been automatically rejected. The AI verification detected high-confidence mismatches in critical fields (company name or tax registration number) between the submitted information and the uploaded documents.'
    };
  }

  return {
    decision: 'PENDING',
    reasons,
    explanation:
      'Vendor submission requires manual review. One or more automated checks could not confirm approval or rejection — please review the workflow details for specific reasons.'
  };
}

/**
 * Upgraded multi-source deterministic decision engine for PS-2.
 * Evaluates independent external checks, cross-document checks, and fraud signals.
 * Never rejects solely on API unavailability and never auto-approves unconfigured/unverified providers.
 */
function makeOnboardingDecision({
  validationResult,
  extractionResults,
  gstResult,
  companyRegResult,
  bankResult,
  crossDocumentResult,
  fraudAnalysis
}) {
  const reasons = [];
  const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
  const presentDocs = docTypes.filter(dt => extractionResults?.[dt]);
  const missingDocs = docTypes.filter(dt => !extractionResults?.[dt]);
  const unreadableDocs = presentDocs.filter(dt => !extractionResults[dt].success);

  // Collect structured evidence
  if (!validationResult?.isValid) {
    reasons.push(`Field validation failed: ${(validationResult?.errors || []).join('; ')}`);
  } else {
    reasons.push('Form field validation passed.');
  }

  if (missingDocs.length > 0) {
    reasons.push(`Missing mandatory documents: ${missingDocs.join(', ')}.`);
  } else if (unreadableDocs.length > 0) {
    reasons.push(`Unreadable/corrupt PDF documents: ${unreadableDocs.join(', ')}.`);
  } else {
    reasons.push('All 3 mandatory documents uploaded and extracted.');
  }

  if (gstResult) reasons.push(`GST Verification [${gstResult.status}]: ${gstResult.explanation}`);
  if (companyRegResult) reasons.push(`Company Registration [${companyRegResult.status}]: ${companyRegResult.explanation}`);
  if (bankResult) reasons.push(`Bank Verification [${bankResult.status}]: ${bankResult.explanation}`);
  if (crossDocumentResult) reasons.push(`Cross-Document [${crossDocumentResult.status}]: ${crossDocumentResult.summary}`);

  if (fraudAnalysis?.flags?.length > 0) {
    for (const flag of fraudAnalysis.flags) {
      reasons.push(`Risk Flag (${flag.severity}): ${flag.message}`);
    }
  }

  // ── 1. REJECTED rules (confirmed invalid official identifiers or confirmed critical identity conflict) ──
  const confirmedInvalidReasons = [];
  if (gstResult?.status === 'FAILED' && gstResult?.confirmedInvalid) {
    confirmedInvalidReasons.push(gstResult.error || 'Invalid or non-existent GSTIN.');
  }
  if (companyRegResult?.status === 'FAILED' && companyRegResult?.confirmedInvalid) {
    confirmedInvalidReasons.push(companyRegResult.error || 'Invalid or inactive CIN/LLPIN.');
  }
  if (bankResult?.status === 'FAILED' && bankResult?.confirmedInvalid) {
    confirmedInvalidReasons.push(bankResult.error || 'Invalid bank account or IFSC.');
  }

  if (confirmedInvalidReasons.length > 0) {
    return {
      decision: 'REJECTED',
      manualReviewRequired: false,
      reasons,
      explanation: `Application automatically rejected: ${confirmedInvalidReasons.join(' ')}`
    };
  }

  // ── 2. APPROVED rules (strict: all documents + all required external checks VERIFIED + cross-doc pass + LOW risk) ──
  const gstApproved = gstResult?.status === 'VERIFIED' || gstResult?.status === 'NOT_APPLICABLE';
  const companyApproved = companyRegResult?.status === 'VERIFIED' || companyRegResult?.status === 'NOT_APPLICABLE';
  const bankApproved = bankResult?.status === 'VERIFIED';
  const crossDocApproved = crossDocumentResult?.status === 'VERIFIED';
  const noMissingOrUnreadable = missingDocs.length === 0 && unreadableDocs.length === 0;
  const lowRisk = !fraudAnalysis || fraudAnalysis.riskLevel === 'LOW';

  if (
    validationResult?.isValid &&
    noMissingOrUnreadable &&
    gstApproved &&
    companyApproved &&
    bankApproved &&
    crossDocApproved &&
    lowRisk
  ) {
    return {
      decision: 'APPROVED',
      manualReviewRequired: false,
      reasons,
      explanation:
        'Application approved. All mandatory documents were verified, external registry checks confirmed active registration and bank account ownership, and all cross-document checks passed with low risk.'
    };
  }

  // ── 3. PENDING / MANUAL REVIEW (everything else: unconfigured/unavailable APIs, missing docs, name mismatches, fraud warnings) ──
  const pendingBlockers = [];
  if (!validationResult?.isValid) pendingBlockers.push('form validation errors');
  if (missingDocs.length > 0) pendingBlockers.push(`missing document(s): ${missingDocs.join(', ')}`);
  if (unreadableDocs.length > 0) pendingBlockers.push(`unreadable PDF(s): ${unreadableDocs.join(', ')}`);
  if (gstResult?.providerUnavailable || companyRegResult?.providerUnavailable || bankResult?.providerUnavailable) {
    pendingBlockers.push('external verification API temporarily unavailable');
  } else if (!gstApproved || !companyApproved || !bankApproved) {
    pendingBlockers.push('incomplete or unverified external registration/bank checks');
  }
  if (!crossDocApproved) {
    pendingBlockers.push('cross-document discrepancies requiring review');
  }
  if (!lowRisk) {
    pendingBlockers.push(`${fraudAnalysis.riskLevel} risk anomaly/duplication flags`);
  }

  return {
    decision: 'PENDING',
    manualReviewRequired: true,
    reasons,
    explanation: `Application set to PENDING for manual review due to: ${pendingBlockers.join('; ')}.`
  };
}

module.exports = { makeDecision, makeOnboardingDecision };
