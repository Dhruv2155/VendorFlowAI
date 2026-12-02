import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Download, FileText, AlertCircle, Loader2 } from 'lucide-react'

/**
 * Reusable modal for previewing local (blob URL) or server-hosted PDFs.
 * Includes loading detection, graceful error fallback, download link, and Esc/backdrop dismissal.
 */
export default function PdfPreviewModal({ isOpen, fileUrl, fileName, onClose }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [readyToRenderFrame, setReadyToRenderFrame] = useState(false)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCloseRef.current?.()
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      setLoading(true)
      setError(null)
      setReadyToRenderFrame(false)
      return
    }

    if (!fileUrl) {
      setError('No PDF file is available to preview.')
      setLoading(false)
      setReadyToRenderFrame(false)
      return
    }

    // Local blob URLs can be rendered directly inside the iframe
    if (fileUrl.startsWith('blob:')) {
      setError(null)
      setLoading(true)
      setReadyToRenderFrame(true)
      return
    }

    // For server-hosted files, verify accessibility & content type before mounting iframe
    // so 404 JSON/HTML error pages are handled gracefully instead of rendered in the viewer.
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setReadyToRenderFrame(false)

    fetch(fileUrl, { method: 'HEAD', signal: controller.signal })
      .then((res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? 'This PDF file could not be found on the server.'
              : `Unable to load PDF preview (HTTP ${res.status}).`
          )
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase()
        if (contentType && !contentType.includes('pdf') && !contentType.includes('octet-stream')) {
          throw new Error('The requested resource is not a valid PDF document.')
        }
        setReadyToRenderFrame(true)
      })
      .catch((err) => {
        if (err.name === 'AbortError') return
        setError(err.message || 'Failed to load PDF preview.')
        setLoading(false)
        setReadyToRenderFrame(false)
      })

    return () => {
      controller.abort()
    }
  }, [isOpen, fileUrl])

  if (!isOpen) return null

  const displayFileName = fileName || 'document.pdf'
  const downloadFileName = displayFileName.toLowerCase().endsWith('.pdf')
    ? displayFileName
    : `${displayFileName}.pdf`

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-modal-title"
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-white rounded-xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-gray-200 bg-white flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="p-2 rounded-lg text-white flex-shrink-0"
              style={{ backgroundColor: '#1e3a5f' }}
            >
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="pdf-preview-modal-title"
                className="text-sm font-semibold text-gray-900 truncate"
                title={displayFileName}
              >
                {displayFileName}
              </h3>
              <p className="text-xs text-gray-400">PDF Document Preview</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {fileUrl && !error && (
              <a
                href={fileUrl}
                download={downloadFileName}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white transition-opacity hover:opacity-90"
                style={{ backgroundColor: '#1e3a5f' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors"
              aria-label="Close PDF preview"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="relative flex-1 bg-gray-100 overflow-hidden">
          {loading && !error && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gray-50/90">
              <Loader2 className="w-8 h-8 animate-spin text-navy-600" style={{ color: '#1e3a5f' }} />
              <p className="mt-2.5 text-sm text-gray-500">Loading PDF preview...</p>
            </div>
          )}

          {error ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center bg-white">
              <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center mb-3">
                <AlertCircle className="w-6 h-6 text-red-500" />
              </div>
              <h4 className="text-sm font-semibold text-gray-900">Unable to Preview PDF</h4>
              <p className="text-xs text-gray-500 mt-1 max-w-md">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 px-4 py-2 rounded-md text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Close Preview
              </button>
            </div>
          ) : (
            readyToRenderFrame && (
              <iframe
                key={fileUrl}
                src={fileUrl}
                title={displayFileName}
                className="w-full h-full border-0"
                onLoad={() => setLoading(false)}
                onError={() => {
                  setError('Your browser could not display this PDF inline. Please use the Download button instead.')
                  setLoading(false)
                }}
              />
            )
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(modalContent, document.body)
}
