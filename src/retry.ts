import type { RetryConfig } from './types.js'
import { MaxRetriesExceededError, UploadAbortedError } from './errors.js'

export const DEFAULT_RETRY: RetryConfig = {
  attempts: 3,
  initialDelay: 500,
  maxDelay: 30_000,
  factor: 2,
  jitter: true,
}

export function normalizeRetry(
  retry: Partial<RetryConfig> | false | undefined,
): RetryConfig | null {
  if (retry === false) return null
  return { ...DEFAULT_RETRY, ...(retry ?? {}) }
}

export function computeBackoff(attempt: number, config: RetryConfig): number {
  const raw = config.initialDelay * Math.pow(config.factor, attempt - 1)
  let delay = Math.min(raw, config.maxDelay)
  if (config.jitter) {
    delay = delay * (0.5 + Math.random() * 0.5)
  }
  return Math.round(delay)
}

export interface AttemptOptions {
  retry: RetryConfig | null
  signal: AbortSignal
  onRetry?: (attempt: number, error: unknown) => void
}

export async function withRetry<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: AttemptOptions,
): Promise<T> {
  const { retry, signal, onRetry } = options
  const max = retry ? retry.attempts : 1
  let lastErr: unknown

  for (let attempt = 1; attempt <= max; attempt++) {
    if (signal.aborted) throw new UploadAbortedError()
    try {
      return await fn(signal)
    } catch (err) {
      if (signal.aborted) throw new UploadAbortedError()
      if (isAbortError(err)) throw new UploadAbortedError()
      lastErr = err
      if (attempt >= max || !retry) break
      onRetry?.(attempt, err)
      await sleep(computeBackoff(attempt, retry), signal)
    }
  }

  throw new MaxRetriesExceededError(max, lastErr)
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException && err.name === 'AbortError'
  ) || (err instanceof Error && err.name === 'AbortError')
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadAbortedError())
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new UploadAbortedError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
