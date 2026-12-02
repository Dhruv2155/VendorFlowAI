const fs = require('fs');
const path = require('path');
const { validateVendorData } = require('./services/validationService');
const { extractFromPDF } = require('./services/documentExtractionService');
const { makeDecision, makeOnboardingDecision } = require('./services/decisionEngineService');
const { verifyVendorWithGemini } = require('./services/geminiService');
const {
  validateGSTIN,
  validateCompanyIdentifier,
  validateIFSC,
  compareEntityNames,
  maskAccountNumber,
  hashAccountNumber
} = require('./services/identifierValidationService');
const {
  verifyGstRegistration,
  verifyCompanyRegistration,
  verifyBankAccountDetails
} = require('./services/providers/verificationProviderManager');
const { runCrossDocumentVerification } = require('./services/crossDocumentService');
const { buildDeterministicCommunication } = require('./services/communicationService');
const { lookupIfsc } = require('./services/providers/razorpayIfscProvider');
const cashfreeProvider = require('./services/providers/cashfreeProvider');
const sandboxProvider = require('./services/providers/sandboxProvider');

async function runTests() {
  console.log('=== RUNNING BACKEND UNIT & PS-2 PIPELINE VERIFICATION TESTS ===\n');
  let passed = 0;
  let failed = 0;

  function assert(condition, testName) {
    if (condition) {
      console.log(`✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${testName}`);
      failed++;
    }
  }

  // ─── 1. Validation Service Tests ───────────────────────────────────────────
  console.log('--- 1. Validation Service Tests ---');
  const validVendor = {
    companyName: 'TechNova Solutions Pvt Ltd',
    country: 'India',
    companyEmail: 'finance@technovasolutions.com',
    contactPerson: 'Priya Sharma',
    phoneNumber: '+91 98765 43210',
    companyRegistrationNumber: 'U72200MH2019PTC123456',
    taxRegistrationNumber: '27AABCT3518Q1ZW',
    taxRegistrationType: 'GST',
    bankAccountHolderName: 'TechNova Solutions Pvt Ltd',
    bankName: 'HDFC Bank',
    accountNumber: '50100234567890',
    ifscCode: 'HDFC0001234'
  };
  const valRes1 = validateVendorData(validVendor);
  assert(valRes1.isValid === true && valRes1.errors.length === 0, 'Valid vendor passes validation');

  const invalidVendor = { ...validVendor, companyEmail: 'invalid-email', phoneNumber: '123' };
  const valRes2 = validateVendorData(invalidVendor);
  assert(valRes2.isValid === false && valRes2.errors.length === 2, 'Invalid email and short phone caught');

  // ─── 2. Identifier & Normalization Tests ───────────────────────────────────
  console.log('\n--- 2. GSTIN Checksum, CIN/LLPIN, IFSC & Name Normalization ---');
  assert(validateGSTIN('27AABCT3518Q1ZW').isValid === true, 'Valid 15-char GSTIN passes format & Mod-36 checksum');
  assert(validateGSTIN('27AABCT3518Q1Z9').isValid === false && validateGSTIN('27AABCT3518Q1Z9').isValidChecksum === false, 'Bad GSTIN Mod-36 checksum caught');
  assert(validateGSTIN('GSTIN27AABCT3518Q1ZW').isValidFormat === false, 'Non-15-char GSTIN format caught');

  assert(validateCompanyIdentifier('U72200MH2019PTC123456').isValidFormat === true, 'Valid 21-char CIN passes');
  assert(validateCompanyIdentifier('AAB-1234').isValidFormat === true, 'Valid LLPIN passes');
  assert(validateCompanyIdentifier('INVALID123').isValidFormat === false, 'Malformed CIN/LLPIN caught');

  assert(validateIFSC('HDFC0001234').isValidFormat === true, 'Valid IFSC passes');
  assert(validateIFSC('HDFC1234').isValidFormat === false, 'Invalid IFSC caught');

  assert(
    compareEntityNames('TechNova Solutions Pvt Ltd', 'TechNova Solutions Private Limited').isMatch === true,
    'Normalizes Pvt Ltd vs Private Limited as a match'
  );
  assert(
    compareEntityNames('ABC Technologies Pvt Ltd', 'XYZ Technologies Pvt Ltd').isMatch === false,
    'Flags substantive legal mismatch (ABC vs XYZ) even with identical suffixes'
  );
  assert(maskAccountNumber('50100234567890') === '**********7890', 'Masks bank account number');
  assert(hashAccountNumber('50100234567890') === hashAccountNumber('50100234567890'), 'Consistent HMAC account hash');

  // ─── 3. Document Extraction & PDF Authenticity Tests ───────────────────────
  console.log('\n--- 3. Document Extraction & Authenticity Tests ---');
  const pdfCompany = path.join(__dirname, '../sample-documents/files/1_Valid_Company_Registration.pdf');
  const pdfTax = path.join(__dirname, '../sample-documents/files/1_Valid_Tax_Certificate.pdf');
  const pdfBank = path.join(__dirname, '../sample-documents/files/1_Valid_Bank_Proof.pdf');

  const extCompany = await extractFromPDF(pdfCompany);
  const extTax = await extractFromPDF(pdfTax);
  const extBank = await extractFromPDF(pdfBank);

  assert(extCompany.success === true && extCompany.sha256?.length === 64, 'Extracts company PDF and SHA-256 hash');
  assert(extCompany.extractedFields.cin === 'U72200MH2019PTC123456', 'Extracts 21-char CIN from company cert');
  assert(extTax.extractedFields.gstin === '27AABCT3518Q1ZW', 'Extracts 15-char GSTIN from tax cert');
  assert(extBank.extractedFields.ifscCode === 'HDFC0001234', 'Extracts IFSC from bank proof');
  assert(extCompany.authenticity?.authenticityVerified === false, 'Does not falsely claim PDF authenticity is cryptographically verified');

  const pdfUnreadable = path.join(__dirname, '../sample-documents/files/Unreadable_Minimal_Doc.pdf');
  const extUnreadable = await extractFromPDF(pdfUnreadable);
  assert(extUnreadable.success === false && extUnreadable.error.includes('insufficient'), 'Flags minimal/unreadable PDF');

  // Test corrupted PDF buffer
  const corruptPath = path.join(__dirname, 'uploads', '_temp_corrupt_test.pdf');
  fs.writeFileSync(corruptPath, 'NOT A REAL PDF FILE');
  const extCorrupt = await extractFromPDF(corruptPath);
  fs.unlinkSync(corruptPath);
  assert(extCorrupt.success === false && extCorrupt.authenticity?.validHeader === false, 'Flags corrupted non-PDF payload');

  // ─── 4. Live Public Razorpay IFSC Lookup & Provider Client Tests ───────────
  console.log('\n--- 4. Public IFSC & Provider Adapter Tests ---');
  const liveIfscValid = await lookupIfsc('HDFC0001234');
  if (!liveIfscValid.unavailable) {
    assert(liveIfscValid.valid === true && /HDFC/i.test(liveIfscValid.data?.bank), 'Live Razorpay IFSC lookup returns HDFC BANK details');
  } else {
    console.log('ℹ️  Skipping live Razorpay assertion (network unavailable):', liveIfscValid.error);
  }

  // Test HTTP-level Cashfree client retry + 401 auth failure handling with injected fetch
  process.env.CASHFREE_CLIENT_ID = 'cf_test_id';
  process.env.CASHFREE_CLIENT_SECRET = 'cf_test_secret';
  let retryCalls = 0;
  const retryFetch = async () => {
    retryCalls++;
    if (retryCalls === 1) {
      return { ok: false, status: 503, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"message":"Service Busy"}' };
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => JSON.stringify({
        valid: true,
        reference_id: 'CF-GST-101',
        legal_name_of_business: 'TechNova Solutions Private Limited',
        gst_in_status: 'Active'
      })
    };
  };
  const cfRetryRes = await cashfreeProvider.verifyGstin('27AABCT3518Q1ZW', { fetchImpl: retryFetch });
  assert(retryCalls === 2 && cfRetryRes.valid === true && cfRetryRes.referenceId === 'CF-GST-101', 'Cashfree client retries 503 once and parses GSTIN response');

  const authFailFetch = async () => ({
    ok: false,
    status: 401,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => '{"message":"Invalid credentials"}'
  });
  const cfAuthFail = await cashfreeProvider.verifyGstin('27AABCT3518Q1ZW', { fetchImpl: authFailFetch });
  assert(cfAuthFail.unavailable === true && cfAuthFail.authFailure === true, 'Cashfree 401 handled gracefully as authFailure/unavailable');

  // Clean up test credentials from env before unconfigured check
  delete process.env.CASHFREE_CLIENT_ID;
  delete process.env.CASHFREE_CLIENT_SECRET;
  sandboxProvider.resetTokenCache();

  // ─── 5. Unconfigured Provider Behavior (Never Fake VERIFIED!) ─────────────
  console.log('\n--- 5. Unconfigured Provider Safety Tests ---');
  const unconfGst = await verifyGstRegistration({
    taxRegistrationNumber: '27AABCT3518Q1ZW',
    taxRegistrationType: 'GST',
    formCompanyName: validVendor.companyName,
    docGstin: '27AABCT3518Q1ZW',
    docCompanyName: 'TechNova Solutions Private Limited',
    hasTaxDoc: true
  });
  assert(unconfGst.status === 'PENDING' && unconfGst.fourLayerDistinction.verifiedAgainstExternalSource === false, 'Valid-format GSTIN without configured provider returns PENDING, never VERIFIED');

  // ─── 6. Four Primary PS-2 Case Study Scenarios (Centralized Pipeline) ──────
  console.log('\n--- 6. PS-2 Primary Scenarios & Edge Cases ---');

  const stubbedIfscOk = async () => ({
    configured: true,
    provider: 'razorpay-ifsc',
    valid: true,
    data: { ifsc: 'HDFC0001234', bank: 'HDFC BANK', branch: 'Andheri West' }
  });

  // Scenario 1: Successful Vendor Onboarding -> APPROVED
  const happyProvider = {
    name: 'cashfree',
    impl: {
      verifyGstin: async () => ({
        configured: true, provider: 'cashfree', valid: true, referenceId: 'REF-GST-1',
        details: { gstin: '27AABCT3518Q1ZW', legalName: 'TechNova Solutions Private Limited', status: 'Active' }
      }),
      verifyCin: async () => ({
        configured: true, provider: 'cashfree', valid: true, referenceId: 'REF-CIN-1',
        details: { cin: 'U72200MH2019PTC123456', companyName: 'TechNova Solutions Private Limited', companyStatus: 'Active' }
      }),
      verifyBankAccount: async () => ({
        configured: true, provider: 'cashfree', valid: true, referenceId: 'REF-BNK-1',
        details: { accountStatus: 'VALID', nameAtBank: 'TECHNOVA SOLUTIONS PRIVATE LIMITED', utr: 'UTR123' }
      })
    }
  };

  const s1Gst = await verifyGstRegistration({
    taxRegistrationNumber: validVendor.taxRegistrationNumber,
    taxRegistrationType: 'GST',
    formCompanyName: validVendor.companyName,
    docGstin: extTax.extractedFields.gstin,
    docCompanyName: extTax.extractedFields.companyName,
    hasTaxDoc: true
  }, { verificationProvider: happyProvider });

  const s1Cin = await verifyCompanyRegistration({
    companyRegistrationNumber: validVendor.companyRegistrationNumber,
    formCompanyName: validVendor.companyName,
    docCin: extCompany.extractedFields.cin,
    docCompanyName: extCompany.extractedFields.companyName,
    hasCompanyDoc: true
  }, { verificationProvider: happyProvider });

  const s1Bank = await verifyBankAccountDetails({
    country: 'India',
    accountNumber: validVendor.accountNumber,
    ifscCode: validVendor.ifscCode,
    bankName: validVendor.bankName,
    accountHolderName: validVendor.bankAccountHolderName,
    registeredCompanyName: validVendor.companyName,
    docIfsc: extBank.extractedFields.ifscCode,
    docAccountNumber: extBank.extractedFields.accountNumber,
    docAccountHolder: extBank.extractedFields.bankHolder,
    hasBankDoc: true
  }, { verificationProvider: happyProvider, lookupIfsc: stubbedIfscOk });

  const s1Cross = runCrossDocumentVerification({
    vendor: validVendor,
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s1Gst,
    companyRegResult: s1Cin,
    bankResult: s1Bank
  });

  const s1Decision = makeOnboardingDecision({
    validationResult: valRes1,
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s1Gst,
    companyRegResult: s1Cin,
    bankResult: s1Bank,
    crossDocumentResult: s1Cross,
    fraudAnalysis: { riskLevel: 'LOW', flags: [] }
  });
  assert(s1Decision.decision === 'APPROVED', 'Scenario 1: All verified + normalized name match -> APPROVED');

  // Scenario 2: Valid-looking GSTIN that does NOT exist in official source -> REJECTED
  const invalidGstProvider = {
    name: 'cashfree',
    impl: {
      ...happyProvider.impl,
      verifyGstin: async () => ({
        configured: true, provider: 'cashfree', valid: false, confirmedInvalid: true, referenceId: 'REF-GST-BAD',
        details: { gstin: '27AABCT3518Q1ZW', status: 'INVALID' },
        error: 'GSTIN does not exist in GSTN records'
      })
    }
  };
  const s2Gst = await verifyGstRegistration({
    taxRegistrationNumber: '27AABCT3518Q1ZW',
    taxRegistrationType: 'GST',
    formCompanyName: validVendor.companyName,
    docGstin: '27AABCT3518Q1ZW',
    docCompanyName: 'TechNova Solutions Private Limited',
    hasTaxDoc: true
  }, { verificationProvider: invalidGstProvider });
  const s2Decision = makeOnboardingDecision({
    validationResult: valRes1,
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s2Gst,
    companyRegResult: s1Cin,
    bankResult: s1Bank,
    crossDocumentResult: s1Cross,
    fraudAnalysis: { riskLevel: 'HIGH', flags: [{ severity: 'HIGH', message: 'Invalid GSTIN' }] }
  });
  assert(s2Gst.status === 'FAILED' && s2Decision.decision === 'REJECTED', 'Scenario 2: Valid-format GSTIN confirmed non-existent -> REJECTED');

  // Scenario 3: Bank Account Name Mismatch -> PENDING (MANUAL_REVIEW)
  const bankMismatchProvider = {
    name: 'cashfree',
    impl: {
      ...happyProvider.impl,
      verifyBankAccount: async () => ({
        configured: true, provider: 'cashfree', valid: true, referenceId: 'REF-BNK-MISMATCH',
        details: { accountStatus: 'VALID', nameAtBank: 'XYZ ENTERPRISES', utr: 'UTR999' }
      })
    }
  };
  const s3Bank = await verifyBankAccountDetails({
    country: 'India',
    accountNumber: validVendor.accountNumber,
    ifscCode: validVendor.ifscCode,
    bankName: validVendor.bankName,
    accountHolderName: 'XYZ Enterprises',
    registeredCompanyName: validVendor.companyName,
    docIfsc: extBank.extractedFields.ifscCode,
    docAccountNumber: extBank.extractedFields.accountNumber,
    docAccountHolder: 'XYZ Enterprises',
    hasBankDoc: true
  }, { verificationProvider: bankMismatchProvider, lookupIfsc: stubbedIfscOk });
  const s3Cross = runCrossDocumentVerification({
    vendor: { ...validVendor, bankAccountHolderName: 'XYZ Enterprises' },
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s1Gst,
    companyRegResult: s1Cin,
    bankResult: s3Bank
  });
  const s3Decision = makeOnboardingDecision({
    validationResult: valRes1,
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s1Gst,
    companyRegResult: s1Cin,
    bankResult: s3Bank,
    crossDocumentResult: s3Cross,
    fraudAnalysis: { riskLevel: 'LOW', flags: [] }
  });
  assert(s3Bank.status === 'MANUAL_REVIEW' && s3Decision.decision === 'PENDING', 'Scenario 3: Bank account holder mismatch -> PENDING (MANUAL_REVIEW)');

  // Scenario 4: External Verification API Unavailable -> PENDING (never REJECTED, never APPROVED)
  const outageProvider = {
    name: 'cashfree',
    impl: {
      ...happyProvider.impl,
      verifyGstin: async () => ({
        configured: true, provider: 'cashfree', unavailable: true, error: 'Request timed out after 10000ms'
      })
    }
  };
  const s4Gst = await verifyGstRegistration({
    taxRegistrationNumber: '27AABCT3518Q1ZW',
    taxRegistrationType: 'GST',
    formCompanyName: validVendor.companyName,
    docGstin: '27AABCT3518Q1ZW',
    docCompanyName: 'TechNova Solutions Private Limited',
    hasTaxDoc: true
  }, { verificationProvider: outageProvider });
  const s4Decision = makeOnboardingDecision({
    validationResult: valRes1,
    extractionResults: { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    gstResult: s4Gst,
    companyRegResult: s1Cin,
    bankResult: s1Bank,
    crossDocumentResult: s1Cross,
    fraudAnalysis: { riskLevel: 'LOW', flags: [] }
  });
  assert(s4Gst.status === 'PENDING' && s4Decision.decision === 'PENDING' && s4Decision.manualReviewRequired === true, 'Scenario 4: External verification API outage -> PENDING (never rejected or auto-approved)');

  // Communication fallback test
  const comm = buildDeterministicCommunication({
    vendor: { ...validVendor, applicationId: 'VF-2026-TEST', documents: { companyRegistrationCert: { path: 'a' }, taxRegistrationCert: { path: 'b' }, bankProof: null } },
    gstResult: s1Gst,
    companyRegResult: s1Cin,
    bankResult: s3Bank,
    crossDocumentResult: s3Cross,
    fraudAnalysis: { flags: [] },
    decisionResult: s3Decision
  });
  assert(comm.followUpMessage.includes('Bank Proof') && comm.followUpSubject.includes('VF-2026-TEST'), 'Generates actionable follow-up message with missing docs & discrepancies');

  // Legacy unit tests compatibility check
  const legacyHappy = makeDecision(
    { isValid: true, errors: [] },
    { isDuplicate: false },
    { companyRegistrationCert: extCompany, taxRegistrationCert: extTax, bankProof: extBank },
    { verificationStatus: 'MATCHED', confidence: 90, matchedFields: ['companyName'], mismatchedFields: [], issues: [] }
  );
  assert(legacyHappy.decision === 'APPROVED', 'Legacy makeDecision remains backward compatible');

  delete process.env.GEMINI_API_KEY;
  const aiFallback = await verifyVendorWithGemini(validVendor, { companyRegistrationCert: extCompany });
  assert(aiFallback.verificationStatus === 'UNAVAILABLE', 'Gemini service falls back gracefully when API key is unset');

  console.log(`\n===========================================`);
  console.log(`TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`===========================================\n`);

  if (failed > 0) process.exit(1);
}

runTests().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
