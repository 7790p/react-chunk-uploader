export class UploadError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = 'UploadError'
  }
}

export class ChunkUploadError extends UploadError {
  constructor(
    public readonly chunkIndex: number,
    message: string,
    cause?: unknown,
  ) {
    super(message, cause)
    this.name = 'ChunkUploadError'
  }
}

export class UploadAbortedError extends UploadError {
  constructor(message = 'Upload aborted') {
    super(message)
    this.name = 'UploadAbortedError'
  }
}

export class MaxRetriesExceededError extends UploadError {
  constructor(public readonly attempts: number, cause?: unknown) {
    super(`Max retries (${attempts}) exceeded`, cause)
    this.name = 'MaxRetriesExceededError'
  }
}
