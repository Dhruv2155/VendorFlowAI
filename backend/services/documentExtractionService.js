const fs = require('fs');
const crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const { resolveDocumentPath } = require('../config/paths');

let pdfParse;
try {
  pdfParse = require('pdf-parse');
} catch (e) {
  pdfParse = null;
}

const SUSPICIOUS_PRODUCERS = [
  'photoshop',
  'canva',
  'ilovepdf',
  'smallpdf',
  'sejda',
  'dochub',
  'gimp',
  'paint',
  'pixlr'
];

/**
 * Inspects PDF binary structure and metadata for authenticity signals and editing anomalies.
 * Note: Absence of a cryptographic signature or clean metadata alone never proves document authenticity.
 */
async function inspectPdfAuthenticity(dataBuffer, extractedText = '') {
  const result = {
    validHeader: false,
    pageCount: 0,
    isEncrypted: false,
    hasDigitalSignatureMarkers: false,
    digitalSignatureStatus: 'NOT_PRESENT',
    qrOrVerificationUrls: [],
    metadata: {
      title: null,
      author: null,
      creator: null,
      producer: null,
      creationDate: null,
      modificationDate: null
    },
    anomalies: [],
    authenticityVerified: false
  };

  try {
    const headerSlice = dataBuffer.slice(0, 16).toString('utf8');
    result.validHeader = headerSlice.startsWith('%PDF-');
    if (!result.validHeader) {
      result.anomalies.push('Invalid PDF header signature (file does not begin with %PDF-).');
      return result;
    }

    const rawLatin = dataBuffer.toString('latin1');

    // Inspect raw PDF dictionaries for cryptographic signature markers (/Sig, /ByteRange)
    const hasSigDict = /\/Type\s*\/Sig\b/.test(rawLatin) || /\/ByteRange\s*\[/.test(rawLatin);
    const hasAcroFormSig = /\/SigFlags\b/.test(rawLatin);
    result.hasDigitalSignatureMarkers = hasSigDict || hasAcroFormSig;
    result.digitalSignatureStatus = hasSigDict
      ? 'EMBEDDED_SIGNATURE_DETECTED_UNVERIFIED'
      : 'NO_DIGITAL_SIGNATURE';

    // Extract any verification URLs / QR payload links from text or PDF URI annotations
    const uriMatches = [
      ...(extractedText.match(/https?:\/\/[^\s)>"']+/gi) || []),
      ...(rawLatin.match(/\/URI\s*\((https?:\/\/[^)]+)\)/gi) || []).map(u =>
        u.replace(/^\/URI\s*\(/i, '').replace(/\)$/, '')
      )
    ];
    result.qrOrVerificationUrls = Array.from(new Set(uriMatches)).slice(0, 10);

    // Load via pdf-lib to inspect page count and metadata safely
    const pdfDoc = await PDFDocument.load(dataBuffer, {
      ignoreEncryption: true,
      updateMetadata: false
    });

    result.pageCount = pdfDoc.getPageCount();
    result.isEncrypted = pdfDoc.isEncrypted;
    if (result.isEncrypted) {
      result.anomalies.push('PDF is encrypted or password-protected.');
    }

    const title = pdfDoc.getTitle() || null;
    const author = pdfDoc.getAuthor() || null;
    const creator = pdfDoc.getCreator() || null;
    const producer = pdfDoc.getProducer() || null;
    const creationDate = pdfDoc.getCreationDate() || null;
    const modificationDate = pdfDoc.getModificationDate() || null;

    result.metadata = {
      title,
      author,
      creator,
      producer,
      creationDate: creationDate ? creationDate.toISOString() : null,
      modificationDate: modificationDate ? modificationDate.toISOString() : null
    };

    const toolString = `${creator || ''} ${producer || ''}`.toLowerCase();
    for (const tool of SUSPICIOUS_PRODUCERS) {
      if (toolString.includes(tool)) {
        result.anomalies.push(`PDF metadata indicates editing with image/consumer PDF editor ("${producer || creator}").`);
        break;
      }
    }

    if (creationDate && modificationDate) {
      const diffHours = (modificationDate.getTime() - creationDate.getTime()) / (1000 * 60 * 60);
      if (diffHours > 24) {
        result.anomalies.push(`Document modification date is ${Math.round(diffHours)} hours after initial creation date.`);
      }
    }
  } catch (err) {
    result.anomalies.push(`PDF structural inspection error: ${err.message}`);
  }

  return result;
}

/**
 * Extracts structured vendor fields from raw PDF text.
 */
function extractStructuredFields(text) {
  const extractedFields = {
    companyName: null,
    taxNumber: null,
    gstin: null,
    cin: null,
    llpin: null,
    bankHolder: null,
    bankName: null,
    accountNumber: null,
    ifscCode: null,
    incorporationDate: null
  };

  if (!text) return extractedFields;

  // Company / Legal Name
  const companyNameMatch = text.match(
    /(?:company\s*name|legal\s*name|business\s*name|registered\s*name|name\s*of\s*company)[:\s]+([^\n\r]{2,100})/i
  );
  if (companyNameMatch) {
    extractedFields.companyName = companyNameMatch[1].trim();
  }

  // Tax Number / GSTIN
  const gstinInlineMatch = text.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b/i);
  const taxNumberMatch = text.match(
    /(?:gstin|gst\s*(?:registration\s*)?(?:number|no|#)|tax\s*(?:registration\s*)?(?:number|no|#)|vat\s*(?:number|no|#)|ein|tin)[:\s]+([A-Z0-9\-\/]{5,30})/i
  );
  if (gstinInlineMatch) {
    extractedFields.gstin = gstinInlineMatch[1].toUpperCase();
    extractedFields.taxNumber = gstinInlineMatch[1].toUpperCase();
  } else if (taxNumberMatch) {
    extractedFields.taxNumber = taxNumberMatch[1].trim().toUpperCase();
    if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(extractedFields.taxNumber)) {
      extractedFields.gstin = extractedFields.taxNumber;
    }
  }

  // CIN (21 chars) and LLPIN (7 chars)
  const cinMatch = text.match(/\b([LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6})\b/i);
  if (cinMatch) {
    extractedFields.cin = cinMatch[1].toUpperCase();
  }
  const llpinLabeledMatch = text.match(/(?:llpin|llp\s*identification\s*(?:no|number))[:\s]+([A-Z]{3}-?[0-9]{4})\b/i);
  if (llpinLabeledMatch) {
    extractedFields.llpin = llpinLabeledMatch[1].toUpperCase();
  }

  // Incorporation / Registration date
  const dateMatch = text.match(
    /(?:date\s*of\s*incorporation|registration\s*date|date\s*of\s*liability)[:\s]+([0-9A-Za-z\-\/\s,]{6,30})/i
  );
  if (dateMatch) {
    extractedFields.incorporationDate = dateMatch[1].trim();
  }

  // Bank Account Holder
  const bankHolderMatch = text.match(
    /(?:bank\s*account\s*holder(?:\s*name)?|account\s*holder(?:\s*name)?|a\/c\s*holder(?:\s*name)?|holder\s*name|name\s*on\s*account|beneficiary\s*name)[:\s]+([^\n\r]{2,100})/i
  );
  if (bankHolderMatch) {
    extractedFields.bankHolder = bankHolderMatch[1].trim();
  }

  // Bank Name
  const bankNameMatch = text.match(/(?:bank\s*name|name\s*of\s*bank)[:\s]+([^\n\r]{2,80})/i);
  if (bankNameMatch) {
    extractedFields.bankName = bankNameMatch[1].trim();
  }

  // Account Number
  const accountMatch = text.match(/(?:account\s*(?:number|no\.?|#)|a\/c\s*(?:no\.?|number))[:\s]+([A-Z0-9\-]{6,32})/i);
  if (accountMatch) {
    extractedFields.accountNumber = accountMatch[1].trim();
  }

  // IFSC Code
  const ifscLabeledMatch = text.match(/(?:ifsc(?:\s*code)?)[:\s]+([A-Z]{4}0[A-Z0-9]{6})\b/i);
  const ifscInlineMatch = text.match(/\b([A-Z]{4}0[A-Z0-9]{6})\b/);
  if (ifscLabeledMatch) {
    extractedFields.ifscCode = ifscLabeledMatch[1].toUpperCase();
  } else if (ifscInlineMatch) {
    extractedFields.ifscCode = ifscInlineMatch[1].toUpperCase();
  }

  return extractedFields;
}

/**
 * Extracts text, structured fields, SHA-256 hash, and PDF authenticity signals from a PDF file.
 * @param {string} filePath - Absolute path to the PDF file.
 */
async function extractFromPDF(filePath) {
  const emptyFields = extractStructuredFields('');

  if (!pdfParse) {
    return {
      success: false,
      text: '',
      wordCount: 0,
      sha256: null,
      fileSize: 0,
      extractedFields: emptyFields,
      authenticity: null,
      error: 'pdf-parse module not available'
    };
  }

  try {
    const resolvedPath = resolveDocumentPath(filePath);
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      return {
        success: false,
        text: '',
        wordCount: 0,
        sha256: null,
        fileSize: 0,
        extractedFields: emptyFields,
        authenticity: null,
        error: `File not found: ${filePath}`
      };
    }

    const dataBuffer = fs.readFileSync(resolvedPath);
    const sha256 = crypto.createHash('sha256').update(dataBuffer).digest('hex');
    const fileSize = dataBuffer.length;

    const data = await pdfParse(new Uint8Array(dataBuffer));
    const text = data.text || '';
    const words = text.trim().split(/\s+/).filter(w => w.length > 0);
    const wordCount = words.length;
    const authenticity = await inspectPdfAuthenticity(dataBuffer, text);

    if (wordCount < 10) {
      return {
        success: false,
        text,
        wordCount,
        sha256,
        fileSize,
        extractedFields: emptyFields,
        authenticity,
        error: 'PDF contains insufficient extractable text (may be image-only scan or blank).'
      };
    }

    const extractedFields = extractStructuredFields(text);

    return {
      success: true,
      text,
      wordCount,
      sha256,
      fileSize,
      extractedFields,
      authenticity,
      error: null
    };
  } catch (error) {
    return {
      success: false,
      text: '',
      wordCount: 0,
      sha256: null,
      fileSize: 0,
      extractedFields: emptyFields,
      authenticity: {
        validHeader: false,
        anomalies: [`Corrupted or unreadable PDF: ${error.message}`],
        authenticityVerified: false
      },
      error: error.message
    };
  }
}

/**
 * Extracts text and metadata from all uploaded vendor documents.
 */
async function extractAllDocuments(documents, uploadedFiles) {
  const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
  const results = {};

  for (const docType of docTypes) {
    const doc = documents && documents[docType];
    const fileArr = uploadedFiles && uploadedFiles[docType];

    if (!doc || !doc.path) {
      if (fileArr && fileArr.length > 0) {
        results[docType] = await extractFromPDF(fileArr[0].path);
      } else {
        results[docType] = null;
      }
      continue;
    }

    results[docType] = await extractFromPDF(doc.path);
  }

  return results;
}

module.exports = {
  extractFromPDF,
  extractAllDocuments,
  extractStructuredFields,
  inspectPdfAuthenticity
};
