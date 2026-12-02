const express = require('express');
const router = express.Router();
const { getProviderStatus } = require('../services/providers/verificationProviderManager');

// GET /api/system/providers — safe non-secret configuration diagnostics
router.get('/providers', (req, res) => {
  res.json(getProviderStatus());
});

module.exports = router;
