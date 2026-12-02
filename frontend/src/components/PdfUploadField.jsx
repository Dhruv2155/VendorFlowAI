import React, { useEffect, useRef, useState } from 'react'
import { Upload, FileText } from 'lucide-react'
import PdfPreviewModal from './PdfPreviewModal'

const DEFAULT_MAX_SIZE_BYTES = 10 * 1024 * 1024 // 10MB

/**
 * Reusable PDF upload field supporting drag-and-drop, file browsing,
 * PDF/size validation, local blob URL lifecycle management, and modal preview.
 */
export default function PdfUploadField({
  label,
  name,
  file = null,
  existingFileUrl = null,
  existingFileName = null,
  onChange,
  onClear,
  error = null,
  required = true,
  maxSizeBytes = DEFAULT_MAX_SIZE_BYTES,
  disabled = false,
  className = 'md:col-span-2'
}) {
  const inputRef = useRef(null)
  const [objectUrl, setObjectUrl] = useState(null)
  const [localError, setLocalError] = useState(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)

  // Manage local object URL lifecycle: create on new File, revoke on replace/remove/unmount
  useEffect(() => {
    if (!(file instanceof Blob)) {
      setObjectUrl(null)
      return
    }

    const url = URL.createObjectURL(file)
    setObjectUrl(url)

    return () => {
      URL.revokeObjectURL(url)
    }
  }, [file])

  // Clear local validation error whenever external file state changes
  useEffect(() => {
    setLocalError(null)
  }, [file, existingFileUrl])

  const activeUrl = objectUrl || existingFileUrl || null
  const activeName = file
    ? file.name
    : existingFileName || (existingFileUrl ? decodeURIComponent(existingFileUrl.split('/').pop()) : null)
  const activeSizeKb = file && typeof file.size === 'number' ? (file.size / 1024).toFixed(1) : null
  const hasFile = Boolean(file || existingFileUrl)
  const displayedError = localError || error

  // Close preview modal automatically if the file is cleared externally
  useEffect(() => {
    if (!activeUrl && isPreviewOpen) {
      setIsPreviewOpen(false)
    }
  }, [activeUrl, isPreviewOpen])

  const validateFile = (candidate) => {
    if (!candidate) return null

    const hasValidMime = candidate.type === 'application/pdf' || candidate.type === 'application/x-pdf'
    const hasPdfExtension = candidate.name?.toLowerCase().endsWith('.pdf')
    const isPdf = candidate.type ? hasValidMime : hasPdfExtension

    if (!isPdf) {
      return 'Only PDF files are allowed.'
    }
    if (candidate.size === 0) {
      return 'The selected PDF file is empty.'
    }
    if (candidate.size > maxSizeBytes) {
      const maxMb = Math.round(maxSizeBytes / (1024 * 1024))
      return `File size must be ${maxMb}MB or less.`
    }
    return null
  }

  const processSelectedFile = (selectedFile) => {
    if (!selectedFile || disabled) return

    const validationMsg = validateFile(selectedFile)
    if (validationMsg) {
      setLocalError(validationMsg)
      if (inputRef.current) {
        inputRef.current.value = ''
      }
      return
    }

    setLocalError(null)
    if (onChange) {
      onChange({ target: { name, files: [selectedFile] } })
    }
  }

  const handleInputChange = (e) => {
    const selectedFile = e.target.files?.[0]
    // Reset input value so re-selecting the same file after removal still triggers onChange
    e.target.value = ''
    processSelectedFile(selectedFile)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    if (disabled) return
    const dropped = e.dataTransfer.files?.[0]
    processSelectedFile(dropped)
  }

  const handleClear = (e) => {
    e.stopPropagation()
    setLocalError(null)
    setIsPreviewOpen(false)
    if (inputRef.current) {
      inputRef.current.value = ''
    }
    if (onClear) {
      onClear()
    }
  }

  const handlePreviewClick = (e) => {
    e.stopPropagation()
    if (!activeUrl) return
    setIsPreviewOpen(true)
  }

  const handleContainerClick = () => {
    if (disabled) return
    inputRef.current?.click()
  }

  const maxMbLabel = Math.round(maxSizeBytes / (1024 * 1024))

  return (
    <div className={className}>
      <div className="flex items-center justify-between mb-1">
        <label className="block text-sm font-medium text-gray-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
        {hasFile && onClear && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            className="text-xs text-red-500 hover:text-red-700 font-medium"
          >
            Remove file
          </button>
        )}
      </div>

      <div
        className={`border-2 border-dashed rounded-lg p-5 text-center transition-colors ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        } ${
          hasFile
            ? 'border-green-400 bg-green-50'
            : displayedError
            ? 'border-red-400 bg-red-50'
            : 'border-gray-300 hover:border-gray-400 bg-gray-50'
        }`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onClick={handleContainerClick}
      >
        {hasFile ? (
          <div className="flex items-center justify-center gap-2 text-green-700 flex-wrap">
            <FileText className="w-5 h-5 flex-shrink-0" />
            <button
              type="button"
              onClick={handlePreviewClick}
              className="text-sm font-medium text-green-700 underline decoration-green-600/60 underline-offset-2 hover:text-green-900 hover:decoration-green-900 cursor-pointer focus:outline-none focus:ring-2 focus:ring-green-600 rounded px-0.5"
              title="Click to preview PDF"
            >
              {activeName}
            </button>
            {activeSizeKb && (
              <span className="text-xs text-gray-400">({activeSizeKb} KB)</span>
            )}
          </div>
        ) : (
          <div>
            <Upload className="w-8 h-8 text-gray-400 mx-auto mb-2" />
            <p className="text-sm text-gray-500">
              Drop PDF here or <span className="text-blue-600 font-medium">browse</span>
            </p>
            <p className="text-xs text-gray-400 mt-1">PDF only, max {maxMbLabel}MB</p>
          </div>
        )}
        <input
          ref={inputRef}
          id={`file-${name}`}
          type="file"
          name={name}
          accept="application/pdf"
          className="hidden"
          disabled={disabled}
          onChange={handleInputChange}
        />
      </div>

      {displayedError && <p className="mt-1 text-xs text-red-500">{displayedError}</p>}

      <PdfPreviewModal
        isOpen={isPreviewOpen}
        fileUrl={activeUrl}
        fileName={activeName}
        onClose={() => setIsPreviewOpen(false)}
      />
    </div>
  )
}
