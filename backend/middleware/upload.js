const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '..', 'uploads');

// Ensure uploads directory exists
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const sanitizedOriginalName = file.originalname.replace(/\s+/g, '_');
    cb(null, `${Date.now()}-${file.fieldname}-${sanitizedOriginalName}`);
  }
});

const fileFilter = function (req, file, cb) {
  if (file.mimetype === 'application/pdf') {
    cb(null, true);
  } else {
    cb(new Error('Only PDF files are allowed'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB
  }
}).fields([
  { name: 'companyRegistrationCert', maxCount: 1 },
  { name: 'taxRegistrationCert', maxCount: 1 },
  { name: 'bankProof', maxCount: 1 }
]);

module.exports = { upload };
