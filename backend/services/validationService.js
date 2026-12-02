/**
 * Validates vendor submission data.
 * @param {Object} data - The vendor form data.
 * @returns {{ isValid: boolean, errors: string[] }}
 */
function validateVendorData(data) {
  const errors = [];

  // Company Name: required, min 2 chars
  if (!data.companyName || String(data.companyName).trim().length < 2) {
    errors.push('Company name is required and must be at least 2 characters.');
  }

  // Country: required
  if (!data.country || String(data.country).trim().length === 0) {
    errors.push('Country is required.');
  }

  // Company Email: required, valid email
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!data.companyEmail || !emailRegex.test(String(data.companyEmail).trim())) {
    errors.push('A valid company email address is required.');
  }

  // Contact Person: required
  if (!data.contactPerson || String(data.contactPerson).trim().length === 0) {
    errors.push('Contact person name is required.');
  }

  // Phone Number: required, min 7 digits
  if (!data.phoneNumber) {
    errors.push('Phone number is required.');
  } else {
    const digitsOnly = String(data.phoneNumber).replace(/\D/g, '');
    if (digitsOnly.length < 7) {
      errors.push('Phone number must contain at least 7 digits.');
    }
  }

  // Tax Registration Number: required, min 5 alphanumeric chars
  if (!data.taxRegistrationNumber) {
    errors.push('Tax registration number is required.');
  } else {
    const alphanumeric = String(data.taxRegistrationNumber).replace(/[^a-zA-Z0-9]/g, '');
    if (alphanumeric.length < 5) {
      errors.push('Tax registration number must contain at least 5 alphanumeric characters.');
    }
  }

  // Tax Registration Type: required
  if (!data.taxRegistrationType || String(data.taxRegistrationType).trim().length === 0) {
    errors.push('Tax registration type is required.');
  }

  // Bank Account Holder Name: required
  if (!data.bankAccountHolderName || String(data.bankAccountHolderName).trim().length === 0) {
    errors.push('Bank account holder name is required.');
  }

  // Bank Name: required
  if (!data.bankName || String(data.bankName).trim().length === 0) {
    errors.push('Bank name is required.');
  }

  // Account Number: required, min 8 chars
  if (!data.accountNumber || String(data.accountNumber).trim().length < 8) {
    errors.push('Account number is required and must be at least 8 characters.');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

module.exports = { validateVendorData };
