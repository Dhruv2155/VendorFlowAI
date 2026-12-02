const { requestJson } = require('./httpClient');

function getConfig() {
  const clientId = process.env.CASHFREE_CLIENT_ID || '';
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET || '';
  const env = (process.env.CASHFREE_ENV || 'sandbox').toLowerCase();
  const baseUrl =
    process.env.CASHFREE_VERIFICATION_URL ||
    (env === 'production'
      ? 'https://api.cashfree.com/verification'
      : 'https://sandbox.cashfree.com/verification');

  const isPlaceholder = (v) =>
    !v || v.startsWith('your_') || v === 'test_placeholder';

  return {
    configured: !isPlaceholder(clientId) && !isPlaceholder(clientSecret),
    clientId,
    clientSecret,
    baseUrl: baseUrl.replace(/\/$/, ''),
    env
  };
}

function buildHeaders(cfg) {
  return {
    'x-client-id': cfg.clientId,
    'x-client-secret': cfg.clientSecret,
    'Content-Type': 'application/json'
  };
}

function isAuthErrorStatus(status) {
  return status === 401 || status === 403;
}

async function verifyGstin(gstin, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'cashfree' };
  }

  try {
    const res = await requestJson(`${cfg.baseUrl}/gstin`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: { gstin },
      fetchImpl: options.fetchImpl
    });

    if (isAuthErrorStatus(res.status)) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        authFailure: true,
        error: `Cashfree authentication failed (HTTP ${res.status}). Check CASHFREE_CLIENT_ID/SECRET.`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        error: `Cashfree GSTIN API returned HTTP ${res.status}.`
      };
    }

    const d = res.data || {};
    if (res.status === 400 || res.status === 404 || d.valid === false) {
      return {
        configured: true,
        provider: 'cashfree',
        valid: false,
        confirmedInvalid: true,
        referenceId: d.reference_id ? String(d.reference_id) : null,
        details: {
          gstin,
          status: d.gst_in_status || 'INVALID',
          message: d.message || 'GSTIN does not exist'
        },
        error: d.message || 'Official GST verification reported invalid or non-existent GSTIN.'
      };
    }

    const gstStatus = String(d.gst_in_status || '').trim();
    const isCancelledOrSuspended = /cancel|suspend|inactive/i.test(gstStatus);

    return {
      configured: true,
      provider: 'cashfree',
      valid: !isCancelledOrSuspended && Boolean(d.valid !== false),
      confirmedInvalid: isCancelledOrSuspended,
      referenceId: d.reference_id ? String(d.reference_id) : null,
      details: {
        gstin: d.gstin || gstin,
        legalName: d.legal_name_of_business || null,
        tradeName: d.trade_name_of_business || null,
        status: gstStatus || 'Active',
        taxpayerType: d.taxpayer_type || null,
        constitutionOfBusiness: d.constitution_of_business || null,
        registrationDate: d.date_of_registration || null,
        cancellationDate: d.cancellation_date || null,
        principalAddress: d.principal_place_address || null
      },
      error: isCancelledOrSuspended ? `GSTIN status is "${gstStatus}".` : null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'cashfree',
      unavailable: true,
      error: `Cashfree GSTIN API unavailable: ${err.message}`
    };
  }
}

async function verifyCin(cin, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'cashfree' };
  }

  try {
    const res = await requestJson(`${cfg.baseUrl}/cin`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: { cin },
      fetchImpl: options.fetchImpl
    });

    if (isAuthErrorStatus(res.status)) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        authFailure: true,
        error: `Cashfree authentication failed (HTTP ${res.status}).`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        error: `Cashfree CIN API returned HTTP ${res.status}.`
      };
    }

    const d = res.data || {};
    if (res.status === 400 || res.status === 404 || d.valid === false) {
      return {
        configured: true,
        provider: 'cashfree',
        valid: false,
        confirmedInvalid: true,
        referenceId: d.reference_id ? String(d.reference_id) : null,
        details: { cin, status: d.company_status || 'NOT_FOUND' },
        error: d.message || 'CIN/LLPIN was not found in MCA records.'
      };
    }

    const companyStatus = String(d.company_status || '').trim();
    const isInactive = /strike\s*off|dissolved|liquidat|dormant|defunct/i.test(companyStatus);

    return {
      configured: true,
      provider: 'cashfree',
      valid: !isInactive && Boolean(d.valid !== false),
      confirmedInvalid: isInactive,
      referenceId: d.reference_id ? String(d.reference_id) : null,
      details: {
        cin: d.cin || cin,
        companyName: d.company_name || null,
        companyStatus: companyStatus || 'Active',
        dateOfIncorporation: d.date_of_incorporation || null,
        rocCode: d.roc_code || null,
        category: d.category || null,
        classOfCompany: d.class_of_company || null,
        registeredAddress: d.registered_address || null
      },
      error: isInactive ? `MCA company status is "${companyStatus}".` : null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'cashfree',
      unavailable: true,
      error: `Cashfree CIN API unavailable: ${err.message}`
    };
  }
}

async function verifyBankAccount({ accountNumber, ifsc, name }, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'cashfree' };
  }

  try {
    const res = await requestJson(`${cfg.baseUrl}/bank-account/sync`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: {
        bank_account: accountNumber,
        ifsc,
        ...(name ? { name } : {})
      },
      fetchImpl: options.fetchImpl
    });

    if (isAuthErrorStatus(res.status)) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        authFailure: true,
        error: `Cashfree authentication failed (HTTP ${res.status}).`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'cashfree',
        unavailable: true,
        error: `Cashfree Bank Verification API returned HTTP ${res.status}.`
      };
    }

    const d = res.data || {};
    const statusStr = String(d.account_status || '').toUpperCase();
    const isInvalid = res.status === 400 || res.status === 404 || statusStr === 'INVALID';

    if (isInvalid) {
      return {
        configured: true,
        provider: 'cashfree',
        valid: false,
        confirmedInvalid: true,
        referenceId: d.reference_id ? String(d.reference_id) : null,
        details: {
          accountStatus: statusStr || 'INVALID',
          accountStatusCode: d.account_status_code || null,
          ifscDetails: d.ifsc_details || null
        },
        error: d.message || d.account_status_code || 'Bank account reported as invalid by penny-drop provider.'
      };
    }

    return {
      configured: true,
      provider: 'cashfree',
      valid: statusStr === 'VALID',
      confirmedInvalid: false,
      referenceId: d.reference_id ? String(d.reference_id) : null,
      details: {
        accountStatus: statusStr || 'VALID',
        accountStatusCode: d.account_status_code || null,
        nameAtBank: d.name_at_bank || null,
        nameMatchResult: d.name_match_result || null,
        nameMatchScore: typeof d.name_match_score === 'number' ? d.name_match_score : null,
        utr: d.utr || null,
        ifscDetails: d.ifsc_details || null
      },
      error: null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'cashfree',
      unavailable: true,
      error: `Cashfree Bank Verification API unavailable: ${err.message}`
    };
  }
}

module.exports = {
  getConfig,
  verifyGstin,
  verifyCin,
  verifyBankAccount
};
