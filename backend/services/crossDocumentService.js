const {
  normalizeCompanyName,
  compareEntityNames,
  maskAccountNumber
} = require('./identifierValidationService');

/**
 * Cross-Document & External Source Consistency Engine.
 * Compares Form vs Company Registration Cert vs Tax Cert vs Bank Proof vs External Providers.
 */
function runCrossDocumentVerification({
  vendor,
  extractionResults,
  gstResult,
  companyRegResult,
  bankResult
}) {
  const checks = [];
  const criticalDiscrepancies = [];
  const ambiguousDiscrepancies = [];

  const companyDocFields = extractionResults?.companyRegistrationCert?.extractedFields || {};
  const taxDocFields = extractionResults?.taxRegistrationCert?.extractedFields || {};
  const bankDocFields = extractionResults?.bankProof?.extractedFields || {};

  const normalizedFormCompany = normalizeCompanyName(vendor.companyName);

  // 1. Company Name: Form vs Company Registration Certificate
  if (companyDocFields.companyName) {
    const cmp = compareEntityNames(vendor.companyName, companyDocFields.companyName);
    checks.push({
      checkName: 'Company Name: Form vs Registration Certificate',
      passed: cmp.isMatch,
      status: cmp.isMatch ? 'VERIFIED' : cmp.matchType === 'AMBIGUOUS_PARTIAL' ? 'MANUAL_REVIEW' : 'FAILED',
      formValue: vendor.companyName,
      docValue: companyDocFields.companyName,
      externalValue: companyRegResult?.details?.companyName || null,
      normalizedMatch: cmp.isMatch,
      explanation: cmp.explanation
    });
    if (!cmp.isMatch) {
      if (cmp.matchType === 'AMBIGUOUS_PARTIAL') {
        ambiguousDiscrepancies.push(`Registration cert name "${companyDocFields.companyName}" partially differs from "${vendor.companyName}".`);
      } else {
        criticalDiscrepancies.push(`Company registration certificate shows "${companyDocFields.companyName}", which conflicts with submitted "${vendor.companyName}".`);
      }
    }
  } else {
    checks.push({
      checkName: 'Company Name: Form vs Registration Certificate',
      passed: false,
      status: 'PENDING',
      formValue: vendor.companyName,
      docValue: null,
      externalValue: companyRegResult?.details?.companyName || null,
      normalizedMatch: false,
      explanation: 'Company name could not be extracted from Company Registration Certificate.'
    });
    ambiguousDiscrepancies.push('Company name could not be extracted from Company Registration Certificate.');
  }

  // 2. Company Name: Form vs GST Certificate & Official GST Legal Name
  if (taxDocFields.companyName) {
    const cmp = compareEntityNames(vendor.companyName, taxDocFields.companyName);
    checks.push({
      checkName: 'Company Name: Form vs Tax Certificate',
      passed: cmp.isMatch,
      status: cmp.isMatch ? 'VERIFIED' : 'FAILED',
      formValue: vendor.companyName,
      docValue: taxDocFields.companyName,
      externalValue: gstResult?.details?.legalName || null,
      normalizedMatch: cmp.isMatch,
      explanation: cmp.explanation
    });
    if (!cmp.isMatch) {
      criticalDiscrepancies.push(`Tax certificate legal name ("${taxDocFields.companyName}") differs from submitted company name ("${vendor.companyName}").`);
    }
  }

  if (gstResult?.details?.legalName) {
    const cmp = compareEntityNames(vendor.companyName, gstResult.details.legalName);
    const tradeCmp = gstResult.details.tradeName
      ? compareEntityNames(vendor.companyName, gstResult.details.tradeName)
      : { isMatch: false };
    const matched = cmp.isMatch || tradeCmp.isMatch;
    checks.push({
      checkName: 'Company Name vs Official GST Registry',
      passed: matched,
      status: matched ? 'VERIFIED' : 'FAILED',
      formValue: vendor.companyName,
      docValue: taxDocFields.companyName || null,
      externalValue: gstResult.details.legalName,
      normalizedMatch: matched,
      explanation: matched
        ? 'Submitted company name matches official GST legal/trade name.'
        : `Official GST legal name "${gstResult.details.legalName}" does not match "${vendor.companyName}".`
    });
    if (!matched) {
      criticalDiscrepancies.push(`Official GST legal name ("${gstResult.details.legalName}") conflicts with "${vendor.companyName}".`);
    }
  }

  // 3. GSTIN: Form vs Tax Certificate
  const formTaxId = String(vendor.taxRegistrationNumber || '').trim().toUpperCase();
  const docTaxId = String(taxDocFields.gstin || taxDocFields.taxNumber || '').trim().toUpperCase();
  if (docTaxId) {
    const matched = formTaxId === docTaxId;
    checks.push({
      checkName: 'Tax Registration Number: Form vs Tax Certificate',
      passed: matched,
      status: matched ? 'VERIFIED' : 'FAILED',
      formValue: formTaxId,
      docValue: docTaxId,
      externalValue: gstResult?.details?.gstin || null,
      normalizedMatch: matched,
      explanation: matched
        ? 'Tax registration number matches across form and uploaded certificate.'
        : `Uploaded certificate tax number ("${docTaxId}") differs from submitted "${formTaxId}".`
    });
    if (!matched) {
      criticalDiscrepancies.push(`Tax certificate shows "${docTaxId}", differing from submitted "${formTaxId}".`);
    }
  } else {
    checks.push({
      checkName: 'Tax Registration Number: Form vs Tax Certificate',
      passed: false,
      status: 'PENDING',
      formValue: formTaxId,
      docValue: null,
      externalValue: gstResult?.details?.gstin || null,
      normalizedMatch: false,
      explanation: 'Tax registration number could not be extracted from Tax Registration Certificate.'
    });
    ambiguousDiscrepancies.push('Tax registration number could not be extracted from Tax Certificate.');
  }

  // 4. CIN / LLPIN Consistency (if provided or extracted)
  const formCin = String(vendor.companyRegistrationNumber || '').trim().toUpperCase();
  const docCin = String(companyDocFields.cin || companyDocFields.llpin || '').trim().toUpperCase();
  if (formCin && docCin) {
    const matched = formCin === docCin;
    checks.push({
      checkName: 'Company Identifier (CIN/LLPIN): Form vs Certificate',
      passed: matched,
      status: matched ? 'VERIFIED' : 'FAILED',
      formValue: formCin,
      docValue: docCin,
      externalValue: companyRegResult?.details?.cin || null,
      normalizedMatch: matched,
      explanation: matched
        ? 'CIN/LLPIN matches across form and registration certificate.'
        : `Registration certificate identifier ("${docCin}") differs from submitted "${formCin}".`
    });
    if (!matched) {
      criticalDiscrepancies.push(`Certificate CIN/LLPIN ("${docCin}") differs from submitted "${formCin}".`);
    }
  }

  // 5. Bank Account Holder Name: Form & Bank Proof & Verified Penny-Drop vs Registered Company Name
  const holderVsCompany = compareEntityNames(vendor.bankAccountHolderName, vendor.companyName);
  const docHolder = bankDocFields.bankHolder || null;
  const externalBankHolder = bankResult?.details?.nameAtBank || null;

  const holderVsDoc = docHolder ? compareEntityNames(vendor.bankAccountHolderName, docHolder) : null;
  const companyVsDocHolder = docHolder ? compareEntityNames(vendor.companyName, docHolder) : null;
  const companyVsExternalHolder = externalBankHolder
    ? compareEntityNames(vendor.companyName, externalBankHolder)
    : null;

  const bankNameChecksPassed =
    holderVsCompany.isMatch &&
    (holderVsDoc ? holderVsDoc.isMatch : true) &&
    (companyVsDocHolder ? companyVsDocHolder.isMatch : true) &&
    (companyVsExternalHolder ? companyVsExternalHolder.isMatch : true);

  checks.push({
    checkName: 'Bank Account Holder vs Registered Business Name',
    passed: bankNameChecksPassed,
    status: bankNameChecksPassed ? 'VERIFIED' : 'MANUAL_REVIEW',
    formValue: vendor.bankAccountHolderName,
    docValue: docHolder,
    externalValue: externalBankHolder,
    normalizedMatch: bankNameChecksPassed,
    explanation: bankNameChecksPassed
      ? 'Bank account holder corresponds to the registered business name.'
      : `Bank account holder ("${externalBankHolder || vendor.bankAccountHolderName}") does not sufficiently match company name ("${vendor.companyName}").`
  });

  if (!bankNameChecksPassed) {
    ambiguousDiscrepancies.push(
      `Bank account holder ("${externalBankHolder || docHolder || vendor.bankAccountHolderName}") does not sufficiently match registered business name ("${vendor.companyName}").`
    );
  }

  // 6. Bank Account Number (Masked) & IFSC Consistency
  const maskedFormAcct = maskAccountNumber(vendor.accountNumber);
  const docAcct = bankDocFields.accountNumber || null;
  if (docAcct) {
    const cleanFormAcct = String(vendor.accountNumber || '').replace(/\s+/g, '');
    const cleanDocAcct = String(docAcct).replace(/\s+/g, '');
    const acctMatch = cleanFormAcct === cleanDocAcct;
    checks.push({
      checkName: 'Bank Account Number: Form vs Bank Proof',
      passed: acctMatch,
      status: acctMatch ? 'VERIFIED' : 'MANUAL_REVIEW',
      formValue: maskedFormAcct,
      docValue: maskAccountNumber(cleanDocAcct),
      externalValue: bankResult?.details?.accountStatus || null,
      normalizedMatch: acctMatch,
      explanation: acctMatch
        ? 'Account number matches bank proof document.'
        : `Account number on bank proof (${maskAccountNumber(cleanDocAcct)}) differs from submitted (${maskedFormAcct}).`
    });
    if (!acctMatch) {
      ambiguousDiscrepancies.push('Account number on bank proof differs from submitted account number.');
    }
  }

  const formIfsc = String(vendor.ifscCode || '').trim().toUpperCase();
  const docIfsc = String(bankDocFields.ifscCode || '').trim().toUpperCase();
  if (formIfsc && docIfsc) {
    const ifscMatch = formIfsc === docIfsc;
    checks.push({
      checkName: 'IFSC Code: Form vs Bank Proof',
      passed: ifscMatch,
      status: ifscMatch ? 'VERIFIED' : 'MANUAL_REVIEW',
      formValue: formIfsc,
      docValue: docIfsc,
      externalValue: bankResult?.details?.ifscDetails?.bank || null,
      normalizedMatch: ifscMatch,
      explanation: ifscMatch
        ? 'IFSC code matches bank proof.'
        : `IFSC on bank proof ("${docIfsc}") differs from submitted ("${formIfsc}").`
    });
    if (!ifscMatch) {
      ambiguousDiscrepancies.push(`IFSC on bank proof ("${docIfsc}") differs from submitted ("${formIfsc}").`);
    }
  }

  let status = 'VERIFIED';
  if (criticalDiscrepancies.length > 0) {
    status = 'FAILED';
  } else if (ambiguousDiscrepancies.length > 0) {
    status = 'MANUAL_REVIEW';
  } else if (checks.some(c => c.status === 'PENDING')) {
    status = 'PENDING';
  }

  const summary =
    status === 'VERIFIED'
      ? `All ${checks.length} cross-document consistency checks passed.`
      : [...criticalDiscrepancies, ...ambiguousDiscrepancies].join(' ');

  return {
    status,
    normalizedCompanyName: normalizedFormCompany,
    checks,
    criticalDiscrepancies,
    ambiguousDiscrepancies,
    summary
  };
}

module.exports = { runCrossDocumentVerification };
