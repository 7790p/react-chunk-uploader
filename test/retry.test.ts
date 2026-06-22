import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_RETRY,
  computeBackoff,
  normalizeRetry,
  withRetry,
} from '../src/retry.js'
import { MaxRetriesExceededError, UploadAbortedError } from '../src/errors.js'

describe('normalizeRetry', () => {
  it('returns null when retry is false', () => {
    expect(normalizeRetry(false)).toBeNull()
  })
  it('uses defaults when retry is undefined', () => {
    expect(normalizeRetry(undefined)).toEqual(DEFAULT_RETRY)
  })
  it('merges partial config over defaults', () => {
    const r = normalizeRetry({ attempts: 5 })
    expect(r?.attempts).toBe(5)
    expect(r?.initialDelay).toBe(DEFAULT_RETRY.initialDelay)
  })
})

describe('computeBackoff', () => {
  it('grows exponentially without jitter', () => {
    const cfg = { ...DEFAULT_RETRY, jitter: false, initialDelay: 100, factor: 2 }
    expect(computeBackoff(1, cfg)).toBe(100)
    expect(computeBackoff(2, cfg)).toBe(200)
    expect(computeBackoff(3, cfg)).toBe(400)
  })
  it('respects maxDelay', () => {
    const cfg = { ...DEFAULT_RETRY, jitter: false, initialDelay: 1000, maxDelay: 1500, factor: 2 }
    expect(computeBackoff(5, cfg)).toBe(1500)
  })
  it('with jitter, stays within [delay/2, delay]', () => {
    const cfg = { ...DEFAULT_RETRY, jitter: true, initialDelay: 1000, factor: 2 }
    for (let i = 0; i < 50; i++) {
      const v = computeBackoff(2, cfg)
      expect(v).toBeGreaterThanOrEqual(1000)
      expect(v).toBeLessThanOrEqual(2000)
    }
  })
})

describe('withRetry', () => {
  it('returns successful result on first try', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    const result = await withRetry(fn, {
      retry: { ...DEFAULT_RETRY, initialDelay: 1, maxDelay: 1, jitter: false },
      signal: new AbortController().signal,
    })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('retries on failure up to max attempts', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('fail1'))
      .mockRejectedValueOnce(new Error('fail2'))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, {
      retry: { ...DEFAULT_RETRY, attempts: 3, initialDelay: 1, maxDelay: 1, jitter: false },
      signal: new AbortController().signal,
    })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('throws MaxRetriesExceededError after exhausting attempts', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'))
    await expect(
      withRetry(fn, {
        retry: { ...DEFAULT_RETRY, attempts: 2, initialDelay: 1, maxDelay: 1, jitter: false },
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(MaxRetriesExceededError)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('throws UploadAbortedError if signal already aborted', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    const fn = vi.fn().mockResolvedValue('ok')
    await expect(
      withRetry(fn, {
        retry: { ...DEFAULT_RETRY, initialDelay: 1, jitter: false },
        signal: ctrl.signal,
      }),
    ).rejects.toBeInstanceOf(UploadAbortedError)
    expect(fn).not.toHaveBeenCalled()
  })

  it('does not retry when retry config is null', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'))
    await expect(
      withRetry(fn, { retry: null, signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(MaxRetriesExceededError)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('calls onRetry between attempts', async () => {
    const onRetry = vi.fn()
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue('ok')
    await withRetry(fn, {
      retry: { ...DEFAULT_RETRY, attempts: 2, initialDelay: 1, maxDelay: 1, jitter: false },
      signal: new AbortController().signal,
      onRetry,
    })
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error))
  })
})
