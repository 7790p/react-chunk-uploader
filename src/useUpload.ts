import * as React from 'react'
import { Uploader } from './Uploader.js'
import type { FileUpload, UploaderConfig } from './types.js'

export interface DropzoneProps {
  onDrop: (event: React.DragEvent<HTMLElement>) => void
  onDragOver: (event: React.DragEvent<HTMLElement>) => void
  onDragEnter: (event: React.DragEvent<HTMLElement>) => void
  onDragLeave: (event: React.DragEvent<HTMLElement>) => void
}

export interface InputProps {
  type: 'file'
  multiple: boolean
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  accept?: string
}

export interface UseUploadOptions extends UploaderConfig {
  multiple?: boolean
  accept?: string
  onSuccess?: (upload: FileUpload) => void
  onError?: (upload: FileUpload, error: Error) => void
}

export interface UseUploadReturn {
  files: FileUpload[]
  upload: (input: File | File[] | FileList) => FileUpload[]
  pause: (id: string) => void
  resume: (id: string) => void
  cancel: (id: string) => void
  retry: (id: string) => void
  remove: (id: string) => void
  clear: () => void
  isUploading: boolean
  overallProgress: number
  isDragActive: boolean
  getDropzoneProps: () => DropzoneProps
  getInputProps: () => InputProps
}

export function useUpload(options: UseUploadOptions = {}): UseUploadReturn {
  const optionsRef = React.useRef(options)
  optionsRef.current = options

  const uploaderRef = React.useRef<Uploader | null>(null)
  if (uploaderRef.current === null) {
    const { multiple, accept, onSuccess, onError, ...uploaderConfig } = options
    void multiple
    void accept
    void onSuccess
    void onError
    uploaderRef.current = new Uploader(uploaderConfig)
  }
  const uploader = uploaderRef.current

  const [files, setFiles] = React.useState<FileUpload[]>([])
  const [isDragActive, setDragActive] = React.useState(false)
  const dragCounterRef = React.useRef(0)

  const sync = React.useCallback(() => {
    setFiles(uploader.list())
  }, [uploader])

  React.useEffect(() => {
    const offs = [
      uploader.on('added', sync),
      uploader.on('progress', sync),
      uploader.on('status', sync),
      uploader.on('removed', sync),
      uploader.on('success', (u) => {
        sync()
        optionsRef.current.onSuccess?.(u)
      }),
      uploader.on('error', (u, err) => {
        sync()
        optionsRef.current.onError?.(u, err)
      }),
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [uploader, sync])

  React.useEffect(() => {
    return () => {
      for (const f of uploader.list()) {
        if (f.status === 'uploading') uploader.cancel(f.id)
      }
    }
  }, [uploader])

  const upload = React.useCallback(
    (input: File | File[] | FileList): FileUpload[] => {
      const arr =
        input instanceof File
          ? [input]
          : Array.isArray(input)
            ? input
            : Array.from(input)
      const accept = optionsRef.current.accept
      const multiple = optionsRef.current.multiple ?? true
      const filtered = accept ? arr.filter((f) => matchesAccept(f, accept)) : arr
      const finalList = multiple ? filtered : filtered.slice(0, 1)
      return finalList.map((f) => uploader.add(f))
    },
    [uploader],
  )

  const pause = React.useCallback((id: string) => uploader.pause(id), [uploader])
  const resume = React.useCallback((id: string) => { void uploader.resume(id) }, [uploader])
  const cancel = React.useCallback((id: string) => uploader.cancel(id), [uploader])
  const retry = React.useCallback((id: string) => { void uploader.retry(id) }, [uploader])
  const remove = React.useCallback((id: string) => uploader.remove(id), [uploader])
  const clear = React.useCallback(() => {
    for (const f of uploader.list()) uploader.remove(f.id)
  }, [uploader])

  const overallProgress = React.useMemo(() => {
    if (files.length === 0) return 0
    const totalBytes = files.reduce((sum, f) => sum + f.totalBytes, 0)
    if (totalBytes === 0) return 100
    const uploaded = files.reduce((sum, f) => sum + f.bytesUploaded, 0)
    return Math.min(100, (uploaded / totalBytes) * 100)
  }, [files])

  const isUploading = React.useMemo(
    () => files.some((f) => f.status === 'uploading'),
    [files],
  )

  const getDropzoneProps = React.useCallback((): DropzoneProps => ({
    onDragEnter: (event) => {
      event.preventDefault()
      dragCounterRef.current++
      if (event.dataTransfer.items && event.dataTransfer.items.length > 0) {
        setDragActive(true)
      }
    },
    onDragOver: (event) => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (event) => {
      event.preventDefault()
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
      if (dragCounterRef.current === 0) setDragActive(false)
    },
    onDrop: (event) => {
      event.preventDefault()
      dragCounterRef.current = 0
      setDragActive(false)
      const dropped = event.dataTransfer.files
      if (dropped && dropped.length) upload(dropped)
    },
  }), [upload])

  const getInputProps = React.useCallback((): InputProps => ({
    type: 'file',
    multiple: optionsRef.current.multiple ?? true,
    accept: optionsRef.current.accept,
    onChange: (event) => {
      if (event.target.files) upload(event.target.files)
      event.target.value = ''
    },
  }), [upload])

  return {
    files,
    upload,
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
  }
}

function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept.split(',').map((s) => s.trim()).filter(Boolean)
  if (!tokens.length) return true
  return tokens.some((token) => {
    if (token.startsWith('.')) {
      return file.name.toLowerCase().endsWith(token.toLowerCase())
    }
    if (token.endsWith('/*')) {
      const prefix = token.slice(0, -1)
      return file.type.startsWith(prefix)
    }
    return file.type === token
  })
}
