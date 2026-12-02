import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Sparkles } from 'lucide-react'
import api from '../api/axios'
import PdfUploadField from '../components/PdfUploadField'

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Australia', 'Canada',
  'Germany', 'France', 'Singapore', 'UAE', 'South Africa', 'Brazil',
  'Mexico', 'Japan', 'China', 'South Korea', 'Netherlands', 'Sweden',
  'Norway', 'Denmark', 'Finland', 'New Zealand', 'Ireland', 'Other'
]

const TAX_TYPES = ['GST', 'VAT', 'EIN', 'PAN', 'TAN', 'Other']

const DEMO_SCENARIOS = [
  {
    id: 'happy',
    name: '1. Complete Valid Docs (Test Scenario)',
    badge: 'Valid Identifiers + Docs',
    badgeColor: 'bg-green-100 text-green-800',
    data: {
      companyName: 'TechNova Solutions Pvt Ltd',
      companyRegistrationNumber: 'U72200MH2019PTC123456',
      country: 'India',
      companyEmail: 'finance@technovasolutions.com',
      contactPerson: 'Priya Sharma',
      phoneNumber: '+91 98765 43210',
      taxRegistrationNumber: '27AABCT3518Q1ZW',
      taxRegistrationType: 'GST',
      bankAccountHolderName: 'TechNova Solutions Pvt Ltd',
      bankName: 'HDFC Bank',
      accountNumber: '50100234567890',
      ifscCode: 'HDFC0001234'
    },
    docUrls: {
      companyRegistrationCert: '/uploads/demo-company-cert.pdf',
      taxRegistrationCert: '/uploads/demo-tax-cert.pdf',
      bankProof: '/uploads/demo-bank-proof.pdf'
    },
    fileNames: {
      companyRegistrationCert: 'TechNova_Company_Registration.pdf',
      taxRegistrationCert: 'TechNova_GST_Certificate.pdf',
      bankProof: 'TechNova_Bank_Statement.pdf'
    }
  },
  {
    id: 'invalid-gstin',
    name: '2. Invalid GSTIN Checksum (Scenario 2)',
    badge: 'Expected: REJECTED',
    badgeColor: 'bg-red-100 text-red-800',
    data: {
      companyName: 'Apex Fake Traders Pvt Ltd',
      companyRegistrationNumber: 'U51909MH2022PTC999999',
      country: 'India',
      companyEmail: 'compliance@apexfake.example',
      contactPerson: 'Suresh Nair',
      phoneNumber: '+91 98111 22233',
      taxRegistrationNumber: '27AABCT3518Q1Z9',
      taxRegistrationType: 'GST',
      bankAccountHolderName: 'Apex Fake Traders Pvt Ltd',
      bankName: 'ICICI Bank',
      accountNumber: '987654329012',
      ifscCode: 'ICIC0001234'
    },
    docUrls: {
      companyRegistrationCert: '/uploads/demo-company-cert.pdf',
      taxRegistrationCert: '/uploads/demo-invalid-gstin-tax.pdf',
      bankProof: '/uploads/demo-abc-bank.pdf'
    },
    fileNames: {
      companyRegistrationCert: 'Apex_Registration.pdf',
      taxRegistrationCert: 'Invalid_GSTIN_Tax_Certificate.pdf',
      bankProof: 'Apex_Bank_Proof.pdf'
    }
  },
  {
    id: 'missing-doc',
    name: '3. Missing Document',
    badge: 'Expected: PENDING',
    badgeColor: 'bg-amber-100 text-amber-800',
    data: {
      companyName: 'GlobalTrade Exports Ltd',
      companyRegistrationNumber: 'U51909KA2018PTC098765',
      country: 'India',
      companyEmail: 'accounts@globaltrade.in',
      contactPerson: 'Rajan Mehta',
      phoneNumber: '+91 87654 32109',
      taxRegistrationNumber: '29AADCG5678H2Z4',
      taxRegistrationType: 'GST',
      bankAccountHolderName: 'GlobalTrade Exports Ltd',
      bankName: 'State Bank of India',
      accountNumber: '32019876543210',
      ifscCode: 'SBIN0001234'
    },
    docUrls: {
      companyRegistrationCert: '/uploads/demo-company-cert.pdf',
      taxRegistrationCert: '/uploads/demo-tax-cert.pdf'
    },
    fileNames: {
      companyRegistrationCert: 'GlobalTrade_Cert.pdf',
      taxRegistrationCert: 'GlobalTrade_GST.pdf'
    },
    allowMissingDoc: true
  },
  {
    id: 'name-mismatch',
    name: '4. Company Name Mismatch',
    badge: 'Expected: PENDING',
    badgeColor: 'bg-amber-100 text-amber-800',
    data: {
      companyName: 'ABC Technologies Pvt Ltd',
      companyRegistrationNumber: 'U72200DL2020PTC345678',
      country: 'India',
      companyEmail: 'finance@abctech.in',
      contactPerson: 'Amit Kumar',
      phoneNumber: '+91 99887 76655',
      taxRegistrationNumber: '07AABCA1234B1ZJ',
      taxRegistrationType: 'GST',
      bankAccountHolderName: 'ABC Technologies Pvt Ltd',
      bankName: 'ICICI Bank',
      accountNumber: '123456789012',
      ifscCode: 'ICIC0001234'
    },
    docUrls: {
      companyRegistrationCert: '/uploads/demo-abc-cert.pdf',
      taxRegistrationCert: '/uploads/demo-abc-tax.pdf',
      bankProof: '/uploads/demo-abc-bank.pdf'
    },
    fileNames: {
      companyRegistrationCert: 'XYZ_Technologies_Cert.pdf',
      taxRegistrationCert: 'ABC_GST_Certificate.pdf',
      bankProof: 'ABC_ICICI_Bank_Proof.pdf'
    }
  },
  {
    id: 'bank-mismatch',
    name: '5. Bank Account Name Mismatch',
    badge: 'Expected: PENDING',
    badgeColor: 'bg-amber-100 text-amber-800',
    data: {
      companyName: 'Sunrise Enterprises Ltd',
      companyRegistrationNumber: 'U51909WB2017PTC234567',
      country: 'India',
      companyEmail: 'billing@sunriseent.com',
      contactPerson: 'Meera Joshi',
      phoneNumber: '+91 88990 01122',
      taxRegistrationNumber: '19AABCS9012E1ZI',
      taxRegistrationType: 'GST',
      bankAccountHolderName: 'XYZ Enterprises',
      bankName: 'Punjab National Bank',
      accountNumber: '4567890123456789',
      ifscCode: 'PUNB0012345'
    },
    docUrls: {
      companyRegistrationCert: '/uploads/demo-company-cert.pdf',
      taxRegistrationCert: '/uploads/demo-tax-cert.pdf',
      bankProof: '/uploads/demo-sunrise-bank.pdf'
    },
    fileNames: {
      companyRegistrationCert: 'Sunrise_Incorporation.pdf',
      taxRegistrationCert: 'Sunrise_GST.pdf',
      bankProof: 'XYZ_Enterprises_Bank_Proof.pdf'
    }
  }
]

function FormSection({ title, children }) {
  return (
    <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
      <h2 className="text-base font-semibold text-gray-800 mb-4 pb-3 border-b border-gray-100">{title}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{children}</div>
    </div>
  )
}

function Field({ label, error, required, children, fullWidth }) {
  return (
    <div className={fullWidth ? 'md:col-span-2' : ''}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}

const inputClass = (hasError) =>
  `w-full px-3 py-2 rounded-md border text-sm focus:outline-none focus:ring-2 focus:ring-navy-600 transition-colors ${
    hasError ? 'border-red-400 bg-red-50' : 'border-gray-300 focus:border-transparent'
  }`

export default function SubmitVendor() {
  const navigate = useNavigate()
  const [form, setForm] = useState({
    companyName: '', companyRegistrationNumber: '', country: '', companyEmail: '', contactPerson: '', phoneNumber: '',
    taxRegistrationNumber: '', taxRegistrationType: '',
    bankAccountHolderName: '', bankName: '', accountNumber: '', ifscCode: ''
  })
  const [files, setFiles] = useState({ companyRegistrationCert: null, taxRegistrationCert: null, bankProof: null })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [allowMissingDocOverride, setAllowMissingDocOverride] = useState(false)
  const [activeScenarioId, setActiveScenarioId] = useState(null)

  const handleChange = (e) => {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: null }))
  }

  const handleFile = (e) => {
    const { name, files: f } = e.target
    setFiles(prev => ({ ...prev, [name]: f[0] || null }))
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: null }))
  }

  const clearFile = (name) => {
    setFiles(prev => ({ ...prev, [name]: null }))
  }

  const loadScenario = async (scenario) => {
    setActiveScenarioId(scenario.id)
    setForm({ companyRegistrationNumber: '', ...scenario.data })
    setErrors({})
    setAllowMissingDocOverride(!!scenario.allowMissingDoc)

    const newFiles = { companyRegistrationCert: null, taxRegistrationCert: null, bankProof: null }
    for (const [key, url] of Object.entries(scenario.docUrls)) {
      try {
        const response = await fetch(url)
        const contentType = (response.headers.get('content-type') || '').toLowerCase()
        if (response.ok && (contentType.includes('pdf') || contentType.includes('octet-stream'))) {
          const blob = await response.blob()
          const fileName = scenario.fileNames[key] || `${key}.pdf`
          newFiles[key] = new File([blob], fileName, { type: 'application/pdf' })
        }
      } catch (e) {
        console.warn('Could not auto-fetch demo PDF:', e)
      }
    }
    setFiles(newFiles)
  }

  const validate = () => {
    const errs = {}
    if (!form.companyName.trim()) errs.companyName = 'Company name is required'
    if (!form.country) errs.country = 'Country is required'
    if (!form.companyEmail.trim()) {
      errs.companyEmail = 'Email is required'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.companyEmail)) {
      errs.companyEmail = 'Enter a valid email address'
    }
    if (!form.contactPerson.trim()) errs.contactPerson = 'Contact person is required'
    if (!form.phoneNumber.trim()) errs.phoneNumber = 'Phone number is required'
    if (!form.taxRegistrationNumber.trim()) errs.taxRegistrationNumber = 'Tax registration number is required'
    if (!form.taxRegistrationType) errs.taxRegistrationType = 'Tax type is required'
    if (!form.bankAccountHolderName.trim()) errs.bankAccountHolderName = 'Account holder name is required'
    if (!form.bankName.trim()) errs.bankName = 'Bank name is required'
    if (!form.accountNumber.trim()) errs.accountNumber = 'Account number is required'

    if (!allowMissingDocOverride) {
      if (!files.companyRegistrationCert) errs.companyRegistrationCert = 'Company registration certificate required'
      if (!files.taxRegistrationCert) errs.taxRegistrationCert = 'Tax registration certificate required'
      if (!files.bankProof) errs.bankProof = 'Bank proof document required'
    }

    return errs
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length > 0) {
      setErrors(errs)
      return
    }

    setSubmitting(true)
    setSubmitError(null)

    const formData = new FormData()
    Object.entries(form).forEach(([k, v]) => formData.append(k, v))
    Object.entries(files).forEach(([k, v]) => { if (v) formData.append(k, v) })

    try {
      const res = await api.post('/vendors/submit', formData)
      // Navigate immediately to the live 10-stage workflow execution view
      navigate(`/vendors/${res.data.vendorId}/workflow`)
    } catch (err) {
      setSubmitError(err.response?.data?.message || err.response?.data?.error || 'Submission failed. Please try again.')
      setSubmitting(false)
    }
  }

  const resetForm = () => {
    setForm({
      companyName: '', companyRegistrationNumber: '', country: '', companyEmail: '', contactPerson: '', phoneNumber: '',
      taxRegistrationNumber: '', taxRegistrationType: '',
      bankAccountHolderName: '', bankName: '', accountNumber: '', ifscCode: ''
    })
    setFiles({ companyRegistrationCert: null, taxRegistrationCert: null, bankProof: null })
    setErrors({})
    setSubmitError(null)
    setAllowMissingDocOverride(false)
    setActiveScenarioId(null)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl mx-auto pb-10">
      {/* Top Banner: Quick Load Demo Scenarios */}
      <div className="bg-gradient-to-r from-navy-50 to-blue-50 border border-blue-200/70 rounded-xl p-4 shadow-xs">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-700" />
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
              Case Study Test Scenario Loaders
            </h3>
          </div>
          <span className="text-[11px] text-gray-500">
            Auto-fills fields & attaches sample PDFs (clickable to preview)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
          {DEMO_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => loadScenario(sc)}
              className={`p-2 rounded-lg text-left border transition-all text-xs flex flex-col justify-between ${
                activeScenarioId === sc.id
                  ? 'bg-white border-blue-600 shadow-sm ring-1 ring-blue-600'
                  : 'bg-white/80 hover:bg-white border-gray-200'
              }`}
            >
              <span className="font-semibold text-gray-800">{sc.name}</span>
              <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium w-fit ${sc.badgeColor}`}>
                {sc.badge}
              </span>
            </button>
          ))}
        </div>
      </div>

      {submitting && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-center gap-3 text-blue-700">
          <div className="animate-spin w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full flex-shrink-0" />
          <div>
            <p className="text-sm font-medium">Submitting application and starting live 10-stage workflow...</p>
            <p className="text-xs text-blue-600">Redirecting to the live execution monitor.</p>
          </div>
        </div>
      )}

      {submitError && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center gap-3 text-red-700">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm">{submitError}</p>
        </div>
      )}

      {/* Section 1: Company Information */}
      <FormSection title="Company Information">
        <Field label="Company Name" error={errors.companyName} required>
          <input
            name="companyName"
            value={form.companyName}
            onChange={handleChange}
            className={inputClass(errors.companyName)}
            placeholder="Acme Corporation Pvt Ltd"
          />
        </Field>
        <Field label="Company Registration Number (CIN / LLPIN)" error={errors.companyRegistrationNumber}>
          <input
            name="companyRegistrationNumber"
            value={form.companyRegistrationNumber}
            onChange={handleChange}
            className={inputClass(errors.companyRegistrationNumber)}
            placeholder="U72200MH2019PTC123456 or AAA-1234"
          />
        </Field>
        <Field label="Country" error={errors.country} required>
          <select
            name="country"
            value={form.country}
            onChange={handleChange}
            className={inputClass(errors.country)}
          >
            <option value="">Select country</option>
            {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Company Email" error={errors.companyEmail} required>
          <input
            name="companyEmail"
            type="email"
            value={form.companyEmail}
            onChange={handleChange}
            className={inputClass(errors.companyEmail)}
            placeholder="billing@company.com"
          />
        </Field>
        <Field label="Contact Person" error={errors.contactPerson} required>
          <input
            name="contactPerson"
            value={form.contactPerson}
            onChange={handleChange}
            className={inputClass(errors.contactPerson)}
            placeholder="Jane Doe"
          />
        </Field>
        <Field label="Phone Number" error={errors.phoneNumber} required>
          <input
            name="phoneNumber"
            value={form.phoneNumber}
            onChange={handleChange}
            className={inputClass(errors.phoneNumber)}
            placeholder="+91 98765 43210"
          />
        </Field>
      </FormSection>

      {/* Section 2: Tax Information */}
      <FormSection title="Tax Information">
        <Field label="Tax Registration Number (GSTIN / Tax ID)" error={errors.taxRegistrationNumber} required>
          <input
            name="taxRegistrationNumber"
            value={form.taxRegistrationNumber}
            onChange={handleChange}
            className={inputClass(errors.taxRegistrationNumber)}
            placeholder="27AABCT3518Q1ZW"
          />
        </Field>
        <Field label="Tax Registration Type" error={errors.taxRegistrationType} required>
          <select
            name="taxRegistrationType"
            value={form.taxRegistrationType}
            onChange={handleChange}
            className={inputClass(errors.taxRegistrationType)}
          >
            <option value="">Select type</option>
            {TAX_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
      </FormSection>

      {/* Section 3: Bank Information */}
      <FormSection title="Bank Information">
        <Field label="Account Holder Name" error={errors.bankAccountHolderName} required>
          <input
            name="bankAccountHolderName"
            value={form.bankAccountHolderName}
            onChange={handleChange}
            className={inputClass(errors.bankAccountHolderName)}
            placeholder="Name as on bank account"
          />
        </Field>
        <Field label="Bank Name" error={errors.bankName} required>
          <input
            name="bankName"
            value={form.bankName}
            onChange={handleChange}
            className={inputClass(errors.bankName)}
            placeholder="HDFC Bank"
          />
        </Field>
        <Field label="Account Number" error={errors.accountNumber} required>
          <input
            name="accountNumber"
            value={form.accountNumber}
            onChange={handleChange}
            className={inputClass(errors.accountNumber)}
            placeholder="000123456789"
          />
        </Field>
        {(form.country === 'India' || form.taxRegistrationType === 'GST' || form.taxRegistrationType === 'PAN') && (
          <Field label="IFSC Code" error={errors.ifscCode}>
            <input
              name="ifscCode"
              value={form.ifscCode}
              onChange={handleChange}
              className={inputClass(errors.ifscCode)}
              placeholder="HDFC0001234"
            />
          </Field>
        )}
      </FormSection>

      {/* Section 4: Documents */}
      <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
          <h2 className="text-base font-semibold text-gray-800">Verification Documents (PDF)</h2>
          <span className="text-xs text-gray-400">Click uploaded filename to preview</span>
        </div>

        {allowMissingDocOverride && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
            <span><strong>Edge Case Testing Mode:</strong> Bank proof is intentionally missing to test pipeline handling.</span>
            <button
              type="button"
              onClick={() => setAllowMissingDocOverride(false)}
              className="text-xs font-semibold underline text-amber-900"
            >
              Enforce all docs
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4">
          <PdfUploadField
            label="Company Registration Certificate (PDF)"
            name="companyRegistrationCert"
            file={files.companyRegistrationCert}
            onChange={handleFile}
            error={errors.companyRegistrationCert}
            onClear={() => clearFile('companyRegistrationCert')}
          />
          <PdfUploadField
            label="Tax Registration Certificate (PDF)"
            name="taxRegistrationCert"
            file={files.taxRegistrationCert}
            onChange={handleFile}
            error={errors.taxRegistrationCert}
            onClear={() => clearFile('taxRegistrationCert')}
          />
          <PdfUploadField
            label="Bank Proof (PDF)"
            name="bankProof"
            file={files.bankProof}
            onChange={handleFile}
            error={errors.bankProof}
            onClear={() => clearFile('bankProof')}
          />
        </div>
      </div>

      {/* Submit */}
      <div className="flex items-center justify-between pb-4">
        <button
          type="button"
          onClick={resetForm}
          className="px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-700"
        >
          Clear Form
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-8 py-3 rounded-lg text-white font-medium text-sm shadow-sm hover:opacity-90 transition-opacity disabled:opacity-50"
          style={{ backgroundColor: '#1e3a5f' }}
        >
          {submitting ? 'Starting Verification Workflow...' : 'Submit & Run Live Verification'}
        </button>
      </div>
    </form>
  )
}
