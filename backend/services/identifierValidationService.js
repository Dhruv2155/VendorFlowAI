const crypto = require('crypto');

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const VALID_GST_STATE_CODES = new Set([
  '01', '02', '03', '04', '05', '06', '07', '08', '09', '10',
  '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  '21', '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '31', '32', '33', '34', '35', '36', '37', '38', '97', '99'
]);

/**
 * Computes the 15th Mod-36 checksum character for the first 14 characters of a GSTIN.
 */
function computeGstinCheckChar(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const ch = first14.charAt(i);
    const val = GSTIN_CHARS.indexOf(ch);
    if (val === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = val * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const remainder = sum % 36;
  const checkIndex = (36 - remainder) % 36;
  return GSTIN_CHARS.charAt(checkIndex);
}

/**
 * Validates Indian 15-character GSTIN format, state code, and Mod-36 checksum.
 */
function validateGSTIN(rawGstin) {
  const gstin = String(rawGstin || '').trim().toUpperCase();
  if (!gstin) {
    return {
      gstin: '',
      isValidFormat: false,
      isValidChecksum: false,
      isValid: false,
      stateCode: null,
      pan: null,
      errors: ['GSTIN is empty.'],
      message: 'GSTIN is missing'
    };
  }

  const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  const isValidFormat = gstin.length === 15 && gstinRegex.test(gstin);

  if (!isValidFormat) {
    return {
      gstin,
      isValidFormat: false,
      isValidChecksum: false,
      isValid: false,
      stateCode: null,
      pan: null,
      errors: ['GSTIN must be a valid 15-character alphanumeric identifier (e.g. 27AABCT3518Q1Z2).'],
      message: 'Invalid GSTIN format'
    };
  }

  const stateCode = gstin.slice(0, 2);
  const pan = gstin.slice(2, 12);
  const errors = [];

  if (!VALID_GST_STATE_CODES.has(stateCode)) {
    errors.push(`Invalid GST state code "${stateCode}".`);
  }

  const expectedChecksum = computeGstinCheckChar(gstin.slice(0, 14));
  const providedChecksum = gstin.charAt(14);
  const isValidChecksum = expectedChecksum === providedChecksum;

  if (!isValidChecksum) {
    errors.push(`GSTIN Mod-36 checksum mismatch (expected "${expectedChecksum}", got "${providedChecksum}").`);
  }

  return {
    gstin,
    isValidFormat: true,
    isValidChecksum,
    isValid: errors.length === 0,
    stateCode,
    pan,
    expectedChecksum,
    providedChecksum,
    errors,
    message: errors.length === 0 ? 'Valid GSTIN format and checksum' : errors.join(' ')
  };
}

/**
 * Validates MCA CIN (21 chars) or LLPIN (7 chars, optional hyphen).
 */
function validateCompanyIdentifier(rawId) {
  const cleaned = String(rawId || '').trim().toUpperCase();
  if (!cleaned) {
    return {
      identifier: '',
      type: null,
      isValidFormat: false,
      details: null,
      message: 'No CIN or LLPIN provided'
    };
  }

  const cinRegex = /^([LU])([0-9]{5})([A-Z]{2})([0-9]{4})([A-Z]{3})([0-9]{6})$/;
  const cinMatch = cleaned.match(cinRegex);
  if (cinMatch) {
    const year = parseInt(cinMatch[4], 10);
    const currentYear = new Date().getFullYear() + 1;
    const validYear = year >= 1850 && year <= currentYear;
    return {
      identifier: cleaned,
      type: 'CIN',
      isValidFormat: validYear,
      details: {
        listingStatus: cinMatch[1] === 'L' ? 'Listed' : 'Unlisted',
        nicCode: cinMatch[2],
        stateCode: cinMatch[3],
        incorporationYear: year,
        companyClass: cinMatch[5],
        registrationNumber: cinMatch[6]
      },
      message: validYear
        ? 'Valid 21-character CIN format'
        : `CIN incorporation year (${year}) is out of range`
    };
  }

  const llpinNormalized = cleaned.replace(/\s+/g, '');
  const llpinRegex = /^([A-Z]{3})-?([0-9]{4})$/;
  const llpinMatch = llpinNormalized.match(llpinRegex);
  if (llpinMatch) {
    return {
      identifier: `${llpinMatch[1]}-${llpinMatch[2]}`,
      type: 'LLPIN',
      isValidFormat: true,
      details: {
        series: llpinMatch[1],
        serial: llpinMatch[2]
      },
      message: 'Valid LLPIN format'
    };
  }

  return {
    identifier: cleaned,
    type: 'UNKNOWN',
    isValidFormat: false,
    details: null,
    message: 'Identifier does not match valid 21-character CIN or 7-character LLPIN format'
  };
}

/**
 * Validates Indian IFSC (11 characters: 4 alpha bank code + '0' + 6 alphanumeric branch code).
 */
function validateIFSC(rawIfsc) {
  const ifsc = String(rawIfsc || '').trim().toUpperCase();
  if (!ifsc) {
    return { ifsc: '', isValidFormat: false, bankCode: null, message: 'IFSC code is missing' };
  }
  const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
  const isValidFormat = ifscRegex.test(ifsc);
  return {
    ifsc,
    isValidFormat,
    bankCode: isValidFormat ? ifsc.slice(0, 4) : null,
    message: isValidFormat ? 'Valid IFSC format' : 'IFSC must be 11 characters (e.g. HDFC0001234)'
  };
}

const LEGAL_SUFFIX_PATTERNS = [
  [/\bpvt\.?\s*ltd\.?\b/gi, 'private limited'],
  [/\bprivate\s+ltd\.?\b/gi, 'private limited'],
  [/\bp\.?\s*ltd\.?\b/gi, 'private limited'],
  [/\bprivate\s+limited\b/gi, 'private limited'],
  [/\bltd\.?\b/gi, 'limited'],
  [/\blimited\b/gi, 'limited'],
  [/\bllp\b/gi, 'limited liability partnership'],
  [/\binc\.?\b/gi, 'incorporated'],
  [/\bcorp\.?\b/gi, 'corporation'],
  [/\bco\.?\b/gi, 'company']
];

const GENERIC_BUSINESS_WORDS = new Set([
  'private', 'limited', 'liability', 'partnership', 'incorporated',
  'corporation', 'company', 'and', 'the', 'of', 'india', 'indian',
  'technologies', 'technology', 'solutions', 'services', 'enterprises',
  'exports', 'imports', 'industries', 'systems', 'global', 'group',
  'ventures', 'traders', 'trading', 'associates', 'consultants', 'consulting',
  'labs', 'digital', 'infotech', 'software', 'holdings'
]);

/**
 * Canonicalizes a company/entity name for consistent cross-document comparison.
 */
function normalizeCompanyName(name) {
  let s = String(name || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/&/g, ' and ');
  s = s.replace(/[.,/#!$%^*;:{}=\-_`~()'"\[\]]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of LEGAL_SUFFIX_PATTERNS) {
    s = s.replace(pattern, replacement);
  }
  return s.replace(/\s+/g, ' ').trim();
}

function stripLegalSuffixes(normalizedName) {
  return normalizedName
    .replace(/\b(private limited|limited liability partnership|limited|incorporated|corporation|company)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compares two entity names while respecting legal-suffix variations (Pvt Ltd vs Private Limited)
 * without ignoring substantive differences like "ABC Technologies" vs "XYZ Technologies".
 */
function compareEntityNames(nameA, nameB) {
  const normA = normalizeCompanyName(nameA);
  const normB = normalizeCompanyName(nameB);

  if (!normA || !normB) {
    return {
      isMatch: false,
      matchType: 'MISSING',
      confidence: 0,
      normalizedA: normA,
      normalizedB: normB,
      explanation: 'One or both entity names are missing.'
    };
  }

  if (normA === normB) {
    return {
      isMatch: true,
      matchType: 'EXACT_NORMALIZED',
      confidence: 100,
      normalizedA: normA,
      normalizedB: normB,
      explanation: 'Names match after normalizing legal suffixes, punctuation, and casing.'
    };
  }

  const coreA = stripLegalSuffixes(normA);
  const coreB = stripLegalSuffixes(normB);

  if (coreA && coreA === coreB) {
    return {
      isMatch: true,
      matchType: 'CORE_MATCH_SUFFIX_VARIATION',
      confidence: 95,
      normalizedA: normA,
      normalizedB: normB,
      explanation: 'Core business names match; difference is solely in legal entity suffix.'
    };
  }

  const tokensA = coreA.split(' ').filter(Boolean);
  const tokensB = coreB.split(' ').filter(Boolean);

  // Extract distinctive tokens (not generic corporate/industry words)
  const distinctiveA = tokensA.filter(t => !GENERIC_BUSINESS_WORDS.has(t));
  const distinctiveB = tokensB.filter(t => !GENERIC_BUSINESS_WORDS.has(t));

  // If both have distinctive tokens and none overlap (e.g. "abc" vs "xyz"), it's a hard mismatch
  const setB = new Set(tokensB);
  const setA = new Set(tokensA);
  const overlapCount = tokensA.filter(t => setB.has(t)).length;

  if (distinctiveA.length > 0 && distinctiveB.length > 0) {
    const distinctiveSetB = new Set(distinctiveB);
    const distinctiveOverlap = distinctiveA.filter(t => distinctiveSetB.has(t)).length;
    if (distinctiveOverlap === 0) {
      return {
        isMatch: false,
        matchType: 'MISMATCH',
        confidence: 10,
        normalizedA: normA,
        normalizedB: normB,
        explanation: `Substantive legal name mismatch: "${nameA}" vs "${nameB}".`
      };
    }

    // Check if one core name is a full prefix/truncation of the other (e.g., bank truncation at 20 chars)
    if (
      (coreA.length >= 8 && coreB.startsWith(coreA)) ||
      (coreB.length >= 8 && coreA.startsWith(coreB))
    ) {
      return {
        isMatch: true,
        matchType: 'ACCEPTABLE_VARIATION',
        confidence: 82,
        normalizedA: normA,
        normalizedB: normB,
        explanation: `Acceptable truncated/shortened name variation ("${nameA}" vs "${nameB}").`
      };
    }

    const distinctiveUnionSize = new Set([...distinctiveA, ...distinctiveB]).size;
    if (distinctiveOverlap === distinctiveUnionSize) {
      return {
        isMatch: true,
        matchType: 'ACCEPTABLE_VARIATION',
        confidence: 85,
        normalizedA: normA,
        normalizedB: normB,
        explanation: `Entity distinctive tokens match with minor qualifier differences ("${nameA}" vs "${nameB}").`
      };
    }
  }

  const unionSize = new Set([...tokensA, ...tokensB]).size;
  const jaccard = unionSize > 0 ? overlapCount / unionSize : 0;

  if (jaccard >= 0.7 && Math.min(tokensA.length, tokensB.length) >= 2) {
    return {
      isMatch: false,
      matchType: 'AMBIGUOUS_PARTIAL',
      confidence: Math.round(jaccard * 100),
      normalizedA: normA,
      normalizedB: normB,
      explanation: `Partial name overlap only ("${nameA}" vs "${nameB}"); requires manual verification.`
    };
  }

  return {
    isMatch: false,
    matchType: 'MISMATCH',
    confidence: Math.round(jaccard * 100),
    normalizedA: normA,
    normalizedB: normB,
    explanation: `Entity names do not match ("${nameA}" vs "${nameB}").`
  };
}

function maskAccountNumber(accountNumber) {
  const s = String(accountNumber || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '*'.repeat(s.length);
  return `${'*'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

function hashAccountNumber(accountNumber) {
  const normalized = String(accountNumber || '').replace(/\s+/g, '').toUpperCase();
  if (!normalized) return '';
  const salt = process.env.ACCOUNT_HASH_SALT || 'vendorflow-account-hash-v1';
  return crypto.createHmac('sha256', salt).update(normalized).digest('hex');
}

module.exports = {
  computeGstinCheckChar,
  validateGSTIN,
  validateCompanyIdentifier,
  validateIFSC,
  normalizeCompanyName,
  stripLegalSuffixes,
  compareEntityNames,
  maskAccountNumber,
  hashAccountNumber
};
