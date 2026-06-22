import {
  ChunkUploadError,
  UploadAbortedError,
  UploadError,
} from './errors.js'
import {
  DEFAULT_CHUNK_SIZE,
  countChunks,
  fingerprint,
  getChunk,
} from './chunker.js'
import { normalizeRetry, withRetry } from './retry.js'
import {
  PersistenceManager,
  localStorageAdapter,
  memoryStorage,
} from './storage.js'
import type {
  ChunkRequestArgs,
  ChunkRequestFn,
  ChunkRequestResult,
  FileUpload,
  RetryConfig,
  UploaderConfig,
  UploaderEvents,
} from './types.js'

interface InternalUpload extends FileUpload {
  abortController: AbortController
  inflight: number
  pendingChunks: number[]
}

const DEFAULT_CONCURRENCY = 3

let idCounter = 0
const nextId = () => `u_${Date.now().toString(36)}_${(++idCounter).toString(36)}`

export class Uploader {
  private config: Required<Omit<UploaderConfig, 'retry' | 'storage' | 'persistKey' | 'request' | 'headers' | 'endpoint'>> & {
    endpoint: string | undefined
    request: ChunkRequestFn
    headers: () => Record<string, string>
    retry: RetryConfig | null
  }
  private uploads = new Map<string, InternalUpload>()
  private listeners: { [K in keyof UploaderEvents]?: Set<UploaderEvents[K]> } = {}
  private persistence: PersistenceManager | null = null

  constructor(config: UploaderConfig = {}) {
    const headers = config.headers ?? {}
    const headersFn = typeof headers === 'function' ? headers : () => headers

    this.config = {
      endpoint: config.endpoint,
      chunkSize: config.chunkSize ?? DEFAULT_CHUNK_SIZE,
      concurrency: config.concurrency ?? DEFAULT_CONCURRENCY,
      autoStart: config.autoStart ?? true,
      retry: normalizeRetry(config.retry),
      headers: headersFn,
      request: config.request ?? this.defaultRequest.bind(this),
    }

    if (config.persistKey !== false) {
      const adapter = config.storage ?? localStorageAdapter() ?? memoryStorage()
      const namespace = typeof config.persistKey === 'string' ? config.persistKey : 'default'
      this.persistence = new PersistenceManager(adapter, namespace)
    }
  }

  add(file: File): FileUpload {
    const id = nextId()
    const totalChunks = countChunks(file.size, this.config.chunkSize)
    const upload: InternalUpload = {
      id,
      file,
      status: 'pending',
      bytesUploaded: 0,
      totalBytes: file.size,
      progress: 0,
      uploadedChunks: new Set(),
      totalChunks,
      abortController: new AbortController(),
      inflight: 0,
      pendingChunks: Array.from({ length: totalChunks }, (_, i) => i),
    }
    this.uploads.set(id, upload)
    this.emit('added', upload)
    if (this.config.autoStart) {
      void this.restoreProgress(upload).then(() => this.start(id))
    } else {
      void this.restoreProgress(upload)
    }
    return this.toPublic(upload)
  }

  async start(id: string): Promise<void> {
    const upload = this.uploads.get(id)
    if (!upload) return
    if (upload.status === 'uploading' || upload.status === 'success') return
    if (upload.abortController.signal.aborted) {
      upload.abortController = new AbortController()
    }
    this.setStatus(upload, 'uploading')
    if (!upload.startedAt) upload.startedAt = Date.now()
    await this.drive(upload)
  }

  pause(id: string): void {
    const upload = this.uploads.get(id)
    if (!upload || upload.status !== 'uploading') return
    upload.abortController.abort()
    upload.abortController = new AbortController()
    this.setStatus(upload, 'paused')
  }

  resume(id: string): Promise<void> {
    const upload = this.uploads.get(id)
    if (!upload || upload.status !== 'paused') return Promise.resolve()
    return this.start(id)
  }

  cancel(id: string): void {
    const upload = this.uploads.get(id)
    if (!upload) return
    upload.abortController.abort()
    this.setStatus(upload, 'canceled')
    void this.persistence?.clear(this.persistKeyFor(upload))
  }

  retry(id: string): Promise<void> {
    const upload = this.uploads.get(id)
    if (!upload || upload.status !== 'error') return Promise.resolve()
    upload.error = undefined
    upload.abortController = new AbortController()
    return this.start(id)
  }

  remove(id: string): void {
    const upload = this.uploads.get(id)
    if (!upload) return
    if (upload.status === 'uploading') upload.abortController.abort()
    this.uploads.delete(id)
    void this.persistence?.clear(this.persistKeyFor(upload))
    this.emit('removed', id)
  }

  list(): FileUpload[] {
    return Array.from(this.uploads.values()).map((u) => this.toPublic(u))
  }

  get(id: string): FileUpload | undefined {
    const u = this.uploads.get(id)
    return u ? this.toPublic(u) : undefined
  }

  on<K extends keyof UploaderEvents>(event: K, listener: UploaderEvents[K]): () => void {
    let set = this.listeners[event] as Set<UploaderEvents[K]> | undefined
    if (!set) {
      set = new Set()
      ;(this.listeners as Record<K, Set<UploaderEvents[K]>>)[event] = set
    }
    set.add(listener)
    return () => set!.delete(listener)
  }

  private emit<K extends keyof UploaderEvents>(event: K, ...args: Parameters<UploaderEvents[K]>): void {
    const set = this.listeners[event] as Set<UploaderEvents[K]> | undefined
    if (!set) return
    for (const fn of set) {
      try { (fn as (...a: unknown[]) => void)(...args) } catch { /* swallow listener errors */ }
    }
  }

  private setStatus(upload: InternalUpload, status: FileUpload['status']): void {
    if (upload.status === status) return
    upload.status = status
    this.emit('status', this.toPublic(upload))
  }

  private toPublic(upload: InternalUpload): FileUpload {
    return {
      id: upload.id,
      file: upload.file,
      status: upload.status,
      bytesUploaded: upload.bytesUploaded,
      totalBytes: upload.totalBytes,
      progress: upload.progress,
      uploadedChunks: new Set(upload.uploadedChunks),
      totalChunks: upload.totalChunks,
      error: upload.error,
      result: upload.result,
      startedAt: upload.startedAt,
      finishedAt: upload.finishedAt,
    }
  }

  private async drive(upload: InternalUpload): Promise<void> {
    const signal = upload.abortController.signal
    const queue = upload.pendingChunks.filter((i) => !upload.uploadedChunks.has(i))
    const limit = this.config.concurrency
    let cursor = 0
    let failed = false

    const next = async (): Promise<void> => {
      while (cursor < queue.length && !signal.aborted && !failed) {
        const idx = queue[cursor++]
        if (upload.uploadedChunks.has(idx)) continue
        upload.inflight++
        try {
          const result = await this.uploadChunk(upload, idx, signal)
          upload.uploadedChunks.add(idx)
          upload.bytesUploaded = this.recountBytes(upload)
          upload.progress = upload.totalBytes === 0
            ? 100
            : Math.min(100, (upload.bytesUploaded / upload.totalBytes) * 100)
          if (result?.isComplete || upload.uploadedChunks.size === upload.totalChunks) {
            upload.result = result?.result
          }
          await this.persistence?.save({
            id: this.persistKeyFor(upload),
            fileName: upload.file.name,
            fileSize: upload.file.size,
            fileType: upload.file.type,
            chunkSize: this.config.chunkSize,
            uploadedChunks: Array.from(upload.uploadedChunks),
          })
          this.emit('progress', this.toPublic(upload))
        } catch (err) {
          if (signal.aborted || err instanceof UploadAbortedError) return
          failed = true
          upload.error = err instanceof UploadError
            ? err
            : new ChunkUploadError(idx, 'Chunk upload failed', err)
          this.setStatus(upload, 'error')
          this.emit('error', this.toPublic(upload), upload.error)
          return
        } finally {
          upload.inflight--
        }
      }
    }

    const workers = Array.from({ length: Math.min(limit, queue.length) }, () => next())
    await Promise.all(workers)

    if (signal.aborted || failed) return

    if (upload.uploadedChunks.size === upload.totalChunks) {
      upload.finishedAt = Date.now()
      this.setStatus(upload, 'success')
      this.emit('success', this.toPublic(upload))
      void this.persistence?.clear(this.persistKeyFor(upload))
    }
  }

  private persistKeyFor(upload: InternalUpload): string {
    return `${fingerprint(upload.file)}::${this.config.chunkSize}`
  }

  private recountBytes(upload: InternalUpload): number {
    let total = 0
    for (const idx of upload.uploadedChunks) {
      const start = idx * this.config.chunkSize
      const end = Math.min(start + this.config.chunkSize, upload.totalBytes)
      total += end - start
    }
    return total
  }

  private async uploadChunk(
    upload: InternalUpload,
    chunkIndex: number,
    parentSignal: AbortSignal,
  ): Promise<ChunkRequestResult | void> {
    const chunk = getChunk(upload.file, chunkIndex, this.config.chunkSize)
    const args: ChunkRequestArgs = {
      file: upload.file,
      chunk,
      chunkIndex,
      totalChunks: upload.totalChunks,
      uploadId: upload.id,
      signal: parentSignal,
    }
    return withRetry(
      (signal) => Promise.resolve(this.config.request({ ...args, signal })),
      {
        retry: this.config.retry,
        signal: parentSignal,
      },
    )
  }

  private async restoreProgress(upload: InternalUpload): Promise<void> {
    if (!this.persistence) return
    const key = this.persistKeyFor(upload)
    const existing = await this.persistence.load(key)
    if (
      existing &&
      existing.fileName === upload.file.name &&
      existing.fileSize === upload.file.size &&
      existing.chunkSize === this.config.chunkSize
    ) {
      for (const idx of existing.uploadedChunks) {
        if (idx < upload.totalChunks) upload.uploadedChunks.add(idx)
      }
      upload.bytesUploaded = this.recountBytes(upload)
      upload.progress = upload.totalBytes === 0
        ? 100
        : (upload.bytesUploaded / upload.totalBytes) * 100
    }
  }

  private async defaultRequest(args: ChunkRequestArgs): Promise<ChunkRequestResult | void> {
    if (!this.config.endpoint) {
      throw new UploadError(
        'No endpoint configured. Either pass `endpoint` to the Uploader or provide a custom `request` function.',
      )
    }
    const headers = {
      ...this.config.headers(),
      'X-Upload-Id': args.uploadId,
      'X-Chunk-Index': String(args.chunkIndex),
      'X-Chunk-Count': String(args.totalChunks),
      'X-File-Name': encodeURIComponent(args.file.name),
      'X-File-Size': String(args.file.size),
      'X-File-Type': args.file.type || 'application/octet-stream',
    }
    const res = await fetch(this.config.endpoint, {
      method: 'POST',
      headers,
      body: args.chunk,
      signal: args.signal,
    })
    if (!res.ok && res.status !== 409) {
      throw new ChunkUploadError(
        args.chunkIndex,
        `Server responded ${res.status} ${res.statusText}`,
      )
    }
    const isComplete = args.chunkIndex === args.totalChunks - 1
    if (!isComplete) return { isComplete: false }
    const text = await res.text()
    let parsed: unknown = text
    try { parsed = JSON.parse(text) } catch { /* keep as text */ }
    return { isComplete: true, result: parsed }
  }
}
