const Vendor = require('../models/Vendor');

/**
 * Detects if a vendor with the given taxRegistrationNumber already exists.
 * @param {string} taxRegistrationNumber
 * @param {string|null} excludeVendorId - ObjectId to exclude (the current vendor being created)
 * @returns {{ isDuplicate: boolean, existingVendorId: ObjectId|null, existingCompanyName: string|null }}
 */
async function detectDuplicate(taxRegistrationNumber, excludeVendorId = null) {
  try {
    const query = { taxRegistrationNumber: taxRegistrationNumber };

    if (excludeVendorId) {
      query._id = { $ne: excludeVendorId };
    }

    const existing = await Vendor.findOne(query).select('_id companyName').lean();

    if (existing) {
      return {
        isDuplicate: true,
        existingVendorId: existing._id,
        existingCompanyName: existing.companyName
      };
    }

    return {
      isDuplicate: false,
      existingVendorId: null,
      existingCompanyName: null
    };
  } catch (error) {
    console.error('Duplicate detection error:', error.message);
    // On error, assume no duplicate to avoid blocking legitimate submissions
    return {
      isDuplicate: false,
      existingVendorId: null,
      existingCompanyName: null
    };
  }
}

module.exports = { detectDuplicate };
