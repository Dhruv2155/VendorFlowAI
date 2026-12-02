const path = require('path');
const fs = require('fs');
const {
  BACKEND_ROOT,
  FRONTEND_DIST_DIR,
  UPLOADS_DIR,
  SAMPLE_DOCUMENTS_DIR
} = require('./config/paths');

require('dotenv').config({ path: path.join(BACKEND_ROOT, '.env') });

const express = require('express');
const cors = require('cors');

const connectDB = require('./config/db');
const vendorRoutes = require('./routes/vendors');
const dashboardRoutes = require('./routes/dashboard');
const systemRoutes = require('./routes/system');

const app = express();

// Connect to MongoDB
connectDB();

// Ensure uploads directory exists
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static asset directories (resolved via absolute paths independent of cwd)
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(['/sample-documents', '/sample_documents'], express.static(SAMPLE_DOCUMENTS_DIR));

// API routes (must be registered before the frontend catch-all fallback)
app.use('/api/vendors', vendorRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/system', systemRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'VendorFlow AI',
    frontendBuilt: fs.existsSync(path.join(FRONTEND_DIST_DIR, 'index.html')),
    sampleDocumentsAvailable: fs.existsSync(SAMPLE_DOCUMENTS_DIR),
    timestamp: new Date().toISOString()
  });
});

// Prevent SPA catch-all from intercepting unknown API or missing static document routes
app.use('/api', (req, res) => {
  res.status(404).json({ message: 'API route not found' });
});

app.use('/uploads', (req, res) => {
  res.status(404).json({ message: 'Uploaded file not found' });
});

app.use(['/sample-documents', '/sample_documents'], (req, res) => {
  res.status(404).json({ message: 'Sample document not found' });
});

// Serve frontend production build and React Router SPA fallback
if (fs.existsSync(path.join(FRONTEND_DIST_DIR, 'index.html'))) {
  app.use(express.static(FRONTEND_DIST_DIR));
  app.get('*', (req, res) => {
    res.sendFile(path.join(FRONTEND_DIST_DIR, 'index.html'));
  });
} else {
  app.use((req, res) => {
    res.status(404).json({
      message: 'Route not found (frontend production build not found; run "npm run build" at project root)'
    });
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

const PORT = parseInt(process.env.PORT || '5000', 10);
const HOST = process.env.HOST || '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`VendorFlow AI running on http://${HOST}:${PORT}`);
});

module.exports = app;
