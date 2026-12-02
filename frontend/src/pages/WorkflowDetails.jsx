import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Loader2,
  ChevronDown,
  ChevronRight,
  FileText,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Send,
  Upload,
  History
} from 'lucide-react'
import api from '../api/axios'
import StatusBadge from '../components/StatusBadge'
import LoadingSpinner from '../components/LoadingSpinner'
import PdfPreviewModal from '../components/PdfPreviewModal'
import PdfUploadField from '../components/PdfUploadField'

function getStatusIcon(status) {
  switch (status) {
    case 'SUCCESS':
      return <CheckCircle2 className="w-5 h-5 text-green-600" />
    case 'WARNING':
    case 'MANUAL_REVIEW':
      return <AlertTriangle className="w-5 h-5 text-amber-500" />
    case 'FAILED':
      return <XCircle className="w-5 h-5 text-red-600" />
    case 'RUNNING':
      return <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
    case 'PENDING':
    default:
      return <Clock className="w-5 h-5 text-gray-400" />
  }
}

function formatDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt) return null
  const ms = new Date(completedAt) - new Date(startedAt)
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(2)}s`
}

function getUploadedDocumentUrl(doc) {
  if (!doc) return null
  if (doc.filename) {
    return `/uploads/${encodeURIComponent(doc.filename)}`
  }
  if (doc.path) {
    const match = doc.path.match(/(?:^|[\\/])uploads[\\/](.+)$/i)
    if (match && match[1]) {
      return `/uploads/${encodeURIComponent(match[1])}`
    }
  }
  return null
}

function LayerDistinctionRow({ label, value }) {
  return (
    <div className="flex items-center justify-between text-[11px] py-0.5">
      <span className="text-gray-500">{label}</span>
      <span className={`font-medium ${value === true ? 'text-green-700' : value === false ? 'text-gray-500' : 'text-gray-400'}`}>
        {value === true ? 'Yes' : value === false ? 'No' : 'N/A'}
      </span>
    </div>
  )
}

function VerificationCheckCard({ title, check }) {
  if (!check) return null
  const layers = check.fourLayerDistinction || {}

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100">
        <h4 className="text-xs font-bold text-gray-900">{title}</h4>
        <StatusBadge status={check.status || 'PENDING'} />
      </div>

      <div className="text-[11px] text-gray-600 space-y-1">
        <div className="flex justify-between">
          <span className="text-gray-400">Provider</span>
          <span className="font-mono font-medium text-gray-700">{check.provider || 'unconfigured'}</span>
        </div>
        {check.referenceId && (
          <div className="flex justify-between">
            <span className="text-gray-400">Reference ID</span>
            <span className="font-mono text-gray-700">{check.referenceId}</span>
          </div>
        )}
      </div>

      {check.explanation && (
        <p className="text-xs text-gray-700 bg-gray-50 p-2 rounded border border-gray-100 leading-relaxed">
          {check.explanation}
        </p>
      )}

      {check.details && Object.keys(check.details).length > 0 && (
        <div className="text-[11px] space-y-1 pt-1">
          {check.details.legalName && (
            <div><span className="text-gray-400">Official Name: </span><span className="font-medium text-gray-800">{check.details.legalName}</span></div>
          )}
          {check.details.companyName && (
            <div><span className="text-gray-400">MCA Name: </span><span className="font-medium text-gray-800">{check.details.companyName}</span></div>
          )}
          {check.details.nameAtBank && (
            <div><span className="text-gray-400">Name at Bank: </span><span className="font-medium text-gray-800">{check.details.nameAtBank}</span></div>
          )}
          {(check.details.status || check.details.companyStatus || check.details.accountStatus) && (
            <div>
              <span className="text-gray-400">Registry Status: </span>
              <span className="font-medium text-gray-800">{check.details.status || check.details.companyStatus || check.details.accountStatus}</span>
            </div>
          )}
          {check.details.ifscDetails?.bank && (
            <div>
              <span className="text-gray-400">IFSC Bank: </span>
              <span className="font-medium text-gray-800">{check.details.ifscDetails.bank} ({check.details.ifscDetails.branch})</span>
            </div>
          )}
        </div>
      )}

      <div className="pt-2 border-t border-gray-100">
        <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1">
          Four-Layer Verification Status
        </div>
        <LayerDistinctionRow label="Extracted from Document" value={layers.extractedFromDocument} />
        <LayerDistinctionRow label="Matched Vendor Form" value={layers.matchedForm} />
        <LayerDistinctionRow label="Externally Verified" value={layers.verifiedAgainstExternalSource} />
        <LayerDistinctionRow label="Document Authenticity Verified" value={layers.documentAuthenticityVerified} />
      </div>

      {check.discrepancies?.length > 0 && (
        <ul className="pt-1 space-y-1">
          {check.discrepancies.map((d, i) => (
            <li key={i} className="text-[11px] text-red-700 bg-red-50 px-2 py-1 rounded">
              • {d}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function WorkflowDetails() {
  const { id } = useParams()
  const [vendor, setVendor] = useState(null)
  const [workflow, setWorkflow] = useState(null)
  const [workflowRuns, setWorkflowRuns] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [expandedSteps, setExpandedSteps] = useState({})
  const [refreshing, setRefreshing] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)

  // Admin & Communication state
  const [adminNotes, setAdminNotes] = useState('')
  const [adminBusy, setAdminBusy] = useState(false)
  const [actionFeedback, setActionFeedback] = useState(null)

  const [commSubject, setCommSubject] = useState('')
  const [commBody, setCommBody] = useState('')
  const [commBusy, setCommBusy] = useState(false)

  // Document Resubmission state
  const [showResubmit, setShowResubmit] = useState(false)
  const [resubmitFiles, setResubmitFiles] = useState({
    companyRegistrationCert: null,
    taxRegistrationCert: null,
    bankProof: null
  })
  const [resubmitBusy, setResubmitBusy] = useState(false)

  const sseRef = useRef(null)
  const pollingRef = useRef(null)

  const syncCommFields = (v) => {
    if (!v) return
    setCommSubject(v.communication?.draftSubject || '')
    setCommBody(v.communication?.draftMessage || '')
  }

  const fetchData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true)
    try {
      const [vendorRes, workflowRes, runsRes] = await Promise.all([
        api.get(`/vendors/${id}`),
        api.get(`/vendors/${id}/workflow`).catch(() => ({ data: null })),
        api.get(`/vendors/${id}/workflows`).catch(() => ({ data: { workflows: [] } }))
      ])

      setVendor(vendorRes.data)
      setWorkflow(workflowRes.data)
      setWorkflowRuns(runsRes.data?.workflows || [])
      syncCommFields(vendorRes.data)
      setError(null)
      return workflowRes.data
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load workflow details.')
      return null
    } finally {
      setLoading(false)
      if (isManualRefresh) setRefreshing(false)
    }
  }, [id])

  const startLiveStream = useCallback(() => {
    if (sseRef.current) {
      sseRef.current.close()
      sseRef.current = null
    }
    if (pollingRef.current) {
      clearInterval(pollingRef.current)
      pollingRef.current = null
    }

    const es = new EventSource(`/api/vendors/${id}/workflow/stream`)
    sseRef.current = es

    es.addEventListener('workflow', (event) => {
      try {
        const data = JSON.parse(event.data)
        setWorkflow(data)
      } catch {
        // ignore parse issues
      }
    })

    es.addEventListener('done', async (event) => {
      try {
        const data = JSON.parse(event.data)
        setWorkflow(data)
      } catch {
        // ignore
      }
      es.close()
      sseRef.current = null
      await fetchData()
    })

    es.onerror = () => {
      es.close()
      sseRef.current = null
      // Fallback polling if SSE interrupted while running
      if (!pollingRef.current) {
        pollingRef.current = setInterval(async () => {
          const wf = await fetchData()
          if (wf && ['COMPLETED', 'FAILED'].includes(wf.overallStatus)) {
            clearInterval(pollingRef.current)
            pollingRef.current = null
          }
        }, 2500)
      }
    }
  }, [id, fetchData])

  useEffect(() => {
    fetchData().then((wf) => {
      if (!wf || wf.overallStatus === 'RUNNING') {
        startLiveStream()
      }
    })

    return () => {
      if (sseRef.current) sseRef.current.close()
      if (pollingRef.current) clearInterval(pollingRef.current)
    }
  }, [fetchData, startLiveStream])

  const toggleStep = (stepNumber) => {
    setExpandedSteps(prev => ({ ...prev, [stepNumber]: !prev[stepNumber] }))
  }

  const toggleAllSteps = () => {
    if (Object.keys(expandedSteps).length > 0) {
      setExpandedSteps({})
    } else {
      const all = {}
      workflow?.steps?.forEach(s => { all[s.stepNumber] = true })
      setExpandedSteps(all)
    }
  }

  const handleAdminAction = async (action) => {
    setAdminBusy(true)
    setActionFeedback(null)
    try {
      const res = await api.post(`/vendors/${id}/admin-action`, {
        action,
        actor: 'Procurement Admin',
        notes: adminNotes
      })
      setVendor(res.data.vendor)
      setAdminNotes('')
      setActionFeedback({ type: 'success', text: res.data.message })
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Admin action failed.' })
    } finally {
      setAdminBusy(false)
    }
  }

  const handleReverify = async () => {
    setAdminBusy(true)
    setActionFeedback(null)
    try {
      await api.post(`/vendors/${id}/reverify`, {
        actor: 'Procurement Admin',
        notes: adminNotes || 'Manual re-verification triggered from admin console.'
      })
      setActionFeedback({ type: 'success', text: 'Re-verification workflow started.' })
      startLiveStream()
      await fetchData()
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to start re-verification.' })
    } finally {
      setAdminBusy(false)
    }
  }

  const handleSendCommunication = async (e) => {
    e.preventDefault()
    setCommBusy(true)
    setActionFeedback(null)
    try {
      const res = await api.post(`/vendors/${id}/communication/send`, {
        subject: commSubject,
        body: commBody,
        sentBy: 'Procurement Admin'
      })
      setVendor(res.data.vendor)
      setActionFeedback({ type: 'success', text: res.data.message })
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to send communication.' })
    } finally {
      setCommBusy(false)
    }
  }

  const handleResubmitFile = (e) => {
    const { name, files: f } = e.target
    setResubmitFiles(prev => ({ ...prev, [name]: f[0] || null }))
  }

  const handleResubmitSubmit = async (e) => {
    e.preventDefault()
    const hasAny = Object.values(resubmitFiles).some(Boolean)
    if (!hasAny) {
      setActionFeedback({ type: 'error', text: 'Select at least one PDF document to resubmit.' })
      return
    }
    setResubmitBusy(true)
    setActionFeedback(null)
    const formData = new FormData()
    Object.entries(resubmitFiles).forEach(([k, v]) => { if (v) formData.append(k, v) })
    try {
      await api.post(`/vendors/${id}/resubmit-documents`, formData)
      setResubmitFiles({ companyRegistrationCert: null, taxRegistrationCert: null, bankProof: null })
      setShowResubmit(false)
      setActionFeedback({ type: 'success', text: 'Updated document(s) uploaded. Live re-verification started!' })
      startLiveStream()
      await fetchData()
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Resubmission failed.' })
    } finally {
      setResubmitBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <LoadingSpinner />
        <p className="mt-3 text-sm text-gray-500">Loading onboarding execution records...</p>
      </div>
    )
  }

  if (error || !vendor) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center max-w-lg mx-auto mt-10">
        <XCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-red-800">Error Loading Details</h3>
        <p className="text-sm text-red-600 mt-1">{error || 'Vendor not found'}</p>
        <Link
          to="/vendors"
          className="inline-flex items-center gap-1.5 mt-4 text-sm font-medium text-blue-600 hover:text-blue-800"
        >
          <ArrowLeft className="w-4 h-4" /> Back to All Vendors
        </Link>
      </div>
    )
  }

  const isRunning = workflow?.overallStatus === 'RUNNING'

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/vendors"
            className="p-2 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"
            title="Back to Vendors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-gray-900">{vendor.companyName}</h1>
              {vendor.applicationId && (
                <span className="px-2 py-0.5 text-xs font-mono font-medium rounded bg-gray-100 text-gray-700">
                  {vendor.applicationId}
                </span>
              )}
              {vendor.isSyntheticDemo && (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-purple-100 text-purple-700">
                  Synthetic Demo
                </span>
              )}
              {vendor.verificationMode === 'UNCONFIGURED_PROVIDERS' && !vendor.isSyntheticDemo && (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-amber-100 text-amber-800">
                  External KYB Unconfigured
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              GSTIN/Tax: <span className="font-mono font-medium text-gray-700">{vendor.taxRegistrationNumber}</span>
              {vendor.companyRegistrationNumber && (
                <> • CIN/LLPIN: <span className="font-mono font-medium text-gray-700">{vendor.companyRegistrationNumber}</span></>
              )}
              {' '}• Submitted: {new Date(vendor.submittedAt).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchData(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <StatusBadge status={vendor.status} size="lg" />
        </div>
      </div>

      {actionFeedback && (
        <div className={`rounded-lg px-4 py-3 text-xs font-medium border ${
          actionFeedback.type === 'success'
            ? 'bg-green-50 border-green-200 text-green-800'
            : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          {actionFeedback.text}
        </div>
      )}

      {/* Decision Summary Banner */}
      <div className={`rounded-xl border p-5 ${
        vendor.status === 'APPROVED'
          ? 'bg-green-50/70 border-green-200'
          : vendor.status === 'REJECTED'
          ? 'bg-red-50/70 border-red-200'
          : 'bg-amber-50/70 border-amber-200'
      }`}>
        <div className="flex items-start gap-4">
          <div className="p-2 rounded-lg bg-white shadow-sm">
            {vendor.status === 'APPROVED' ? (
              <CheckCircle2 className="w-6 h-6 text-green-600" />
            ) : vendor.status === 'REJECTED' ? (
              <XCircle className="w-6 h-6 text-red-600" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-amber-500" />
            )}
          </div>
          <div className="flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-gray-900">
                Onboarding Decision: {vendor.status}
              </h2>
              {workflow && (
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <span>Run #{workflow.runNumber || 1} ({workflow.triggerType || 'INITIAL_SUBMISSION'})</span>
                  <StatusBadge status={workflow.overallStatus} />
                </div>
              )}
            </div>
            <p className="text-sm text-gray-700 mt-1 leading-relaxed">
              {vendor.decisionExplanation || (isRunning ? 'Live automated verification pipeline is currently executing...' : 'No decision explanation recorded.')}
            </p>

            {vendor.decisionReasons && vendor.decisionReasons.length > 0 && (
              <div className="mt-3 pt-3 border-t border-gray-200/60">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Evidence & Decision Rules Triggered:
                </span>
                <ul className="mt-1.5 space-y-1">
                  {vendor.decisionReasons.map((reason, idx) => (
                    <li key={idx} className="text-xs text-gray-700 flex items-start gap-1.5">
                      <span className="text-gray-400 font-bold">•</span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Independent External Verification Breakdown Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <VerificationCheckCard title="A. GST Registration Verification" check={vendor.verificationChecks?.gst} />
        <VerificationCheckCard title="B. Company Registration (MCA)" check={vendor.verificationChecks?.companyRegistration} />
        <VerificationCheckCard title="C. Bank Account Verification" check={vendor.verificationChecks?.bankAccount} />
      </div>

      {/* Main Grid: Live 10-Stage Timeline (Left 2 cols) + Vendor/Docs/Admin Panels (Right col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* 10-Stage Live Execution Timeline */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100 mb-6">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-gray-900">Live 10-Stage Verification Pipeline</h3>
                  {isRunning && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-ping" />
                      Live Streaming
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-0.5">Real-time backend processing trace</p>
              </div>

              <div className="flex items-center gap-3">
                {workflowRuns.length > 1 && (
                  <select
                    value={workflow?._id || ''}
                    onChange={(e) => {
                      const found = workflowRuns.find(r => r._id === e.target.value)
                      if (found) setWorkflow(found)
                    }}
                    className="text-xs border border-gray-200 rounded-md px-2 py-1 text-gray-700"
                  >
                    {workflowRuns.map(r => (
                      <option key={r._id} value={r._id}>
                        Run #{r.runNumber || 1} ({r.overallStatus})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  onClick={toggleAllSteps}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                >
                  {Object.keys(expandedSteps).length > 0 ? 'Collapse All' : 'Expand All'}
                </button>
              </div>
            </div>

            {!workflow || !workflow.steps || workflow.steps.length === 0 ? (
              <div className="text-center py-8 text-gray-400 text-sm">
                No workflow steps recorded for this vendor.
              </div>
            ) : (
              <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-gray-200">
                {workflow.steps.map((step) => {
                  const isExpanded = !!expandedSteps[step.stepNumber]
                  const duration = formatDuration(step.startedAt, step.completedAt)

                  return (
                    <div key={step.stepNumber} className="relative">
                      <div className="absolute -left-6 top-1 bg-white rounded-full ring-4 ring-white">
                        {getStatusIcon(step.status)}
                      </div>

                      <div className="bg-white rounded-lg border border-gray-100 hover:border-gray-200 shadow-xs transition-all">
                        <div
                          onClick={() => toggleStep(step.stepNumber)}
                          className="p-3.5 flex items-center justify-between cursor-pointer select-none gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-gray-400">#{step.stepNumber}</span>
                              <span className="text-sm font-semibold text-gray-800">{step.stepName}</span>
                              <StatusBadge status={step.status} size="sm" variant="workflowStep" />
                            </div>
                            {step.explanation && (
                              <p className="text-xs text-gray-500 mt-1">{step.explanation}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5 flex-shrink-0">
                            {duration && <span className="text-xs text-gray-400 font-mono">{duration}</span>}
                            {isExpanded ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-4 pt-2 border-t border-gray-100 text-xs space-y-2.5">
                            <div className="grid grid-cols-2 gap-2 text-gray-500">
                              <div>
                                <span className="font-medium text-gray-700">Started: </span>
                                {step.startedAt ? new Date(step.startedAt).toLocaleTimeString() : 'Waiting'}
                              </div>
                              <div>
                                <span className="font-medium text-gray-700">Completed: </span>
                                {step.completedAt ? new Date(step.completedAt).toLocaleTimeString() : '—'}
                              </div>
                            </div>

                            {step.warnings?.length > 0 && (
                              <div className="p-2.5 bg-amber-50 text-amber-800 rounded border border-amber-100">
                                <strong>Warnings:</strong>
                                <ul className="mt-1 space-y-0.5">
                                  {step.warnings.map((w, i) => <li key={i}>• {w}</li>)}
                                </ul>
                              </div>
                            )}

                            {step.error && (
                              <div className="p-2.5 bg-red-50 text-red-700 rounded border border-red-100">
                                <strong>Error:</strong> {step.error}
                              </div>
                            )}

                            {step.output && (
                              <div>
                                <span className="font-medium text-gray-700">Structured Output:</span>
                                <div className="mt-1 bg-gray-50 rounded-lg p-3 border border-gray-100 font-mono text-[11px] text-gray-700 overflow-x-auto">
                                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(step.output, null, 2)}</pre>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Cross-Document Consistency Table */}
          {vendor.crossDocumentAnalysis && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-navy-600" style={{ color: '#1e3a5f' }} />
                  <h3 className="text-base font-bold text-gray-900">Cross-Document Consistency Matrix</h3>
                </div>
                <StatusBadge status={vendor.crossDocumentAnalysis.status || 'PENDING'} />
              </div>

              {vendor.crossDocumentAnalysis.checks?.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500 uppercase text-[11px] border-b border-gray-100">
                        <th className="px-3 py-2 text-left">Check</th>
                        <th className="px-3 py-2 text-left">Form Value</th>
                        <th className="px-3 py-2 text-left">Document</th>
                        <th className="px-3 py-2 text-left">Official</th>
                        <th className="px-3 py-2 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vendor.crossDocumentAnalysis.checks.map((c, idx) => (
                        <tr key={idx} className="border-b border-gray-100">
                          <td className="px-3 py-2 font-medium text-gray-800">
                            <div>{c.checkName}</div>
                            <div className="text-[11px] text-gray-400 font-normal">{c.explanation}</div>
                          </td>
                          <td className="px-3 py-2 text-gray-700">{c.formValue || '—'}</td>
                          <td className="px-3 py-2 text-gray-700">{c.docValue || '—'}</td>
                          <td className="px-3 py-2 text-gray-700">{c.externalValue || '—'}</td>
                          <td className="px-3 py-2"><StatusBadge status={c.status || (c.passed ? 'VERIFIED' : 'FAILED')} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-gray-500">{vendor.crossDocumentAnalysis.summary || 'No cross-document details recorded.'}</p>
              )}
            </div>
          )}

          {/* Fraud & Authenticity Signals */}
          {vendor.fraudAnalysis && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-amber-600" />
                  <h3 className="text-base font-bold text-gray-900">Document Authenticity & Fraud Signals</h3>
                </div>
                <StatusBadge status={vendor.fraudAnalysis.riskLevel || 'LOW'} />
              </div>

              {vendor.fraudAnalysis.flags?.length > 0 ? (
                <ul className="space-y-2">
                  {vendor.fraudAnalysis.flags.map((flag, i) => (
                    <li key={i} className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-2">
                      <span><strong>{flag.code}:</strong> {flag.message}</span>
                      <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-bold">{flag.severity}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-gray-600">No duplicate PDF hashes, reused identifiers, or suspicious PDF editing anomalies detected.</p>
              )}
            </div>
          )}

          {/* Admin Vendor Communication Panel */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900">Vendor Follow-Up & Communication</h3>
                <p className="text-xs text-gray-500">Review, edit, and explicitly approve before dispatching to {vendor.companyEmail}</p>
              </div>
              {vendor.communication?.generatedBy && (
                <span className="px-2 py-0.5 text-[11px] rounded bg-blue-50 text-blue-700 font-medium">
                  Drafted via {vendor.communication.generatedBy}
                </span>
              )}
            </div>

            {vendor.communication?.missingOrActionItems?.length > 0 && (
              <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <div className="font-semibold mb-1">Missing Information / Required Corrections:</div>
                <ul className="space-y-0.5">
                  {vendor.communication.missingOrActionItems.map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
            )}

            <form onSubmit={handleSendCommunication} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={commSubject}
                  onChange={(e) => setCommSubject(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs"
                  placeholder="Action Required: Vendor Onboarding Documents"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Message to Vendor ({vendor.companyEmail})</label>
                <textarea
                  rows={6}
                  value={commBody}
                  onChange={(e) => setCommBody(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs font-sans"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-gray-400">
                  Messages are never sent automatically without admin approval.
                </span>
                <button
                  type="submit"
                  disabled={commBusy || !commSubject || !commBody}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white disabled:opacity-50"
                  style={{ backgroundColor: '#1e3a5f' }}
                >
                  <Send className="w-3.5 h-3.5" />
                  {commBusy ? 'Sending...' : 'Approve & Send Message'}
                </button>
              </div>
            </form>

            {vendor.communication?.sentMessages?.length > 0 && (
              <div className="mt-5 pt-4 border-t border-gray-100">
                <h4 className="text-xs font-semibold text-gray-700 mb-2">Dispatched Messages ({vendor.communication.sentMessages.length})</h4>
                <div className="space-y-2">
                  {vendor.communication.sentMessages.map((msg, i) => (
                    <div key={i} className="p-2.5 rounded bg-gray-50 border border-gray-200 text-xs">
                      <div className="flex justify-between font-medium text-gray-800">
                        <span>{msg.subject}</span>
                        <span className="text-[11px] text-gray-400">{new Date(msg.sentAt).toLocaleString()}</span>
                      </div>
                      <p className="text-gray-600 mt-1 whitespace-pre-wrap text-[11px]">{msg.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column (1 col) */}
        <div className="space-y-6">
          {/* Administrator Decision Actions */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-bold text-gray-900 pb-2 border-b border-gray-100">
              Administrator Actions
            </h3>
            <textarea
              rows={2}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Add review notes / audit reason (optional)..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => handleAdminAction('APPROVE')}
                className="px-3 py-2 rounded-md text-xs font-semibold bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
              >
                Approve
              </button>
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => handleAdminAction('REJECT')}
                className="px-3 py-2 rounded-md text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => handleAdminAction('REQUEST_INFO')}
                className="px-3 py-2 rounded-md text-xs font-medium bg-amber-100 text-amber-900 hover:bg-amber-200 disabled:opacity-50"
              >
                Request Info
              </button>
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => handleAdminAction('MANUAL_REVIEW')}
                className="px-3 py-2 rounded-md text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Manual Review
              </button>
            </div>
            <button
              type="button"
              disabled={adminBusy}
              onClick={handleReverify}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: '#1e3a5f' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${adminBusy ? 'animate-spin' : ''}`} />
              Re-Run Verification Workflow
            </button>
          </div>

          {/* Submitted Documents + PDF Preview + Resubmit */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
              <h3 className="text-sm font-bold text-gray-900">Submitted Documents</h3>
              <button
                type="button"
                onClick={() => setShowResubmit(!showResubmit)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
              >
                <Upload className="w-3.5 h-3.5" />
                {showResubmit ? 'Cancel' : 'Upload Updated Docs'}
              </button>
            </div>

            {showResubmit && (
              <form onSubmit={handleResubmitSubmit} className="mb-4 p-3 rounded-lg bg-blue-50/50 border border-blue-200 space-y-3">
                <p className="text-[11px] text-gray-600">Upload updated or missing PDFs and re-run verification:</p>
                <PdfUploadField
                  label="Company Registration PDF"
                  name="companyRegistrationCert"
                  file={resubmitFiles.companyRegistrationCert}
                  onChange={handleResubmitFile}
                  onClear={() => setResubmitFiles(p => ({ ...p, companyRegistrationCert: null }))}
                  required={false}
                  className=""
                />
                <PdfUploadField
                  label="Tax Certificate PDF"
                  name="taxRegistrationCert"
                  file={resubmitFiles.taxRegistrationCert}
                  onChange={handleResubmitFile}
                  onClear={() => setResubmitFiles(p => ({ ...p, taxRegistrationCert: null }))}
                  required={false}
                  className=""
                />
                <PdfUploadField
                  label="Bank Proof PDF"
                  name="bankProof"
                  file={resubmitFiles.bankProof}
                  onChange={handleResubmitFile}
                  onClear={() => setResubmitFiles(p => ({ ...p, bankProof: null }))}
                  required={false}
                  className=""
                />
                <button
                  type="submit"
                  disabled={resubmitBusy}
                  className="w-full py-2 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: '#1e3a5f' }}
                >
                  {resubmitBusy ? 'Uploading & Re-Running...' : 'Submit Updated Docs & Re-Run'}
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {[
                { key: 'companyRegistrationCert', label: 'Company Registration' },
                { key: 'taxRegistrationCert', label: 'Tax Registration' },
                { key: 'bankProof', label: 'Bank Proof' }
              ].map(({ key, label }) => {
                const doc = vendor.documents?.[key]
                const docUrl = getUploadedDocumentUrl(doc)
                const docName = doc?.originalName || doc?.filename
                return (
                  <div key={key} className="p-2.5 rounded-lg border border-gray-100 bg-gray-50/50 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-gray-800">{label}</span>
                      {doc && (doc.path || doc.extractedText || doc.filename) ? (
                        <span className="text-green-600 font-medium">Uploaded</span>
                      ) : (
                        <span className="text-red-500 font-medium">Missing</span>
                      )}
                    </div>
                    {docName && (
                      docUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc({ url: docUrl, name: docName })}
                          className="mt-0.5 flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-800 hover:underline truncate max-w-full text-left"
                          title="Click to preview PDF"
                        >
                          <FileText className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">{docName}</span>
                        </button>
                      ) : (
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">{docName}</p>
                      )
                    )}
                    {doc?.sha256 && (
                      <p className="text-[10px] text-gray-400 font-mono mt-0.5">SHA-256: {doc.sha256.slice(0, 16)}...</p>
                    )}
                    {doc?.authenticity?.digitalSignatureStatus && (
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        Digital Signature: {doc.authenticity.digitalSignatureStatus}
                      </p>
                    )}
                    {doc?.extractedText && (
                      <details className="mt-1.5 text-[11px]">
                        <summary className="text-blue-600 cursor-pointer font-medium">View Extracted Text</summary>
                        <div className="mt-1 p-2 bg-white rounded border border-gray-200 max-h-32 overflow-y-auto text-gray-600 font-mono text-[10px] whitespace-pre-wrap">
                          {doc.extractedText}
                        </div>
                      </details>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Vendor Submitted Info */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
            <h3 className="text-sm font-bold text-gray-900 pb-3 border-b border-gray-100 mb-4">
              Submitted Information
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-gray-400 block">Company Name</span>
                <span className="font-semibold text-gray-800">{vendor.companyName}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-400 block">Country</span>
                  <span className="font-medium text-gray-700">{vendor.country}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Contact Person</span>
                  <span className="font-medium text-gray-700">{vendor.contactPerson}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-400 block">Email</span>
                  <span className="font-medium text-gray-700 break-all">{vendor.companyEmail}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Phone</span>
                  <span className="font-medium text-gray-700">{vendor.phoneNumber}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
                <div>
                  <span className="text-gray-400 block">Tax ({vendor.taxRegistrationType})</span>
                  <span className="font-mono font-medium text-gray-800">{vendor.taxRegistrationNumber}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">CIN / LLPIN</span>
                  <span className="font-mono font-medium text-gray-800">{vendor.companyRegistrationNumber || '—'}</span>
                </div>
              </div>
              <div className="pt-2 border-t border-gray-100">
                <span className="text-gray-400 block">Bank Account Holder</span>
                <span className="font-medium text-gray-700">{vendor.bankAccountHolderName}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-400 block">Bank Name</span>
                  <span className="font-medium text-gray-700">{vendor.bankName}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Account (Masked)</span>
                  <span className="font-mono font-medium text-gray-800">{vendor.maskedAccountNumber || vendor.accountNumber}</span>
                </div>
              </div>
              {vendor.ifscCode && (
                <div>
                  <span className="text-gray-400 block">IFSC Code</span>
                  <span className="font-mono font-medium text-gray-700">{vendor.ifscCode}</span>
                </div>
              )}
            </div>
          </div>

          {/* Audit Trail */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center gap-2 pb-3 border-b border-gray-100 mb-3">
              <History className="w-4 h-4 text-gray-600" />
              <h3 className="text-sm font-bold text-gray-900">Audit Trail</h3>
            </div>
            {vendor.auditTrail?.length > 0 ? (
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {[...vendor.auditTrail].reverse().map((entry, idx) => (
                  <div key={idx} className="text-xs border-l-2 border-gray-200 pl-3 py-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-800">{entry.action}</span>
                      <span className="text-[10px] text-gray-400">{new Date(entry.timestamp).toLocaleString()}</span>
                    </div>
                    <div className="text-[11px] text-gray-500">
                      By <span className="font-medium text-gray-700">{entry.actor}</span>
                      {entry.newStatus && <> • Status: <span className="font-semibold">{entry.newStatus}</span></>}
                    </div>
                    {entry.notes && <p className="text-[11px] text-gray-600 mt-0.5">{entry.notes}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400">No audit entries recorded yet.</p>
            )}
          </div>
        </div>
      </div>

      <PdfPreviewModal
        isOpen={Boolean(previewDoc)}
        fileUrl={previewDoc?.url}
        fileName={previewDoc?.name}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  )
}
