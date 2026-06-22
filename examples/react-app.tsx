import * as React from 'react'
import { useUpload } from 'react-chunk-uploader'

export function UploadDemo() {
  const {
    files,
    pause,
    resume,
    cancel,
    retry,
    remove,
    clear,
    isUploading,
    overallProgress,
    isDragActive,
    getDropzoneProps,
    getInputProps,
  } = useUpload({
    endpoint: 'http://localhost:3001/upload',
    chunkSize: 1 * 1024 * 1024,
    concurrency: 3,
    accept: 'image/*,video/*,.pdf,.zip',
    onSuccess: (u) => console.log('uploaded', u.file.name, u.result),
    onError: (u, err) => console.error('failed', u.file.name, err),
  })

  return (
    <div style={{ maxWidth: 640, margin: '40px auto', fontFamily: 'system-ui' }}>
      <h1>react-chunk-uploader demo</h1>

      <div
        {...getDropzoneProps()}
        style={{
          border: `2px dashed ${isDragActive ? '#2b6cb0' : '#cbd5e0'}`,
          background: isDragActive ? '#ebf8ff' : '#f7fafc',
          padding: 32,
          borderRadius: 8,
          textAlign: 'center',
          cursor: 'pointer',
        }}
      >
        <label style={{ cursor: 'pointer', display: 'block' }}>
          <input {...getInputProps()} style={{ display: 'none' }} />
          {isDragActive ? 'Drop files here' : 'Drag files or click to upload'}
        </label>
      </div>

      {files.length > 0 && (
        <>
          <div style={{ marginTop: 16 }}>
            <strong>Overall:</strong> {overallProgress.toFixed(0)}%{' '}
            {isUploading ? '(uploading…)' : ''}
            <progress
              value={overallProgress}
              max={100}
              style={{ width: '100%', display: 'block', marginTop: 4 }}
            />
          </div>

          <ul style={{ listStyle: 'none', padding: 0, marginTop: 16 }}>
            {files.map((f) => (
              <li
                key={f.id}
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: 6,
                  padding: 12,
                  marginBottom: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    <strong>{f.file.name}</strong> ({(f.totalBytes / 1024).toFixed(0)} KB)
                  </span>
                  <span>
                    {f.status} — {f.progress.toFixed(0)}%
                  </span>
                </div>
                <progress
                  value={f.progress}
                  max={100}
                  style={{ width: '100%', display: 'block', marginTop: 4 }}
                />
                <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                  {f.status === 'uploading' && (
                    <button onClick={() => pause(f.id)}>Pause</button>
                  )}
                  {f.status === 'paused' && (
                    <button onClick={() => resume(f.id)}>Resume</button>
                  )}
                  {f.status === 'error' && (
                    <button onClick={() => retry(f.id)}>Retry</button>
                  )}
                  {(f.status === 'uploading' || f.status === 'paused') && (
                    <button onClick={() => cancel(f.id)}>Cancel</button>
                  )}
                  <button onClick={() => remove(f.id)}>Remove</button>
                </div>
                {f.error && (
                  <p style={{ color: '#c53030', marginTop: 8 }}>
                    Error: {f.error.message}
                  </p>
                )}
              </li>
            ))}
          </ul>

          <button onClick={clear} style={{ marginTop: 8 }}>
            Clear all
          </button>
        </>
      )}
    </div>
  )
}
