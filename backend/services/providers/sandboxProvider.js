const { requestJson } = require('./httpClient');

let cachedToken = null;
let tokenExpiresAt = 0;

function getConfig() {
  const apiKey = process.env.SANDBOX_API_KEY || '';
  const apiSecret = process.env.SANDBOX_API_SECRET || '';
  const baseUrl = process.env.SANDBOX_BASE_URL || 'https://api.sandbox.co.in';

  const isPlaceholder = (v) =>
    !v || v.startsWith('your_') || v === 'test_placeholder';

  return {
    configured: !isPlaceholder(apiKey) && !isPlaceholder(apiSecret),
    apiKey,
    apiSecret,
    baseUrl: baseUrl.replace(/\/$/, '')
  };
}

async function authenticate(cfg, forceRefresh = false, fetchImpl = fetch) {
  if (!forceRefresh && cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  const res = await requestJson(`${cfg.baseUrl}/authenticate`, {
    method: 'POST',
    headers: {
      'x-api-key': cfg.apiKey,
      'x-api-secret': cfg.apiSecret,
      'x-api-version': '1.0.0',
      'Content-Type': 'application/json'
    },
    fetchImpl
  });

  if (!res.ok || !res.data?.access_token) {
    const err = new Error(`Sandbox authentication failed (HTTP ${res.status})`);
    err.status = res.status;
    err.authFailure = res.status === 401 || res.status === 403;
    throw err;
  }

  cachedToken = res.data.access_token;
  // Cache token for 23 hours
  tokenExpiresAt = Date.now() + 23 * 60 * 60 * 1000;
  return cachedToken;
}

async function callWithAuth(cfg, path, { method = 'POST', body }, options = {}) {
  let token = await authenticate(cfg, false, options.fetchImpl);

  const makeReq = (accessToken) =>
    requestJson(`${cfg.baseUrl}${path}`, {
      method,
      headers: {
        authorization: accessToken,
        'x-api-key': cfg.apiKey,
        'x-api-version': '1.0.0',
        'Content-Type': 'application/json'
      },
      body,
      fetchImpl: options.fetchImpl
    });

  let res = await makeReq(token);
  if (res.status === 401) {
    token = await authenticate(cfg, true, options.fetchImpl);
    res = await makeReq(token);
  }
  return res;
}

async function verifyGstin(gstin, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'sandbox' };
  }

  try {
    const res = await callWithAuth(
      cfg,
      '/gst/compliance/public/gstin/verify',
      { method: 'POST', body: { gstin } },
      options
    );

    if (res.status === 401 || res.status === 403) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        authFailure: true,
        error: `Sandbox authentication failed (HTTP ${res.status}).`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        error: `Sandbox GSTIN API returned HTTP ${res.status}.`
      };
    }

    const inner = res.data?.data?.data || res.data?.data || {};
    const validFlag = inner.validGstin;

    if (res.status === 400 || res.status === 404 || validFlag === false) {
      return {
        configured: true,
        provider: 'sandbox',
        valid: false,
        confirmedInvalid: true,
        referenceId: res.data?.transaction_id || null,
        details: { gstin, status: inner.status || 'INVALID' },
        error: res.data?.message || 'Sandbox GSTIN check reported invalid or non-existent GSTIN.'
      };
    }

    const statusStr = String(inner.status || inner.sts || '').trim();
    const isInactive = /cancel|suspend|inactive/i.test(statusStr);

    return {
      configured: true,
      provider: 'sandbox',
      valid: !isInactive,
      confirmedInvalid: isInactive,
      referenceId: res.data?.transaction_id || null,
      details: {
        gstin: inner.gstin || gstin,
        legalName: inner.legalName || inner.lgnm || null,
        tradeName: inner.tradeName || inner.tradeNam || null,
        status: statusStr || 'Active',
        taxpayerType: inner.dty || null,
        constitutionOfBusiness: inner.ctb || null,
        registrationDate: inner.regStartDate || inner.rgdt || null
      },
      error: isInactive ? `GSTIN status is "${statusStr}".` : null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'sandbox',
      unavailable: true,
      authFailure: Boolean(err.authFailure),
      error: `Sandbox GSTIN API unavailable: ${err.message}`
    };
  }
}

async function verifyCin(cin, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'sandbox' };
  }

  try {
    const res = await callWithAuth(
      cfg,
      '/kyc/mca/company/master-data',
      { method: 'POST', body: { cin } },
      options
    );

    if (res.status === 401 || res.status === 403) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        authFailure: true,
        error: `Sandbox authentication failed (HTTP ${res.status}).`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        error: `Sandbox MCA API returned HTTP ${res.status}.`
      };
    }

    const d = res.data?.data?.company_master_data || res.data?.data || {};
    if (res.status === 400 || res.status === 404 || !d.company_name) {
      return {
        configured: true,
        provider: 'sandbox',
        valid: false,
        confirmedInvalid: res.status === 404 || res.status === 400,
        referenceId: res.data?.transaction_id || null,
        details: { cin },
        error: res.data?.message || 'CIN/LLPIN was not found in MCA records.'
      };
    }

    const companyStatus = String(d['company_status(for_efiling)'] || d.company_status || '').trim();
    const isInactive = /strike\s*off|dissolved|liquidat|dormant|defunct/i.test(companyStatus);

    return {
      configured: true,
      provider: 'sandbox',
      valid: !isInactive,
      confirmedInvalid: isInactive,
      referenceId: res.data?.transaction_id || null,
      details: {
        cin: d.cin || cin,
        companyName: d.company_name || null,
        companyStatus: companyStatus || 'Active',
        dateOfIncorporation: d.date_of_incorporation || null,
        rocCode: d.roc_code || null,
        category: d.company_category || null,
        classOfCompany: d.class_of_company || null,
        registeredAddress: d.registered_address || null
      },
      error: isInactive ? `MCA company status is "${companyStatus}".` : null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'sandbox',
      unavailable: true,
      authFailure: Boolean(err.authFailure),
      error: `Sandbox MCA API unavailable: ${err.message}`
    };
  }
}

async function verifyBankAccount({ accountNumber, ifsc }, options = {}) {
  const cfg = getConfig();
  if (!cfg.configured) {
    return { configured: false, provider: 'sandbox' };
  }

  try {
    const path = `/bank/${encodeURIComponent(ifsc)}/accounts/${encodeURIComponent(accountNumber)}/penniless-verify`;
    const res = await callWithAuth(cfg, path, { method: 'GET' }, options);

    if (res.status === 401 || res.status === 403) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        authFailure: true,
        error: `Sandbox authentication failed (HTTP ${res.status}).`
      };
    }

    if (res.status >= 500 || res.status === 429) {
      return {
        configured: true,
        provider: 'sandbox',
        unavailable: true,
        error: `Sandbox Bank API returned HTTP ${res.status}.`
      };
    }

    const d = res.data?.data || {};
    if (res.status === 400 || res.status === 404 || d.account_exists === false) {
      return {
        configured: true,
        provider: 'sandbox',
        valid: false,
        confirmedInvalid: true,
        referenceId: res.data?.transaction_id || null,
        details: {
          accountStatus: 'INVALID',
          accountExists: false
        },
        error: d.message || 'Bank account does not exist.'
      };
    }

    return {
      configured: true,
      provider: 'sandbox',
      valid: Boolean(d.account_exists),
      confirmedInvalid: false,
      referenceId: res.data?.transaction_id || null,
      details: {
        accountStatus: d.account_exists ? 'VALID' : 'UNKNOWN',
        nameAtBank: d.name_at_bank || null
      },
      error: null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'sandbox',
      unavailable: true,
      authFailure: Boolean(err.authFailure),
      error: `Sandbox Bank API unavailable: ${err.message}`
    };
  }
}

function resetTokenCache() {
  cachedToken = null;
  tokenExpiresAt = 0;
}

module.exports = {
  getConfig,
  verifyGstin,
  verifyCin,
  verifyBankAccount,
  resetTokenCache
};
