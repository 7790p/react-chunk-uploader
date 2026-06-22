import { describe, expect, it, vi } from 'vitest'
import { Uploader } from '../src/Uploader.js'
import { memoryStorage } from '../src/storage.js'
import type { ChunkRequestArgs, ChunkRequestResult } from '../src/types.js'

function makeFile(size: number, name = 'test.bin'): File {
  const data = new Uint8Array(size)
  return new File([data], name, { type: 'application/octet-stream', lastModified: 1700000000000 })
}

function waitFor<T>(check: () => T | undefined, timeoutMs = 1000): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const interval = setInterval(() => {
      const value = check()
      if (value !== undefined && value !== false) {
        clearInterval(interval)
        resolve(value as T)
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(interval)
        reject(new Error('waitFor timeout'))
      }
    }, 5)
  })
}

describe('Uploader', () => {
  it('uploads all chunks and emits success', async () => {
    const seen: number[] = []
    const request = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      seen.push(args.chunkIndex)
      return { isComplete: args.chunkIndex === args.totalChunks - 1, result: 'done' }
    })
    const uploader = new Uploader({
      chunkSize: 100,
      concurrency: 2,
      retry: false,
      persistKey: false,
      request,
    })
    const onSuccess = vi.fn()
    uploader.on('success', onSuccess)

    const handle = uploader.add(makeFile(350))
    await waitFor(() => uploader.get(handle.id)?.status === 'success')

    expect(seen.sort((a, b) => a - b)).toEqual([0, 1, 2, 3])
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(uploader.get(handle.id)?.progress).toBe(100)
    expect(uploader.get(handle.id)?.result).toBe('done')
  })

  it('retries failed chunks and recovers', async () => {
    let chunk1Tries = 0
    const request = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      if (args.chunkIndex === 1) {
        chunk1Tries++
        if (chunk1Tries < 3) throw new Error('flake')
      }
      return { isComplete: args.chunkIndex === args.totalChunks - 1 }
    })
    const uploader = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: { attempts: 3, initialDelay: 1, maxDelay: 1, jitter: false, factor: 1 },
      persistKey: false,
      request,
    })
    const handle = uploader.add(makeFile(300))
    await waitFor(() => uploader.get(handle.id)?.status === 'success')
    expect(chunk1Tries).toBe(3)
  })

  it('emits error when retries are exhausted', async () => {
    const request = vi.fn(async (): Promise<ChunkRequestResult> => {
      throw new Error('always')
    })
    const uploader = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: { attempts: 2, initialDelay: 1, maxDelay: 1, jitter: false, factor: 1 },
      persistKey: false,
      request,
    })
    const onError = vi.fn()
    uploader.on('error', onError)
    const handle = uploader.add(makeFile(200))
    await waitFor(() => uploader.get(handle.id)?.status === 'error')
    expect(onError).toHaveBeenCalled()
  })

  it('pauses and resumes from where it left off', async () => {
    const seen: number[] = []
    let pauseTriggered = false
    const request = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      if (!pauseTriggered && args.chunkIndex === 1) {
        pauseTriggered = true
        await new Promise((r) => setTimeout(r, 5))
      }
      await new Promise((r) => setTimeout(r, 1))
      if (args.signal.aborted) throw new DOMException('aborted', 'AbortError')
      seen.push(args.chunkIndex)
      return { isComplete: args.chunkIndex === args.totalChunks - 1 }
    })
    const uploader = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: false,
      persistKey: false,
      request,
    })
    const handle = uploader.add(makeFile(400))

    await waitFor(() => seen.includes(0))
    uploader.pause(handle.id)
    expect(uploader.get(handle.id)?.status).toBe('paused')

    await new Promise((r) => setTimeout(r, 10))
    const seenBefore = [...seen]

    await uploader.resume(handle.id)
    await waitFor(() => uploader.get(handle.id)?.status === 'success', 2000)

    expect(seen.length).toBeGreaterThan(seenBefore.length)
    expect(uploader.get(handle.id)?.uploadedChunks.size).toBe(4)
  })

  it('cancels in-flight uploads', async () => {
    const request = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 100)
        args.signal.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
      return { isComplete: false }
    })
    const uploader = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: false,
      persistKey: false,
      request,
    })
    const handle = uploader.add(makeFile(500))
    await new Promise((r) => setTimeout(r, 10))
    uploader.cancel(handle.id)
    expect(uploader.get(handle.id)?.status).toBe('canceled')
  })

  it('throws if no endpoint and no custom request is provided', async () => {
    const uploader = new Uploader({
      chunkSize: 100,
      retry: false,
      persistKey: false,
    })
    const errorListener = vi.fn()
    uploader.on('error', errorListener)
    uploader.add(makeFile(200))
    await waitFor(() => errorListener.mock.calls.length > 0)
    expect(errorListener).toHaveBeenCalled()
  })

  it('persists progress and resumes a re-added file', async () => {
    const storage = memoryStorage()
    let firstRunChunks = 0

    const request1 = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      if (args.chunkIndex >= 2) throw new Error('halt')
      firstRunChunks++
      return { isComplete: false }
    })

    const file = makeFile(400)

    const u1 = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: false,
      storage,
      persistKey: 'test',
      request: request1,
    })
    const h1 = u1.add(file)
    await waitFor(() => u1.get(h1.id)?.status === 'error')
    expect(firstRunChunks).toBe(2)

    const seen2: number[] = []
    const request2 = vi.fn(async (args: ChunkRequestArgs): Promise<ChunkRequestResult> => {
      seen2.push(args.chunkIndex)
      return { isComplete: args.chunkIndex === args.totalChunks - 1 }
    })

    const u2 = new Uploader({
      chunkSize: 100,
      concurrency: 1,
      retry: false,
      storage,
      persistKey: 'test',
      request: request2,
    })
    const h2 = u2.add(file)
    await waitFor(() => u2.get(h2.id)?.status === 'success', 2000)
    // Progress restored: only chunks 2 and 3 should be re-uploaded
    expect(seen2.sort((a, b) => a - b)).toEqual([2, 3])
  })
})
