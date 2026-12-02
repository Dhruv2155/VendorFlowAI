import React from 'react'
import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import SubmitVendor from './pages/SubmitVendor'
import AllVendors from './pages/AllVendors'
import WorkflowDetails from './pages/WorkflowDetails'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="submit" element={<SubmitVendor />} />
        <Route path="vendors" element={<AllVendors />} />
        <Route path="vendors/:id/workflow" element={<WorkflowDetails />} />
      </Route>
    </Routes>
  )
}
