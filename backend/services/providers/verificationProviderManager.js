const cashfreeProvider = require('./cashfreeProvider');
const sandboxProvider = require('./sandboxProvider');
const razorpayIfscProvider = require('./razorpayIfscProvider');
const {
  validateGSTIN,
  validateCompanyIdentifier,
  validateIFSC,
  compareEntityNames,
  maskAccountNumber
} = require('../identifierValidationService');

/**
 * Resolves the active paid/authorized verification provider based on env config
 * or injected overrides (used in automated test suites).
 */
function selectActiveProvider(customProviders) {
  if (customProviders?.verificationProvider) {
    return customProviders.verificationProvider;
  }

  const preference = (process.env.VERIFICATION_PROVIDER || 'auto').toLowerCase();
  const sandboxCfg = sandboxProvider.getConfig();
  const cashfreeCfg = cashfreeProvider.getConfig();

  if (preference === 'sandbox' && sandboxCfg.configured) {
    return { name: 'sandbox', impl: sandboxProvider };
  }
  if (preference === 'cashfree' && cashfreeCfg.configured) {
    return { name: 'cashfree', impl: cashfreeProvider };
  }
  if (preference === 'auto') {
    if (cashfreeCfg.configured) return { name: 'cashfree', impl: cashfreeProvider };
    if (sandboxCfg.configured) return { name: 'sandbox', impl: sandboxProvider };
  }

  return { name: 'unconfigured', impl: null };
}

/**
 * Returns non-secret provider availability metadata for UI & diagnostics.
 */
function getProviderStatus() {
  const sandboxCfg = sandboxProvider.getConfig();
  const cashfreeCfg = cashfreeProvider.getConfig();
  const active = selectActiveProvider();
  const geminiKey = process.env.GEMINI_API_KEY || '';
  const geminiConfigured = Boolean(geminiKey && geminiKey !== 'your_gemini_api_key_here');

  return {
    activeProvider: active.name,
    gstinConfigured: active.name !== 'unconfigured',
    mcaConfigured: active.name !== 'unconfigured',
    bankAccountConfigured: active.name !== 'unconfigured',
    ifscPublicAvailable: true,
    ifscProvider: 'razorpay-ifsc',
    geminiConfigured,
    providers: {
      cashfree: { configured: cashfreeCfg.configured, env: cashfreeCfg.env },
      sandbox: { configured: sandboxCfg.configured },
      razorpayIfsc: { configured: true, public: true }
    }
  };
}

/**
 * Independent GST Verification workflow.
 * Never treats a valid-looking format alone as VERIFIED without an external provider confirmation.
 */
async function verifyGstRegistration({
  taxRegistrationNumber,
  taxRegistrationType,
  formCompanyName,
  docGstin,
  docCompanyName,
  hasTaxDoc
}, customProviders = null) {
  const gstin = String(taxRegistrationNumber || docGstin || '').trim().toUpperCase();
  const isGstType = !taxRegistrationType || String(taxRegistrationType).toUpperCase() === 'GST';

  if (!isGstType) {
    return {
      status: 'NOT_APPLICABLE',
      provider: 'none',
      providerConfigured: false,
      referenceId: null,
      verifiedAt: new Date(),
      details: { taxRegistrationType, taxRegistrationNumber: gstin },
      discrepancies: [],
      error: null,
      explanation: `GST verification not applicable for tax registration type "${taxRegistrationType}".`,
      fourLayerDistinction: {
        extractedFromDocument: Boolean(docGstin),
        matchedForm: docGstin ? docGstin === gstin : null,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const formatCheck = validateGSTIN(gstin);
  const extractedFromDocument = Boolean(docGstin);
  const matchedForm = extractedFromDocument ? docGstin.toUpperCase() === gstin : null;

  if (!formatCheck.isValid) {
    return {
      status: 'FAILED',
      provider: 'local-gstin-checksum',
      providerConfigured: true,
      referenceId: null,
      verifiedAt: new Date(),
      details: {
        gstin,
        isValidFormat: formatCheck.isValidFormat,
        isValidChecksum: formatCheck.isValidChecksum
      },
      discrepancies: formatCheck.errors,
      error: formatCheck.message,
      confirmedInvalid: true,
      explanation: `GSTIN "${gstin}" failed structural or Mod-36 checksum validation: ${formatCheck.errors.join(' ')}`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const selected = selectActiveProvider(customProviders);
  if (!selected.impl) {
    return {
      status: 'PENDING',
      provider: 'unconfigured',
      providerConfigured: false,
      referenceId: null,
      verifiedAt: null,
      details: {
        gstin,
        formatAndChecksumValid: true,
        stateCode: formatCheck.stateCode,
        pan: formatCheck.pan,
        note: 'Format & Mod-36 checksum valid, but external GSTIN verification credentials are not configured.'
      },
      discrepancies: hasTaxDoc ? [] : ['Tax registration certificate missing'],
      error: 'External GST verification provider is not configured (missing SANDBOX_* or CASHFREE_* credentials).',
      explanation:
        'GSTIN format and Mod-36 checksum are valid, but official GSTN existence/status could not be verified because no external verification provider is configured. Requires configuration or manual verification.',
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const apiRes = await selected.impl.verifyGstin(gstin);

  if (apiRes.unavailable) {
    return {
      status: 'PENDING',
      provider: apiRes.provider || selected.name,
      providerConfigured: true,
      referenceId: null,
      verifiedAt: null,
      details: { gstin, formatAndChecksumValid: true, authFailure: Boolean(apiRes.authFailure) },
      discrepancies: [],
      error: apiRes.error,
      providerUnavailable: true,
      explanation: `External GSTIN verification temporarily unavailable (${apiRes.error}). Routed to manual review; not rejected or auto-approved.`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  if (apiRes.confirmedInvalid || !apiRes.valid) {
    return {
      status: 'FAILED',
      provider: apiRes.provider || selected.name,
      providerConfigured: true,
      referenceId: apiRes.referenceId || null,
      verifiedAt: new Date(),
      details: apiRes.details || { gstin },
      discrepancies: [apiRes.error || 'GSTIN is invalid or inactive in official GST records.'],
      error: apiRes.error || 'GSTIN invalid or inactive',
      confirmedInvalid: true,
      explanation: `Official GST verification confirmed "${gstin}" is invalid or inactive: ${apiRes.error}`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: true,
        documentAuthenticityVerified: false
      }
    };
  }

  // Official GSTIN is Active — compare official legal name vs submitted company name & cert name
  const discrepancies = [];
  const officialLegalName = apiRes.details?.legalName || '';
  const officialTradeName = apiRes.details?.tradeName || '';

  if (officialLegalName && formCompanyName) {
    const legalCmp = compareEntityNames(formCompanyName, officialLegalName);
    const tradeCmp = officialTradeName ? compareEntityNames(formCompanyName, officialTradeName) : { isMatch: false };
    if (!legalCmp.isMatch && !tradeCmp.isMatch) {
      discrepancies.push(
        `Official GST legal name ("${officialLegalName}") does not match submitted company name ("${formCompanyName}").`
      );
    }
  }

  if (docGstin && docGstin.toUpperCase() !== gstin) {
    discrepancies.push(`GSTIN on uploaded certificate ("${docGstin}") differs from submitted GSTIN ("${gstin}").`);
  }

  if (officialLegalName && docCompanyName) {
    const docCmp = compareEntityNames(docCompanyName, officialLegalName);
    if (!docCmp.isMatch) {
      discrepancies.push(
        `Company name on uploaded GST certificate ("${docCompanyName}") does not match official GST legal name ("${officialLegalName}").`
      );
    }
  }

  const hasCriticalNameConflict = discrepancies.some(d => d.includes('Official GST legal name'));

  return {
    status: discrepancies.length === 0 ? 'VERIFIED' : hasCriticalNameConflict ? 'FAILED' : 'MANUAL_REVIEW',
    provider: apiRes.provider || selected.name,
    providerConfigured: true,
    referenceId: apiRes.referenceId || null,
    verifiedAt: new Date(),
    details: {
      ...apiRes.details,
      formatAndChecksumValid: true
    },
    discrepancies,
    confirmedInvalid: hasCriticalNameConflict,
    error: discrepancies.length > 0 ? discrepancies.join(' ') : null,
    explanation:
      discrepancies.length === 0
        ? `GSTIN "${gstin}" verified as Active under "${officialLegalName || formCompanyName}" via ${apiRes.provider || selected.name}.`
        : `GSTIN exists, but discrepancies were detected: ${discrepancies.join(' ')}`,
    fourLayerDistinction: {
      extractedFromDocument,
      matchedForm,
      verifiedAgainstExternalSource: true,
      documentAuthenticityVerified: false
    }
  };
}

/**
 * Independent Company Registration (MCA CIN / LLPIN) verification workflow.
 */
async function verifyCompanyRegistration({
  companyRegistrationNumber,
  formCompanyName,
  docCin,
  docLlpin,
  docCompanyName,
  hasCompanyDoc
}, customProviders = null) {
  const identifier = String(companyRegistrationNumber || docCin || docLlpin || '').trim().toUpperCase();
  const extractedFromDocument = Boolean(docCin || docLlpin || docCompanyName);
  const docId = (docCin || docLlpin || '').toUpperCase();
  const matchedForm = docId && identifier ? docId === identifier : null;

  if (!identifier) {
    return {
      status: hasCompanyDoc ? 'MANUAL_REVIEW' : 'PENDING',
      provider: 'local-mca-parser',
      providerConfigured: false,
      referenceId: null,
      verifiedAt: null,
      details: { identifier: null },
      discrepancies: ['No CIN or LLPIN found in submission or uploaded registration certificate.'],
      error: 'Company registration identifier (CIN/LLPIN) missing.',
      explanation:
        'Could not locate a 21-character CIN or 7-character LLPIN in the application or uploaded certificate; manual MCA verification required.',
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm: null,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const formatCheck = validateCompanyIdentifier(identifier);
  if (!formatCheck.isValidFormat) {
    return {
      status: 'FAILED',
      provider: 'local-mca-validator',
      providerConfigured: true,
      referenceId: null,
      verifiedAt: new Date(),
      details: { identifier, type: formatCheck.type },
      discrepancies: [formatCheck.message],
      error: formatCheck.message,
      confirmedInvalid: true,
      explanation: `Company registration identifier "${identifier}" is malformed: ${formatCheck.message}`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const selected = selectActiveProvider(customProviders);
  if (!selected.impl) {
    return {
      status: 'PENDING',
      provider: 'unconfigured',
      providerConfigured: false,
      referenceId: null,
      verifiedAt: null,
      details: {
        identifier,
        identifierType: formatCheck.type,
        parsedDetails: formatCheck.details,
        note: 'CIN/LLPIN format is valid, but live MCA API credentials are not configured.'
      },
      discrepancies: [],
      error: 'External MCA verification provider is not configured.',
      explanation:
        `${formatCheck.type} "${identifier}" has a valid format, but official MCA status cannot be confirmed without configured provider credentials.`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const apiRes = await selected.impl.verifyCin(identifier);

  if (apiRes.unavailable) {
    return {
      status: 'PENDING',
      provider: apiRes.provider || selected.name,
      providerConfigured: true,
      referenceId: null,
      verifiedAt: null,
      details: { identifier, identifierType: formatCheck.type, authFailure: Boolean(apiRes.authFailure) },
      discrepancies: [],
      error: apiRes.error,
      providerUnavailable: true,
      explanation: `External MCA verification temporarily unavailable (${apiRes.error}). Routed to manual review.`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  if (apiRes.confirmedInvalid || !apiRes.valid) {
    return {
      status: 'FAILED',
      provider: apiRes.provider || selected.name,
      providerConfigured: true,
      referenceId: apiRes.referenceId || null,
      verifiedAt: new Date(),
      details: apiRes.details || { identifier },
      discrepancies: [apiRes.error || 'CIN/LLPIN invalid or company is not Active in MCA records.'],
      error: apiRes.error || 'CIN invalid or inactive',
      confirmedInvalid: true,
      explanation: `Official MCA lookup confirmed "${identifier}" is invalid or inactive: ${apiRes.error}`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: true,
        documentAuthenticityVerified: false
      }
    };
  }

  const discrepancies = [];
  const officialName = apiRes.details?.companyName || '';
  if (officialName && formCompanyName) {
    const cmp = compareEntityNames(formCompanyName, officialName);
    if (!cmp.isMatch) {
      discrepancies.push(`Official MCA company name ("${officialName}") does not match submitted name ("${formCompanyName}").`);
    }
  }
  if (officialName && docCompanyName) {
    const docCmp = compareEntityNames(docCompanyName, officialName);
    if (!docCmp.isMatch) {
      discrepancies.push(`Certificate company name ("${docCompanyName}") does not match official MCA company name ("${officialName}").`);
    }
  }
  if (docId && docId !== identifier) {
    discrepancies.push(`Certificate identifier ("${docId}") differs from submitted identifier ("${identifier}").`);
  }

  const hasCriticalConflict = discrepancies.some(d => d.includes('Official MCA company name'));

  return {
    status: discrepancies.length === 0 ? 'VERIFIED' : hasCriticalConflict ? 'FAILED' : 'MANUAL_REVIEW',
    provider: apiRes.provider || selected.name,
    providerConfigured: true,
    referenceId: apiRes.referenceId || null,
    verifiedAt: new Date(),
    details: apiRes.details,
    discrepancies,
    confirmedInvalid: hasCriticalConflict,
    error: discrepancies.length > 0 ? discrepancies.join(' ') : null,
    explanation:
      discrepancies.length === 0
        ? `${formatCheck.type} "${identifier}" verified Active in MCA records for "${officialName}".`
        : `MCA record found, but discrepancies exist: ${discrepancies.join(' ')}`,
    fourLayerDistinction: {
      extractedFromDocument,
      matchedForm,
      verifiedAgainstExternalSource: true,
      documentAuthenticityVerified: false
    }
  };
}

/**
 * Independent Bank Account verification workflow.
 * Combines live RBI/Razorpay IFSC branch check with authorized penny-drop account verification.
 */
async function verifyBankAccountDetails({
  country,
  accountNumber,
  ifscCode,
  bankName,
  accountHolderName,
  registeredCompanyName,
  docIfsc,
  docAccountNumber,
  docAccountHolder,
  hasBankDoc
}, customProviders = null) {
  const ifsc = String(ifscCode || docIfsc || '').trim().toUpperCase();
  const maskedAcct = maskAccountNumber(accountNumber);
  const extractedFromDocument = Boolean(docAccountHolder || docAccountNumber || docIfsc);
  const matchedForm = extractedFromDocument && docAccountHolder
    ? compareEntityNames(accountHolderName, docAccountHolder).isMatch
    : null;

  const isIndia = !country || String(country).toLowerCase() === 'india' || Boolean(ifsc);
  const discrepancies = [];

  // Step A: IFSC Validation & Public RBI/Razorpay Lookup (real live HTTPS check)
  let ifscLookup = null;
  if (isIndia) {
    const ifscFormat = validateIFSC(ifsc);
    if (!ifscFormat.isValidFormat) {
      return {
        status: 'FAILED',
        provider: 'local-ifsc-validator',
        providerConfigured: true,
        referenceId: null,
        verifiedAt: new Date(),
        details: { ifsc, maskedAccountNumber: maskedAcct },
        discrepancies: [ifscFormat.message],
        error: ifscFormat.message,
        confirmedInvalid: Boolean(ifsc),
        explanation: ifsc
          ? `IFSC code "${ifsc}" is malformed: ${ifscFormat.message}`
          : 'IFSC code is required for Indian bank account verification.',
        fourLayerDistinction: {
          extractedFromDocument,
          matchedForm,
          verifiedAgainstExternalSource: false,
          documentAuthenticityVerified: false
        }
      };
    }

    const ifscFn = customProviders?.lookupIfsc || razorpayIfscProvider.lookupIfsc;
    ifscLookup = await ifscFn(ifsc);

    if (ifscLookup.confirmedInvalid) {
      return {
        status: 'FAILED',
        provider: 'razorpay-ifsc',
        providerConfigured: true,
        referenceId: null,
        verifiedAt: new Date(),
        details: { ifsc, maskedAccountNumber: maskedAcct },
        discrepancies: [ifscLookup.error],
        error: ifscLookup.error,
        confirmedInvalid: true,
        explanation: ifscLookup.error,
        fourLayerDistinction: {
          extractedFromDocument,
          matchedForm,
          verifiedAgainstExternalSource: true,
          documentAuthenticityVerified: false
        }
      };
    }

    if (ifscLookup.valid && ifscLookup.data?.bank && bankName) {
      const officialBankNorm = ifscLookup.data.bank.toLowerCase();
      const submittedBankNorm = String(bankName).toLowerCase();
      const bankFirstToken = submittedBankNorm.split(/\s+/)[0];
      if (!officialBankNorm.includes(bankFirstToken) && !submittedBankNorm.includes(officialBankNorm.split(/\s+/)[0])) {
        discrepancies.push(
          `IFSC "${ifsc}" belongs to "${ifscLookup.data.bank}", which conflicts with stated bank "${bankName}".`
        );
      }
    }
  }

  // Step B: Authorized Penny-Drop Account Verification
  const selected = selectActiveProvider(customProviders);
  if (!selected.impl) {
    return {
      status: discrepancies.length > 0 ? 'MANUAL_REVIEW' : 'PENDING',
      provider: ifscLookup?.valid ? 'razorpay-ifsc (penny-drop unconfigured)' : 'unconfigured',
      providerConfigured: false,
      referenceId: null,
      verifiedAt: ifscLookup?.valid ? new Date() : null,
      details: {
        maskedAccountNumber: maskedAcct,
        ifsc: ifsc || null,
        ifscVerified: Boolean(ifscLookup?.valid),
        ifscDetails: ifscLookup?.data || null,
        pennyDropStatus: 'UNCONFIGURED',
        note: 'IFSC branch checked; bank account penny-drop credentials are not configured.'
      },
      discrepancies,
      error: 'External bank penny-drop verification provider is not configured (missing SANDBOX_* or CASHFREE_* credentials).',
      explanation: ifscLookup?.valid
        ? `IFSC "${ifsc}" verified (${ifscLookup.data.bank}, ${ifscLookup.data.branch}), but account ownership/penny-drop could not be verified because no bank verification provider is configured. Manual review required.`
        : 'Bank account penny-drop verification provider is not configured. Manual review required.',
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  const bankRes = await selected.impl.verifyBankAccount({
    accountNumber,
    ifsc,
    name: accountHolderName
  });

  if (bankRes.unavailable) {
    return {
      status: 'PENDING',
      provider: bankRes.provider || selected.name,
      providerConfigured: true,
      referenceId: null,
      verifiedAt: null,
      details: {
        maskedAccountNumber: maskedAcct,
        ifsc,
        ifscDetails: ifscLookup?.data || null,
        authFailure: Boolean(bankRes.authFailure)
      },
      discrepancies,
      error: bankRes.error,
      providerUnavailable: true,
      explanation: `Bank verification provider temporarily unavailable (${bankRes.error}). Routed to manual review.`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: false,
        documentAuthenticityVerified: false
      }
    };
  }

  if (bankRes.confirmedInvalid || !bankRes.valid) {
    return {
      status: 'FAILED',
      provider: bankRes.provider || selected.name,
      providerConfigured: true,
      referenceId: bankRes.referenceId || null,
      verifiedAt: new Date(),
      details: {
        maskedAccountNumber: maskedAcct,
        ifsc,
        ...(bankRes.details || {})
      },
      discrepancies: [...discrepancies, bankRes.error || 'Bank account invalid or closed according to penny-drop verification.'],
      error: bankRes.error || 'Bank account invalid',
      confirmedInvalid: true,
      explanation: `Penny-drop verification confirmed bank account ${maskedAcct} is invalid or does not exist.`,
      fourLayerDistinction: {
        extractedFromDocument,
        matchedForm,
        verifiedAgainstExternalSource: true,
        documentAuthenticityVerified: false
      }
    };
  }

  // Account exists — compare nameAtBank vs submitted accountHolderName & registeredCompanyName
  const nameAtBank = bankRes.details?.nameAtBank || '';
  if (nameAtBank) {
    const holderCmp = compareEntityNames(accountHolderName, nameAtBank);
    if (!holderCmp.isMatch) {
      discrepancies.push(
        `Verified bank account holder ("${nameAtBank}") does not match submitted account holder ("${accountHolderName}").`
      );
    }

    const companyCmp = compareEntityNames(registeredCompanyName || accountHolderName, nameAtBank);
    if (!companyCmp.isMatch) {
      discrepancies.push(
        `Verified bank account holder ("${nameAtBank}") does not sufficiently match registered business name ("${registeredCompanyName}").`
      );
    }
  }

  if (docAccountHolder && nameAtBank) {
    const docVsBankCmp = compareEntityNames(docAccountHolder, nameAtBank);
    if (!docVsBankCmp.isMatch) {
      discrepancies.push(
        `Account holder on uploaded bank proof ("${docAccountHolder}") differs from verified bank name ("${nameAtBank}").`
      );
    }
  }

  const finalStatus = discrepancies.length === 0 ? 'VERIFIED' : 'MANUAL_REVIEW';

  return {
    status: finalStatus,
    provider: bankRes.provider || selected.name,
    providerConfigured: true,
    referenceId: bankRes.referenceId || null,
    verifiedAt: new Date(),
    details: {
      maskedAccountNumber: maskedAcct,
      ifsc,
      ifscDetails: ifscLookup?.data || bankRes.details?.ifscDetails || null,
      accountStatus: bankRes.details?.accountStatus || 'VALID',
      nameAtBank: nameAtBank || null,
      nameMatchResult: bankRes.details?.nameMatchResult || null,
      utr: bankRes.details?.utr || null
    },
    discrepancies,
    confirmedInvalid: false,
    error: discrepancies.length > 0 ? discrepancies.join(' ') : null,
    explanation:
      discrepancies.length === 0
        ? `Bank account ${maskedAcct} verified active via ${bankRes.provider || selected.name} under "${nameAtBank || accountHolderName}".`
        : `Bank account exists, but discrepancies require manual review: ${discrepancies.join(' ')}`,
    fourLayerDistinction: {
      extractedFromDocument,
      matchedForm,
      verifiedAgainstExternalSource: true,
      documentAuthenticityVerified: false
    }
  };
}

module.exports = {
  getProviderStatus,
  verifyGstRegistration,
  verifyCompanyRegistration,
  verifyBankAccountDetails
};
