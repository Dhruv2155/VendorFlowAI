const path = require('path');
const fs = require('fs');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(BACKEND_ROOT, '..');
const FRONTEND_DIST_DIR = path.join(PROJECT_ROOT, 'frontend', 'dist');
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');

const hyphenSampleDir = path.join(PROJECT_ROOT, 'sample-documents');
const underscoreSampleDir = path.join(PROJECT_ROOT, 'sample_documents');

const SAMPLE_DOCUMENTS_DIR = fs.existsSync(hyphenSampleDir)
  ? hyphenSampleDir
  : fs.existsSync(underscoreSampleDir)
  ? underscoreSampleDir
  : hyphenSampleDir;

const SAMPLE_FILES_DIR = fs.existsSync(path.join(SAMPLE_DOCUMENTS_DIR, 'files'))
  ? path.join(SAMPLE_DOCUMENTS_DIR, 'files')
  : SAMPLE_DOCUMENTS_DIR;

/**
 * Resolves a stored document path across local dev, project-root execution,
 * and Render deployments without depending on process.cwd().
 */
function resolveDocumentPath(filePath) {
  if (!filePath) return null;
  if (fs.existsSync(filePath)) return filePath;

  const normalized = String(filePath).replace(/\\/g, '/');
  const fromBackendRoot = path.resolve(BACKEND_ROOT, normalized);
  if (fs.existsSync(fromBackendRoot)) return fromBackendRoot;

  const baseName = path.basename(normalized);
  const inUploads = path.join(UPLOADS_DIR, baseName);
  if (fs.existsSync(inUploads)) return inUploads;

  const inSampleFiles = path.join(SAMPLE_FILES_DIR, baseName);
  if (fs.existsSync(inSampleFiles)) return inSampleFiles;

  const inSampleRoot = path.join(SAMPLE_DOCUMENTS_DIR, baseName);
  if (fs.existsSync(inSampleRoot)) return inSampleRoot;

  return filePath;
}

module.exports = {
  BACKEND_ROOT,
  PROJECT_ROOT,
  FRONTEND_DIST_DIR,
  UPLOADS_DIR,
  SAMPLE_DOCUMENTS_DIR,
  SAMPLE_FILES_DIR,
  resolveDocumentPath
};
