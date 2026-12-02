const { generateExplainableCommunicationWithGemini } = require('./geminiService');

/**
 * Generates deterministic, evidence-backed follow-up messages and missing-item checklists
 * when Gemini is unavailable or as baseline fallback.
 */
function buildDeterministicCommunication({
  vendor,
  gstResult,
  companyRegResult,
  bankResult,
  crossDocumentResult,
  fraudAnalysis,
  decisionResult
}) {
  const actionItems = [];

  if (!vendor.documents?.companyRegistrationCert?.path) {
    actionItems.push('Upload a valid Company Registration Certificate (Certificate of Incorporation / LLP Agreement) in readable PDF format.');
  } else if (vendor.documents.companyRegistrationCert.extractionSuccess === false) {
    actionItems.push('Re-upload a text-readable Company Registration Certificate PDF (uploaded copy had insufficient readable text).');
  }

  if (!vendor.documents?.taxRegistrationCert?.path) {
    actionItems.push('Upload a valid Tax Registration Certificate (GST Certificate) in readable PDF format.');
  } else if (vendor.documents.taxRegistrationCert.extractionSuccess === false) {
    actionItems.push('Re-upload a text-readable Tax Registration Certificate PDF.');
  }

  if (!vendor.documents?.bankProof?.path) {
    actionItems.push('Upload a valid Bank Proof document (cancelled cheque, bank letter, or bank statement showing account holder, account number, and IFSC).');
  } else if (vendor.documents.bankProof.extractionSuccess === false) {
    actionItems.push('Re-upload a text-readable Bank Proof PDF.');
  }

  for (const d of (gstResult?.discrepancies || [])) actionItems.push(d);
  for (const d of (companyRegResult?.discrepancies || [])) actionItems.push(d);
  for (const d of (bankResult?.discrepancies || [])) actionItems.push(d);
  for (const d of (crossDocumentResult?.criticalDiscrepancies || [])) actionItems.push(d);
  for (const d of (crossDocumentResult?.ambiguousDiscrepancies || [])) actionItems.push(d);

  if (gstResult?.providerUnavailable || companyRegResult?.providerUnavailable || bankResult?.providerUnavailable) {
    actionItems.push('External verification service was temporarily unavailable during automated screening; our onboarding team will complete verification shortly.');
  }

  const uniqueItems = Array.from(new Set(actionItems));
  const appRef = vendor.applicationId || vendor._id;
  const contact = vendor.contactPerson || 'Vendor Partner';

  if (decisionResult.decision === 'APPROVED') {
    return {
      summaryExplanation: decisionResult.explanation,
      missingOrActionItems: [],
      followUpSubject: `VendorFlow AI: Application ${appRef} Approved (${vendor.companyName})`,
      followUpMessage: `Dear ${contact},\n\nYour vendor onboarding application (${appRef}) for ${vendor.companyName} has been verified and APPROVED.\n\nNo further action is required from your team.\n\nBest regards,\nVendor Procurement & Onboarding Team`,
      generatedBy: 'deterministic-template'
    };
  }

  const statusLabel = decisionResult.decision === 'REJECTED' ? 'REJECTED' : 'PENDING REVIEW';
  const issueLines = uniqueItems.length > 0
    ? uniqueItems.map((item, idx) => `${idx + 1}. ${item}`).join('\n')
    : `1. ${decisionResult.explanation}`;

  const closingLine =
    decisionResult.decision === 'REJECTED'
      ? 'If you believe this was due to an incorrect identifier or document, please submit corrected statutory documentation for re-evaluation.'
      : 'Please provide the requested documents or clarification so we can re-run verification and finalize your onboarding.';

  const followUpMessage = `Dear ${contact},

Thank you for submitting your vendor onboarding application (${appRef}) for ${vendor.companyName}.

Application Status: ${statusLabel}

Reason Summary:
${decisionResult.explanation}

Required Actions / Discrepancies Identified:
${issueLines}

${closingLine}

Best regards,
Vendor Procurement & Onboarding Team`;

  return {
    summaryExplanation: decisionResult.explanation,
    missingOrActionItems: uniqueItems,
    followUpSubject: `Action Required: Vendor Onboarding ${appRef} — ${vendor.companyName} (${decisionResult.decision})`,
    followUpMessage,
    generatedBy: 'deterministic-template'
  };
}

/**
 * Generates vendor explanation and follow-up draft, preferring Gemini when configured
 * and falling back cleanly to deterministic templates.
 */
async function generateVendorCommunication(context) {
  const aiDraft = await generateExplainableCommunicationWithGemini(context);
  if (aiDraft) {
    return aiDraft;
  }
  return buildDeterministicCommunication(context);
}

module.exports = {
  buildDeterministicCommunication,
  generateVendorCommunication
};
