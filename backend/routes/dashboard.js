const express = require('express');
const router = express.Router();
const Vendor = require('../models/Vendor');
const { getProviderStatus } = require('../services/providers/verificationProviderManager');

// GET /api/dashboard/stats
router.get('/stats', async (req, res) => {
  try {
    const [total, manualReviewCount, statusAggregation, recentVendorsRaw] = await Promise.all([
      Vendor.countDocuments(),
      Vendor.countDocuments({ $or: [{ manualReviewRequired: true }, { status: 'PENDING' }] }),
      Vendor.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]),
      Vendor.find()
        .sort({ submittedAt: -1 })
        .limit(8)
        .select('applicationId companyName status manualReviewRequired submittedAt taxRegistrationNumber verificationChecks fraudAnalysis')
        .lean()
    ]);

    const statusCounts = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
    const statusDistribution = [];

    for (const item of statusAggregation) {
      if (item._id && Object.prototype.hasOwnProperty.call(statusCounts, item._id)) {
        statusCounts[item._id] = item.count;
      }
      statusDistribution.push({ status: item._id, count: item.count });
    }

    const approvalRate = total > 0 ? Math.round((statusCounts.APPROVED / total) * 100 * 100) / 100 : 0;

    return res.json({
      total,
      approved: statusCounts.APPROVED,
      pending: statusCounts.PENDING,
      rejected: statusCounts.REJECTED,
      manualReview: manualReviewCount,
      approvalRate,
      recentSubmissions: recentVendorsRaw,
      recentVendors: recentVendorsRaw, // Kept for backward compatibility
      statusDistribution,
      providerStatus: getProviderStatus()
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    return res.status(500).json({ message: 'Error fetching dashboard stats', error: error.message });
  }
});

module.exports = router;
