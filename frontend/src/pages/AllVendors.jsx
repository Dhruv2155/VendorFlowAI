import React, { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { Search, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import api from '../api/axios'
import StatusBadge from '../components/StatusBadge'
import LoadingSpinner from '../components/LoadingSpinner'

function getIssuesCount(vendor) {
  const d1 = vendor.verificationChecks?.gst?.discrepancies?.length || 0
  const d2 = vendor.verificationChecks?.companyRegistration?.discrepancies?.length || 0
  const d3 = vendor.verificationChecks?.bankAccount?.discrepancies?.length || 0
  const flags = vendor.fraudAnalysis?.flags?.length || 0
  return d1 + d2 + d3 + flags
}

export default function AllVendors() {
  const [vendors, setVendors] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const fetchVendors = useCallback(() => {
    setLoading(true)
    const params = { page, limit: 10 }
    if (search) params.search = search
    if (statusFilter === 'MANUAL_REVIEW') {
      params.manualReview = 'true'
    } else if (statusFilter) {
      params.status = statusFilter
    }

    api.get('/vendors', { params })
      .then(res => {
        setVendors(res.data.vendors || res.data || [])
        setTotalPages(res.data.totalPages || 1)
        setError(null)
      })
      .catch(err => setError(err.response?.data?.message || 'Failed to load vendors'))
      .finally(() => setLoading(false))
  }, [page, search, statusFilter])

  useEffect(() => {
    const timer = setTimeout(fetchVendors, 300)
    return () => clearTimeout(timer)
  }, [fetchVendors])

  useEffect(() => { setPage(1) }, [search, statusFilter])

  return (
    <div className="space-y-4">
      {/* Search & filter bar */}
      <div className="bg-white rounded-lg border border-gray-100 shadow-sm px-4 py-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search by company name, Application ID, GSTIN, CIN..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:border-transparent"
            style={{ '--tw-ring-color': '#1e3a5f' }}
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="sm:w-52 px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none"
        >
          <option value="">All Applications</option>
          <option value="APPROVED">Approved</option>
          <option value="PENDING">Pending</option>
          <option value="REJECTED">Rejected</option>
          <option value="MANUAL_REVIEW">Manual Review Required</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg border border-gray-100 shadow-sm overflow-hidden">
        {error ? (
          <div className="p-10 text-center text-red-500 text-sm">{error}</div>
        ) : loading ? (
          <LoadingSpinner message="Loading vendor applications..." />
        ) : vendors.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm">
            <Search className="w-10 h-10 mx-auto mb-2 text-gray-300" />
            No vendors found matching your criteria
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wider border-b border-gray-100">
                  <th className="px-5 py-3 text-left">Vendor / Company</th>
                  <th className="px-5 py-3 text-left">Application Date</th>
                  <th className="px-5 py-3 text-left">Overall Status</th>
                  <th className="px-5 py-3 text-left">Document & API Checks</th>
                  <th className="px-5 py-3 text-left">Outstanding Issues</th>
                  <th className="px-5 py-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((vendor, i) => {
                  const issueCount = getIssuesCount(vendor)
                  const gstStatus = vendor.verificationChecks?.gst?.status || 'PENDING'
                  const mcaStatus = vendor.verificationChecks?.companyRegistration?.status || 'PENDING'
                  const bankStatus = vendor.verificationChecks?.bankAccount?.status || 'PENDING'

                  return (
                    <tr key={vendor._id || i} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-800">{vendor.companyName}</span>
                          {vendor.isSyntheticDemo && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-purple-100 text-purple-700">
                              Demo
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400 font-mono">
                          {vendor.applicationId || '—'} • {vendor.taxRegistrationNumber || '—'}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-gray-500 text-xs">
                        {vendor.submittedAt ? new Date(vendor.submittedAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={vendor.status} />
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="inline-flex items-center gap-1">
                            <span className="text-gray-400">GST:</span>
                            <StatusBadge status={gstStatus} />
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="text-gray-400">MCA:</span>
                            <StatusBadge status={mcaStatus} />
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="text-gray-400">Bank:</span>
                            <StatusBadge status={bankStatus} />
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs">
                        {issueCount > 0 ? (
                          <span className="text-amber-700 font-medium">{issueCount} issue{issueCount === 1 ? '' : 's'}</span>
                        ) : (
                          <span className="text-gray-400">None</span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <Link
                          to={`/vendors/${vendor._id}/workflow`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border transition-colors hover:bg-gray-50"
                          style={{ borderColor: '#1e3a5f', color: '#1e3a5f' }}
                        >
                          <ExternalLink className="w-3 h-3" />
                          Inspect & Manage
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between">
            <span className="text-xs text-gray-500">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronLeft className="w-4 h-4 text-gray-600" />
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
              >
                <ChevronRight className="w-4 h-4 text-gray-600" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
