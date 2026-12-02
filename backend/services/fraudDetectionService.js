const Vendor = require('../models/Vendor');
const { hashAccountNumber, maskAccountNumber } = require('./identifierValidationService');

/**
 * Fraud, duplicate-upload, reused-identifier, and PDF anomaly detection engine.
 */
async function runFraudAndAnomalyChecks({
  vendor,
  extractionResults,
  gstResult,
  companyRegResult,
  bankResult
}) {
  const flags = [];
  const duplicateDocumentHashes = [];
  const reusedIdentifiers = [];
  let duplicateVendorRef = null;

  const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];

  // 1. Missing or unreadable documents
  for (const dt of docTypes) {
    const doc = vendor.documents?.[dt];
    const ext = extractionResults?.[dt];
    if (!doc || !doc.path) {
      flags.push({
        code: 'MISSING_DOCUMENT',
        severity: 'MEDIUM',
        field: dt,
        message: `Mandatory document "${dt}" is missing.`
      });
    } else if (!ext || !ext.success) {
      flags.push({
        code: 'UNREADABLE_OR_CORRUPT_PDF',
        severity: 'MEDIUM',
        field: dt,
        message: `Document "${dt}" could not be extracted cleanly: ${ext?.error || 'unknown extraction error'}.`
      });
    }
  }

  // 2. PDF Structural / Metadata / Editing Anomalies
  for (const dt of docTypes) {
    const ext = extractionResults?.[dt];
    const auth = ext?.authenticity;
    if (auth && Array.isArray(auth.anomalies) && auth.anomalies.length > 0) {
      for (const anomaly of auth.anomalies) {
        flags.push({
          code: 'PDF_ANOMALY',
          severity: 'MEDIUM',
          field: dt,
          message: `${dt}: ${anomaly}`
        });
      }
    }
  }

  // 3. Duplicate Document Upload (SHA-256 across different vendors, or same file uploaded twice in one application)
  const currentHashes = [];
  for (const dt of docTypes) {
    const sha256 = extractionResults?.[dt]?.sha256 || vendor.documents?.[dt]?.sha256;
    if (!sha256) continue;

    if (currentHashes.includes(sha256)) {
      duplicateDocumentHashes.push(sha256);
      flags.push({
        code: 'DUPLICATE_DOCUMENT_WITHIN_SUBMISSION',
        severity: 'MEDIUM',
        field: dt,
        message: `Identical PDF file (SHA-256 ${sha256.slice(0, 12)}...) was uploaded across multiple document slots.`
      });
    }
    currentHashes.push(sha256);

    try {
      const existingDocMatch = await Vendor.findOne({
        _id: { $ne: vendor._id },
        $or: [
          { 'documents.companyRegistrationCert.sha256': sha256 },
          { 'documents.taxRegistrationCert.sha256': sha256 },
          { 'documents.bankProof.sha256': sha256 }
        ]
      }).select('_id applicationId companyName').lean();

      if (existingDocMatch) {
        duplicateDocumentHashes.push(sha256);
        duplicateVendorRef = duplicateVendorRef || existingDocMatch;
        flags.push({
          code: 'DUPLICATE_PDF_ACROSS_VENDORS',
          severity: 'HIGH',
          field: dt,
          message: `Uploaded ${dt} matches an existing PDF from "${existingDocMatch.companyName}" (${existingDocMatch.applicationId || existingDocMatch._id}).`
        });
      }
    } catch (err) {
      console.warn('Duplicate PDF hash lookup error:', err.message);
    }
  }

  // 4. Reused Tax Registration Identifier (GSTIN / Tax ID) across applications
  const taxId = String(vendor.taxRegistrationNumber || '').trim().toUpperCase();
  if (taxId) {
    try {
      const existingTaxMatch = await Vendor.findOne({
        _id: { $ne: vendor._id },
        taxRegistrationNumber: taxId
      }).select('_id applicationId companyName status').lean();

      if (existingTaxMatch) {
        reusedIdentifiers.push(`taxRegistrationNumber:${taxId}`);
        duplicateVendorRef = duplicateVendorRef || existingTaxMatch;
        flags.push({
          code: 'REUSED_TAX_IDENTIFIER',
          severity: 'MEDIUM',
          field: 'taxRegistrationNumber',
          message: `Tax registration number "${taxId}" is already associated with "${existingTaxMatch.companyName}" (${existingTaxMatch.status}).`
        });
      }
    } catch (err) {
      console.warn('Duplicate tax ID lookup error:', err.message);
    }
  }

  // 5. Reused CIN / LLPIN across applications
  const cinId = String(
    vendor.companyRegistrationNumber ||
    extractionResults?.companyRegistrationCert?.extractedFields?.cin ||
    extractionResults?.companyRegistrationCert?.extractedFields?.llpin ||
    ''
  ).trim().toUpperCase();

  if (cinId) {
    try {
      const existingCinMatch = await Vendor.findOne({
        _id: { $ne: vendor._id },
        $or: [
          { companyRegistrationNumber: cinId },
          { 'documents.companyRegistrationCert.extractedFields.cin': cinId },
          { 'documents.companyRegistrationCert.extractedFields.llpin': cinId }
        ]
      }).select('_id applicationId companyName').lean();

      if (existingCinMatch) {
        reusedIdentifiers.push(`companyRegistrationNumber:${cinId}`);
        duplicateVendorRef = duplicateVendorRef || existingCinMatch;
        flags.push({
          code: 'REUSED_COMPANY_IDENTIFIER',
          severity: 'MEDIUM',
          field: 'companyRegistrationNumber',
          message: `Company identifier "${cinId}" is already registered under "${existingCinMatch.companyName}".`
        });
      }
    } catch (err) {
      console.warn('Duplicate CIN lookup error:', err.message);
    }
  }

  // 6. Reused Bank Account across different vendor applications (using secure hash)
  const acctHash = vendor.accountNumberHash || hashAccountNumber(vendor.accountNumber);
  if (acctHash) {
    try {
      const existingBankMatch = await Vendor.findOne({
        _id: { $ne: vendor._id },
        accountNumberHash: acctHash
      }).select('_id applicationId companyName').lean();

      if (existingBankMatch) {
        const masked = maskAccountNumber(vendor.accountNumber);
        reusedIdentifiers.push(`bankAccount:${masked}`);
        flags.push({
          code: 'REUSED_BANK_ACCOUNT',
          severity: 'HIGH',
          field: 'accountNumber',
          message: `Bank account ${masked} is already used by another vendor application ("${existingBankMatch.companyName}").`
        });
      }
    } catch (err) {
      console.warn('Duplicate bank account lookup error:', err.message);
    }
  }

  // 7. Confirmed invalid external identifiers
  if (gstResult?.confirmedInvalid) {
    flags.push({
      code: 'INVALID_OR_NONEXISTENT_GSTIN',
      severity: 'HIGH',
      field: 'taxRegistrationNumber',
      message: gstResult.error || 'GSTIN failed official verification or checksum validation.'
    });
  }
  if (companyRegResult?.confirmedInvalid) {
    flags.push({
      code: 'INVALID_COMPANY_REGISTRATION',
      severity: 'HIGH',
      field: 'companyRegistrationNumber',
      message: companyRegResult.error || 'CIN/LLPIN failed MCA validation.'
    });
  }
  if (bankResult?.confirmedInvalid) {
    flags.push({
      code: 'INVALID_BANK_ACCOUNT_OR_IFSC',
      severity: 'HIGH',
      field: 'bankAccount',
      message: bankResult.error || 'Bank account or IFSC failed official validation.'
    });
  }

  let riskLevel = 'LOW';
  if (flags.some(f => f.severity === 'HIGH')) {
    riskLevel = 'HIGH';
  } else if (flags.some(f => f.severity === 'MEDIUM')) {
    riskLevel = 'MEDIUM';
  }

  return {
    riskLevel,
    flags,
    duplicateDocumentHashes: Array.from(new Set(duplicateDocumentHashes)),
    reusedIdentifiers: Array.from(new Set(reusedIdentifiers)),
    duplicateVendorRef
  };
}

module.exports = { runFraudAndAnomalyChecks };
