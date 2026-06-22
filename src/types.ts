export type UploadStatus =
  | 'pending'
  | 'uploading'
  | 'paused'
  | 'success'
  | 'error'
  | 'canceled'

export interface ChunkRequestArgs {
  file: File
  chunk: Blob
  chunkIndex: number
  totalChunks: number
  uploadId: string
  signal: AbortSignal
}

export interface ChunkRequestResult {
  isComplete?: boolean
  result?: unknown
}

export type ChunkRequestFn = (
  args: ChunkRequestArgs,
) => Promise<ChunkRequestResult | void>

export interface RetryConfig {
  attempts: number
  initialDelay: number
  maxDelay: number
  factor: number
  jitter: boolean
}

export interface UploaderConfig {
  endpoint?: string
  chunkSize?: number
  concurrency?: number
  retry?: Partial<RetryConfig> | false
  headers?: Record<string, string> | (() => Record<string, string>)
  request?: ChunkRequestFn
  autoStart?: boolean
  persistKey?: string | false
  storage?: PersistAdapter
}

export interface FileUpload {
  id: string
  file: File
  status: UploadStatus
  bytesUploaded: number
  totalBytes: number
  progress: number
  uploadedChunks: Set<number>
  totalChunks: number
  error?: Error
  result?: unknown
  startedAt?: number
  finishedAt?: number
}

export interface UploaderEvents {
  added: (upload: FileUpload) => void
  progress: (upload: FileUpload) => void
  success: (upload: FileUpload) => void
  error: (upload: FileUpload, error: Error) => void
  status: (upload: FileUpload) => void
  removed: (id: string) => void
}

export interface PersistAdapter {
  get(key: string): string | null | Promise<string | null>
  set(key: string, value: string): void | Promise<void>
  remove(key: string): void | Promise<void>
}

export interface PersistedState {
  id: string
  fileName: string
  fileSize: number
  fileType: string
  uploadedChunks: number[]
  chunkSize: number
}
