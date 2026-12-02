const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { getProviderStatus } = require('../services/providers/verificationProviderManager');
const { SAMPLE_DOCUMENTS_DIR, SAMPLE_FILES_DIR } = require('../config/paths');

// GET /api/system/providers — safe non-secret configuration diagnostics
router.get('/providers', (req, res) => {
  res.json(getProviderStatus());
});

// GET /api/system/sample-documents — lists accessible sample PDFs resolved via absolute path
router.get('/sample-documents', (req, res) => {
  try {
    const exists = fs.existsSync(SAMPLE_FILES_DIR);
    if (!exists) {
      return res.json({ available: false, files: [] });
    }
    const pdfs = fs.readdirSync(SAMPLE_FILES_DIR)
      .filter((name) => name.toLowerCase().endsWith('.pdf'))
      .map((name) => {
        const fullPath = path.join(SAMPLE_FILES_DIR, name);
        const stat = fs.statSync(fullPath);
        const relativeFromSampleRoot = path.relative(SAMPLE_DOCUMENTS_DIR, fullPath).replace(/\\/g, '/');
        return {
          name,
          size: stat.size,
          url: `/sample-documents/${relativeFromSampleRoot}`
        };
      });
    return res.json({ available: true, count: pdfs.length, files: pdfs });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to list sample documents', error: err.message });
  }
});

module.exports = router;
