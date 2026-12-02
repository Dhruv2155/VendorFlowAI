import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Users, CheckCircle, Clock, XCircle, TrendingUp, AlertTriangle, ShieldCheck } from 'lucide-react'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import api from '../api/axios'
import StatusBadge from '../components/StatusBadge'

const COLORS = { APPROVED: '#22c55e', PENDING: '#f59e0b', REJECTED: '#ef4444' }

function StatCard({ icon: Icon, label, value, color, loading }) {
  return (
    <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-5 flex items-center gap-4">
      <div className={`p-3 rounded-lg ${color}`}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        {loading ? (
          <div className="h-7 w-16 bg-gray-200 animate-pulse rounded mb-1" />
        ) : (
          <div className="text-2xl font-bold text-gray-800">{value}</div>
        )}
        <div className="text-sm text-gray-500">{label}</div>
      </div>
    </div>
  )
}

function SkeletonRow() {
  return (
    <tr>
      {[1, 2, 3, 4, 5].map(i => (
        <td key={i} className="px-4 py-3">
          <div className="h-4 bg-gray-200 animate-pulse rounded" />
        </td>
      ))}
    </tr>
  )
}

function countOutstandingIssues(v) {
  let count = 0
  count += v.verificationChecks?.gst?.discrepancies?.length || 0
  count += v.verificationChecks?.companyRegistration?.discrepancies?.length || 0
  count += v.verificationChecks?.bankAccount?.discrepancies?.length || 0
  count += v.fraudAnalysis?.flags?.length || 0
  return count
}

export default function Dashboard() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.get('/dashboard/stats')
      .then(res => setStats(res.data))
      .catch(err => setError(err.response?.data?.message || 'Failed to load dashboard data'))
      .finally(() => setLoading(false))
  }, [])

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <XCircle className="w-8 h-8 text-red-400 mx-auto mb-2" />
        <p className="text-red-700 font-medium">{error}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-3 text-sm text-red-600 underline"
        >
          Retry
        </button>
      </div>
    )
  }

  const pieData = stats
    ? [
        { name: 'Approved', value: stats.approved || 0, color: COLORS.APPROVED },
        { name: 'Pending', value: stats.pending || 0, color: COLORS.PENDING },
        { name: 'Rejected', value: stats.rejected || 0, color: COLORS.REJECTED },
      ].filter(d => d.value > 0)
    : []

  const approvalRate = stats && stats.total > 0
    ? Math.round((stats.approved / stats.total) * 100)
    : 0

  const recentList = stats?.recentSubmissions || stats?.recentVendors || []
  const providers = stats?.providerStatus

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatCard icon={Users} label="Total Applications" value={stats?.total ?? '—'} color="bg-blue-500" loading={loading} />
        <StatCard icon={CheckCircle} label="Approved" value={stats?.approved ?? '—'} color="bg-green-500" loading={loading} />
        <StatCard icon={Clock} label="Pending" value={stats?.pending ?? '—'} color="bg-amber-500" loading={loading} />
        <StatCard icon={XCircle} label="Rejected" value={stats?.rejected ?? '—'} color="bg-red-500" loading={loading} />
        <StatCard icon={AlertTriangle} label="Manual Review" value={stats?.manualReview ?? '—'} color="bg-orange-500" loading={loading} />
      </div>

      {/* External Provider Status Banner */}
      {providers && (
        <div className="bg-white rounded-lg border border-gray-100 shadow-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-navy-600" style={{ color: '#1e3a5f' }} />
            <span className="text-xs font-semibold text-gray-700 uppercase tracking-wider">External Verification Providers</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`px-2.5 py-1 rounded-full font-medium ${providers.ifscPublicAvailable ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-gray-100 text-gray-600'}`}>
              RBI/Razorpay IFSC: Live
            </span>
            <span className={`px-2.5 py-1 rounded-full font-medium ${providers.gstinConfigured ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
              GSTIN / MCA / Bank ({providers.activeProvider}): {providers.gstinConfigured ? 'Configured' : 'Unconfigured (Safe Manual Review)'}
            </span>
            <span className={`px-2.5 py-1 rounded-full font-medium ${providers.geminiConfigured ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-gray-100 text-gray-600'}`}>
              Gemini AI Explainer: {providers.geminiConfigured ? 'Configured' : 'Template Fallback'}
            </span>
          </div>
        </div>
      )}

      {/* Approval Rate + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-5 h-5 text-green-500" />
            <h2 className="text-base font-semibold text-gray-800">Approval Rate</h2>
          </div>
          {loading ? (
            <div className="h-20 bg-gray-100 animate-pulse rounded" />
          ) : (
            <div>
              <div className="text-4xl font-bold text-gray-800 mb-2">{approvalRate}%</div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div
                  className="bg-green-500 h-3 rounded-full transition-all"
                  style={{ width: `${approvalRate}%` }}
                />
              </div>
              <p className="text-sm text-gray-500 mt-2">
                {stats?.approved ?? 0} of {stats?.total ?? 0} vendors approved
              </p>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
          <h2 className="text-base font-semibold text-gray-800 mb-4">Status Distribution</h2>
          {loading ? (
            <div className="h-40 bg-gray-100 animate-pulse rounded" />
          ) : pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={160}>
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={40}
                  outerRadius={70}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {pieData.map((entry, index) => (
                    <Cell key={index} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
              No data yet
            </div>
          )}
        </div>
      </div>

      {/* Recent Onboarding Activity */}
      <div className="bg-white rounded-lg border border-gray-100 shadow-sm">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-800">Recent Onboarding Activity</h2>
          <Link to="/vendors" className="text-xs font-medium text-blue-600 hover:underline">
            View All Applications &rarr;
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                <th className="px-4 py-3 text-left">Vendor / Company</th>
                <th className="px-4 py-3 text-left">Overall Status</th>
                <th className="px-4 py-3 text-left">Verification Checks</th>
                <th className="px-4 py-3 text-left">Issues</th>
                <th className="px-4 py-3 text-left">Submitted</th>
                <th className="px-4 py-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
              ) : recentList.length > 0 ? (
                recentList.map(v => {
                  const issueCount = countOutstandingIssues(v)
                  return (
                    <tr key={v._id} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-800">{v.companyName}</div>
                        <div className="text-xs text-gray-400 font-mono">{v.applicationId || v.taxRegistrationNumber}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={v.status} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 text-[11px]">
                          <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">
                            GST: {v.verificationChecks?.gst?.status || 'PENDING'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">
                            Bank: {v.verificationChecks?.bankAccount?.status || 'PENDING'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {issueCount > 0 ? (
                          <span className="text-amber-700 font-medium">{issueCount} flagged</span>
                        ) : (
                          <span className="text-gray-400">None</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">
                        {new Date(v.submittedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/vendors/${v._id}/workflow`}
                          className="text-xs font-medium px-3 py-1.5 rounded-md border border-gray-200 hover:bg-gray-50 text-gray-700"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                    No submissions yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
