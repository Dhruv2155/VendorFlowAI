import React from 'react'

export default function LoadingSpinner({ message }) {
  return (
    <div className="flex flex-col items-center justify-center py-12">
      <div className="w-8 h-8 border-4 border-gray-200 rounded-full animate-spin"
        style={{ borderTopColor: '#1e3a5f' }}
      />
      {message && <p className="mt-3 text-sm text-gray-500">{message}</p>}
    </div>
  )
}
