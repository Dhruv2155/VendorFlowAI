const { GoogleGenerativeAI } = require('@google/generative-ai');
const { maskAccountNumber } = require('./identifierValidationService');

const UNAVAILABLE_RESPONSE = {
  verificationStatus: 'UNAVAILABLE',
  confidence: 0,
  matchedFields: [],
  mismatchedFields: [],
  issues: ['AI verification service temporarily unavailable'],
  explanation: 'Gemini AI is currently unavailable. This submission requires manual review.'
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getGeminiApiKey() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') return null;
  return apiKey;
}

function buildPrompt(vendorData, extractionResults) {
  let docsSection = '';

  const docTypes = ['companyRegistrationCert', 'taxRegistrationCert', 'bankProof'];
  for (const docType of docTypes) {
    const result = extractionResults && extractionResults[docType];
    if (result && result.success && result.text) {
      docsSection += `--- ${docType} ---\n${result.text.substring(0, 3000)}\n\n`;
    } else if (result && !result.success) {
      docsSection += `--- ${docType} ---\nNo text extracted (${result.error || 'extraction failed'})\n\n`;
    } else {
      docsSection += `--- ${docType} ---\nDocument not provided\n\n`;
    }
  }

  const maskedAcct = maskAccountNumber(vendorData.accountNumber);

  return `You are a vendor data verification assistant.

SUBMITTED VENDOR INFORMATION:
Company Name: ${vendorData.companyName}
Company Registration Number (CIN/LLPIN): ${vendorData.companyRegistrationNumber || 'Not provided'}
Tax Registration Number: ${vendorData.taxRegistrationNumber}
Tax Registration Type: ${vendorData.taxRegistrationType}
Bank Account Holder Name: ${vendorData.bankAccountHolderName}
Bank Name: ${vendorData.bankName}
Account Number (Masked): ${maskedAcct}
IFSC Code: ${vendorData.ifscCode || 'Not provided'}
Contact Person: ${vendorData.contactPerson}
Email: ${vendorData.companyEmail}
Country: ${vendorData.country}

EXTRACTED DOCUMENT INFORMATION:
${docsSection}

INSTRUCTIONS:
1. Compare the submitted vendor information with the information found in the documents.
2. Identify any inconsistencies, mismatches, or missing information.
3. Do NOT claim to verify the legitimacy of a company or the ownership of a bank account.
4. Focus only on cross-referencing the information provided above.
5. Return ONLY a valid JSON object with this exact structure (no markdown, no extra text):
{
  "verificationStatus": "MATCHED or MISMATCHED or UNCERTAIN",
  "confidence": <integer 0-100>,
  "matchedFields": ["list of fields that match across submission and documents"],
  "mismatchedFields": ["list of fields with inconsistencies"],
  "issues": ["list of specific issues found"],
  "explanation": "clear explanation of verification result"
}

If documents have little or no extractable text, return UNCERTAIN with explanation that documents could not be verified.`;
}

function parseGeminiResponse(text) {
  let cleaned = text.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const parsed = JSON.parse(cleaned);

  const validStatuses = ['MATCHED', 'MISMATCHED', 'UNCERTAIN'];
  if (!validStatuses.includes(parsed.verificationStatus)) {
    throw new Error(`Invalid verificationStatus: ${parsed.verificationStatus}`);
  }

  return {
    verificationStatus: parsed.verificationStatus,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0,
    matchedFields: Array.isArray(parsed.matchedFields) ? parsed.matchedFields : [],
    mismatchedFields: Array.isArray(parsed.mismatchedFields) ? parsed.mismatchedFields : [],
    issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    explanation: typeof parsed.explanation === 'string' ? parsed.explanation : ''
  };
}

async function generateWithFallbackModels(apiKey, prompt) {
  const genAI = new GoogleGenerativeAI(apiKey);
  const models = ['gemini-2.5-flash', 'gemini-1.5-flash'];
  let lastError = null;

  for (const modelName of models) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await Promise.race([
        model.generateContent(prompt),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Gemini request timed out after 30s')), 30000))
      ]);
      const response = await result.response;
      return response.text();
    } catch (err) {
      lastError = err;
      const isModelNotFound = err.message && (err.message.includes('404') || err.message.toLowerCase().includes('not found'));
      if (!isModelNotFound) {
        throw err;
      }
    }
  }

  throw lastError;
}

/**
 * Verifies vendor data cross-consistency using Gemini AI.
 */
async function verifyVendorWithGemini(vendorData, extractionResults) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    console.warn('Gemini API key not configured. Skipping AI verification.');
    return {
      verificationStatus: 'UNAVAILABLE',
      confidence: 0,
      matchedFields: [],
      mismatchedFields: [],
      issues: ['Gemini API key not configured'],
      explanation: 'AI verification is not configured. This submission requires manual review.'
    };
  }

  const prompt = buildPrompt(vendorData, extractionResults);
  let attempt = 0;

  while (attempt < 2) {
    try {
      const text = await generateWithFallbackModels(apiKey, prompt);
      return parseGeminiResponse(text);
    } catch (error) {
      attempt++;
      console.error(`Gemini verification attempt ${attempt} failed:`, error.message);

      if (attempt < 2) {
        const isTransient = error.message && (
          error.message.includes('ECONNRESET') ||
          error.message.includes('ETIMEDOUT') ||
          error.message.includes('ENOTFOUND') ||
          error.message.includes('fetch') ||
          error.message.includes('network') ||
          error.message.includes('timed out')
        );
        if (isTransient) {
          await sleep(1500);
          continue;
        }
      }
      return UNAVAILABLE_RESPONSE;
    }
  }

  return UNAVAILABLE_RESPONSE;
}

/**
 * Uses Gemini to write an understandable explanation and actionable vendor follow-up message
 * strictly grounded in the structured verification outputs (never inventing or overriding facts).
 */
async function generateExplainableCommunicationWithGemini({
  vendor,
  gstResult,
  companyRegResult,
  bankResult,
  crossDocumentResult,
  fraudAnalysis,
  decisionResult
}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  const structuredFacts = {
    applicationId: vendor.applicationId,
    companyName: vendor.companyName,
    contactPerson: vendor.contactPerson,
    finalDecision: decisionResult.decision,
    decisionExplanation: decisionResult.explanation,
    decisionReasons: decisionResult.reasons,
    gstStatus: gstResult?.status,
    gstDiscrepancies: gstResult?.discrepancies || [],
    companyRegStatus: companyRegResult?.status,
    companyRegDiscrepancies: companyRegResult?.discrepancies || [],
    bankStatus: bankResult?.status,
    bankDiscrepancies: bankResult?.discrepancies || [],
    crossDocumentDiscrepancies: [
      ...(crossDocumentResult?.criticalDiscrepancies || []),
      ...(crossDocumentResult?.ambiguousDiscrepancies || [])
    ],
    fraudFlags: (fraudAnalysis?.flags || []).map(f => f.message)
  };

  const prompt = `You are an enterprise vendor onboarding analyst assistant.
Based STRICTLY on the verified JSON facts below, produce a concise, clear explanation and a polite vendor follow-up email draft.

RULES:
- NEVER invent verification results or claim an unconfigured/pending check passed.
- NEVER override the finalDecision provided in the facts.
- NEVER include raw bank account numbers or API secrets.
- Return ONLY valid JSON matching:
{
  "summaryExplanation": "2-3 sentence clear summary for procurement staff",
  "missingOrActionItems": ["clear bullet list of what the vendor must provide or fix"],
  "followUpSubject": "concise email subject referencing Application ID and Company Name",
  "followUpMessage": "polite, actionable message addressed to the contact person explaining exact issues and next steps"
}

FACTS:
${JSON.stringify(structuredFacts, null, 2)}`;

  try {
    const text = await generateWithFallbackModels(apiKey, prompt);
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (!parsed.followUpMessage || !parsed.followUpSubject) return null;
    return {
      summaryExplanation: String(parsed.summaryExplanation || ''),
      missingOrActionItems: Array.isArray(parsed.missingOrActionItems) ? parsed.missingOrActionItems : [],
      followUpSubject: String(parsed.followUpSubject),
      followUpMessage: String(parsed.followUpMessage),
      generatedBy: 'gemini'
    };
  } catch (err) {
    console.warn('Gemini communication generation fallback:', err.message);
    return null;
  }
}

module.exports = {
  verifyVendorWithGemini,
  generateExplainableCommunicationWithGemini
};
