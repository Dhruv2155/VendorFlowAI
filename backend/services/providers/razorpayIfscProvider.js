const { requestJson } = require('./httpClient');

/**
 * Queries the public Razorpay IFSC lookup endpoint (https://ifsc.razorpay.com/{ifsc}).
 * Free public API sourced from RBI/NPCI IFSC records; requires no credentials.
 */
async function lookupIfsc(ifscCode, options = {}) {
  const ifsc = String(ifscCode || '').trim().toUpperCase();
  if (!ifsc) {
    return {
      configured: true,
      provider: 'razorpay-ifsc',
      valid: false,
      confirmedInvalid: false,
      unavailable: false,
      data: null,
      error: 'IFSC code is missing'
    };
  }

  const baseUrl = process.env.RAZORPAY_IFSC_URL || 'https://ifsc.razorpay.com';
  const url = `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(ifsc)}`;

  try {
    const res = await requestJson(url, {
      method: 'GET',
      timeoutMs: options.timeoutMs || 8000,
      maxRetries: 1,
      fetchImpl: options.fetchImpl
    });

    if (res.status === 404) {
      return {
        configured: true,
        provider: 'razorpay-ifsc',
        valid: false,
        confirmedInvalid: true,
        unavailable: false,
        data: null,
        error: `IFSC "${ifsc}" does not exist in RBI/Razorpay IFSC records.`
      };
    }

    if (!res.ok || !res.data || !res.data.IFSC) {
      return {
        configured: true,
        provider: 'razorpay-ifsc',
        valid: null,
        confirmedInvalid: false,
        unavailable: true,
        data: null,
        error: `IFSC directory lookup returned HTTP ${res.status}.`
      };
    }

    return {
      configured: true,
      provider: 'razorpay-ifsc',
      valid: true,
      confirmedInvalid: false,
      unavailable: false,
      data: {
        ifsc: res.data.IFSC,
        bank: res.data.BANK,
        branch: res.data.BRANCH,
        address: res.data.ADDRESS,
        city: res.data.CITY,
        state: res.data.STATE,
        bankCode: res.data.BANKCODE,
        neft: Boolean(res.data.NEFT),
        rtgs: Boolean(res.data.RTGS),
        imps: Boolean(res.data.IMPS),
        upi: Boolean(res.data.UPI)
      },
      error: null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'razorpay-ifsc',
      valid: null,
      confirmedInvalid: false,
      unavailable: true,
      data: null,
      error: `IFSC lookup unavailable: ${err.message}`
    };
  }
}

module.exports = { lookupIfsc };
