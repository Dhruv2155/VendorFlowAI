import React from 'react'

const statusConfig = {
  APPROVED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Approved' },
  PENDING: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Pending' },
  REJECTED: { bg: 'bg-red-100', text: 'text-red-800', label: 'Rejected' },
  VERIFIED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Verified' },
  MANUAL_REVIEW: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Requires Review' },
  NOT_APPLICABLE: { bg: 'bg-gray-100', text: 'text-gray-600', label: 'N/A' },
  MATCHED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Matched' },
  MISMATCHED: { bg: 'bg-red-100', text: 'text-red-800', label: 'Mismatched' },
  UNCERTAIN: { bg: 'bg-yellow-100', text: 'text-yellow-800', label: 'Uncertain' },
  UNAVAILABLE: { bg: 'bg-gray-100', text: 'text-gray-600', label: 'Unavailable' },
  SKIPPED: { bg: 'bg-gray-100', text: 'text-gray-600', label: 'Skipped' },
  RUNNING: { bg: 'bg-blue-100', text: 'text-blue-800', label: 'Running' },
  SUCCESS: { bg: 'bg-green-100', text: 'text-green-800', label: 'Success' },
  FAILED: { bg: 'bg-red-100', text: 'text-red-800', label: 'Failed' },
  WARNING: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Warning' },
  COMPLETED: { bg: 'bg-green-100', text: 'text-green-800', label: 'Completed' },
  LOW: { bg: 'bg-green-100', text: 'text-green-800', label: 'Low Risk' },
  MEDIUM: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Medium Risk' },
  HIGH: { bg: 'bg-red-100', text: 'text-red-800', label: 'High Risk' }
}

const workflowStepConfig = {
  PENDING: { bg: 'bg-gray-100', text: 'text-gray-600', label: 'Waiting' },
  RUNNING: { bg: 'bg-blue-100', text: 'text-blue-800', label: 'Processing' },
  SUCCESS: { bg: 'bg-green-100', text: 'text-green-800', label: 'Completed' },
  FAILED: { bg: 'bg-red-100', text: 'text-red-800', label: 'Failed' },
  WARNING: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Requires review' },
  MANUAL_REVIEW: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Requires review' },
  SKIPPED: { bg: 'bg-gray-100', text: 'text-gray-600', label: 'Skipped' }
}

export default function StatusBadge({ status, size = 'sm', variant = 'default' }) {
  const table = variant === 'workflowStep' ? workflowStepConfig : statusConfig
  const config = table[status] || statusConfig[status] || { bg: 'bg-gray-100', text: 'text-gray-600', label: status }
  const sizeClass = size === 'lg' ? 'px-3 py-1.5 text-sm font-semibold' : 'px-2.5 py-0.5 text-xs font-medium'
  return (
    <span className={`inline-flex items-center rounded-full ${sizeClass} ${config.bg} ${config.text}`}>
      {config.label}
    </span>
  )
}
