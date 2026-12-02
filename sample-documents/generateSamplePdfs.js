const fs = require('fs');
const path = require('path');
const PDFDocument = require(path.join(__dirname, '../backend/node_modules/pdfkit/js/pdfkit.js'));

function createPdf(lines, outputPath) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const writeStream = fs.createWriteStream(outputPath);

    doc.pipe(writeStream);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i === 0) {
        doc.fontSize(16).fillColor('#1e3a5f').text(line, { align: 'center' });
        doc.moveDown(0.5);
      } else if (i === 1) {
        doc.fontSize(12).fillColor('#4b5563').text(line, { align: 'center' });
        doc.moveDown(1);
      } else {
        doc.fontSize(10).fillColor('#1f2937').text(line);
        doc.moveDown(0.4);
      }
    }

    doc.end();

    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
  });
}

async function main() {
  const outputDir = path.join(__dirname, 'files');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 1. Valid Company Registration Certificate (valid 21-char CIN)
  const validCompanyCert = [
    'GOVERNMENT OF INDIA - MINISTRY OF CORPORATE AFFAIRS',
    'CERTIFICATE OF INCORPORATION',
    'Corporate Identification Number: U72200MH2019PTC123456',
    'Company Name: TechNova Solutions Private Limited',
    'Registration Date: 15-03-2019',
    'Registered Office: 402 Tech Park, Andheri East, Mumbai, Maharashtra 400069',
    'I hereby certify that TechNova Solutions Private Limited is incorporated under the Companies Act 2013.',
    'Given under my hand at Mumbai this fifteenth day of March two thousand nineteen.'
  ];

  // 2. Valid Tax Registration Certificate (Valid Mod-36 GSTIN: 27AABCT3518Q1ZW)
  const validTaxCert = [
    'GOVERNMENT OF INDIA - GOODS AND SERVICES TAX',
    'REGISTRATION CERTIFICATE',
    'Tax Registration Number: 27AABCT3518Q1ZW',
    'Legal Name: TechNova Solutions Private Limited',
    'Company Name: TechNova Solutions Private Limited',
    'Trade Name: TechNova Solutions',
    'Constitution of Business: Private Limited Company',
    'Date of Liability: 01-04-2019',
    'Period of Validity: From 01-04-2019 To Continuous',
    'Type of Registration: Regular'
  ];

  // 3. Valid Bank Proof
  const validBankProof = [
    'HDFC BANK LIMITED - ACCOUNT VERIFICATION LETTER',
    'BANK ACCOUNT CONFIRMATION',
    'Date: 10-10-2023',
    'This is to certify that the bank account details are as follows:',
    'Bank Account Holder Name: TechNova Solutions Pvt Ltd',
    'Company Name: TechNova Solutions Pvt Ltd',
    'Account Number: 50100234567890',
    'Account Type: Current Account',
    'Bank Name: HDFC Bank',
    'IFSC Code: HDFC0001234',
    'Branch: Andheri West Branch, Mumbai',
    'Account Status: Active and in good standing'
  ];

  // 4. Mismatched Company Certificate (Submitted: ABC Technologies Pvt Ltd, Doc: XYZ Technologies Pvt Ltd)
  const mismatchedCompanyCert = [
    'GOVERNMENT OF INDIA - MINISTRY OF CORPORATE AFFAIRS',
    'CERTIFICATE OF INCORPORATION',
    'CIN: U72200DL2020PTC345678',
    'Company Name: XYZ Technologies Pvt Ltd',
    'Registration Date: 05-06-2020',
    'Registered Office: Connaught Place, New Delhi 110001',
    'This certifies that XYZ Technologies Pvt Ltd is duly incorporated under the Companies Act.'
  ];

  // 5. Mismatched Bank Proof (Bank Holder: XYZ Enterprises)
  const mismatchedBankProof = [
    'PUNJAB NATIONAL BANK - ACCOUNT CONFIRMATION',
    'BANK PROOF DOCUMENT',
    'Date: 12-08-2023',
    'Bank Account Holder Name: XYZ Enterprises',
    'Account Number: 4567890123456789',
    'Bank Name: Punjab National Bank',
    'IFSC Code: PUNB0012345',
    'Branch: Salt Lake, Sector V, Kolkata',
    'Status: Active'
  ];

  // 6. ABC Technologies Tax Certificate (Valid Mod-36 GSTIN: 07AABCA1234B1ZJ)
  const abcTaxCert = [
    'GOVERNMENT OF INDIA - GOODS AND SERVICES TAX',
    'REGISTRATION CERTIFICATE',
    'Tax Registration Number: 07AABCA1234B1ZJ',
    'Company Name: ABC Technologies Pvt Ltd',
    'Legal Name: ABC Technologies Pvt Ltd',
    'Type: GST Regular',
    'Date: 01-07-2020'
  ];

  // 7. ABC Technologies Bank Proof
  const abcBankProof = [
    'ICICI BANK LIMITED - BANK ACCOUNT CONFIRMATION',
    'BANK PROOF DOCUMENT',
    'Bank Account Holder Name: ABC Technologies Pvt Ltd',
    'Company Name: ABC Technologies Pvt Ltd',
    'Bank Name: ICICI Bank',
    'Account Number: 123456789012',
    'IFSC Code: ICIC0001234',
    'Branch: CP Branch, New Delhi'
  ];

  // 8. Invalid GSTIN Checksum Tax Certificate (Scenario 2)
  const invalidGstinTaxCert = [
    'GOVERNMENT OF INDIA - GOODS AND SERVICES TAX',
    'REGISTRATION CERTIFICATE',
    'Tax Registration Number: 27AABCT3518Q1Z9',
    'Legal Name: Apex Fake Traders Pvt Ltd',
    'Company Name: Apex Fake Traders Pvt Ltd',
    'Type: GST Regular',
    'Date: 01-01-2024'
  ];

  // 9. Empty / Minimal PDF (fewer than 10 words)
  const unreadablePdf = [
    'SCAN ONLY'
  ];

  const filesToGenerate = [
    { name: '1_Valid_Company_Registration.pdf', lines: validCompanyCert },
    { name: '1_Valid_Tax_Certificate.pdf', lines: validTaxCert },
    { name: '1_Valid_Bank_Proof.pdf', lines: validBankProof },
    { name: '2_Mismatched_Company_Cert_XYZ.pdf', lines: mismatchedCompanyCert },
    { name: '4_Mismatched_Bank_Proof_XYZ_Enterprises.pdf', lines: mismatchedBankProof },
    { name: 'ABC_Tax_Certificate.pdf', lines: abcTaxCert },
    { name: 'ABC_Bank_Proof.pdf', lines: abcBankProof },
    { name: 'Invalid_GSTIN_Tax_Certificate.pdf', lines: invalidGstinTaxCert },
    { name: 'Unreadable_Minimal_Doc.pdf', lines: unreadablePdf }
  ];

  console.log('Generating valid PDF files with pdfkit...');
  for (const f of filesToGenerate) {
    const filePath = path.join(outputDir, f.name);
    await createPdf(f.lines, filePath);
    console.log(` Created: ${f.name}`);
  }

  const backendUploads = path.join(__dirname, '..', 'backend', 'uploads');
  if (!fs.existsSync(backendUploads)) {
    fs.mkdirSync(backendUploads, { recursive: true });
  }

  fs.copyFileSync(path.join(outputDir, '1_Valid_Company_Registration.pdf'), path.join(backendUploads, 'demo-company-cert.pdf'));
  fs.copyFileSync(path.join(outputDir, '1_Valid_Tax_Certificate.pdf'), path.join(backendUploads, 'demo-tax-cert.pdf'));
  fs.copyFileSync(path.join(outputDir, '1_Valid_Bank_Proof.pdf'), path.join(backendUploads, 'demo-bank-proof.pdf'));
  fs.copyFileSync(path.join(outputDir, '2_Mismatched_Company_Cert_XYZ.pdf'), path.join(backendUploads, 'demo-abc-cert.pdf'));
  fs.copyFileSync(path.join(outputDir, 'ABC_Tax_Certificate.pdf'), path.join(backendUploads, 'demo-abc-tax.pdf'));
  fs.copyFileSync(path.join(outputDir, 'ABC_Bank_Proof.pdf'), path.join(backendUploads, 'demo-abc-bank.pdf'));
  fs.copyFileSync(path.join(outputDir, '4_Mismatched_Bank_Proof_XYZ_Enterprises.pdf'), path.join(backendUploads, 'demo-sunrise-bank.pdf'));
  fs.copyFileSync(path.join(outputDir, 'Invalid_GSTIN_Tax_Certificate.pdf'), path.join(backendUploads, 'demo-invalid-gstin-tax.pdf'));

  console.log('Sample PDFs regenerated and copied to backend/uploads successfully.');
}

main().catch(console.error);
