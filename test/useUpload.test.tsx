import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useUpload } from '../src/useUpload.js'
import type { ChunkRequestArgs } from '../src/types.js'

function makeFile(size: number, name = 'test.bin', type = 'application/octet-stream'): File {
  const data = new Uint8Array(size)
  return new File([data], name, { type, lastModified: 1700000000000 })
}

const okRequest = vi.fn(async (_args: ChunkRequestArgs) => undefined)

describe('useUpload', () => {
  it('exposes initial empty state', () => {
    const { result } = renderHook(() => useUpload({ request: okRequest }))
    expect(result.current.files).toEqual([])
    expect(result.current.isUploading).toBe(false)
    expect(result.current.overallProgress).toBe(0)
    expect(result.current.isDragActive).toBe(false)
  })

  it('adds files via upload()', async () => {
    const { result } = renderHook(() =>
      useUpload({ request: okRequest, chunkSize: 1024, autoStart: false }),
    )
    await act(async () => {
      result.current.upload(makeFile(2048, 'a.bin'))
    })
    expect(result.current.files).toHaveLength(1)
    expect(result.current.files[0]?.file.name).toBe('a.bin')
  })

  it('filters files by accept option', async () => {
    const { result } = renderHook(() =>
      useUpload({
        request: okRequest,
        autoStart: false,
        accept: 'image/*',
      }),
    )
    const png = makeFile(100, 'pic.png', 'image/png')
    const txt = makeFile(100, 'doc.txt', 'text/plain')
    await act(async () => {
      result.current.upload([png, txt])
    })
    expect(result.current.files).toHaveLength(1)
    expect(result.current.files[0]?.file.name).toBe('pic.png')
  })

  it('honors multiple=false by keeping only the first file', async () => {
    const { result } = renderHook(() =>
      useUpload({
        request: okRequest,
        autoStart: false,
        multiple: false,
      }),
    )
    await act(async () => {
      result.current.upload([makeFile(50, 'a.bin'), makeFile(50, 'b.bin')])
    })
    expect(result.current.files).toHaveLength(1)
    expect(result.current.files[0]?.file.name).toBe('a.bin')
  })

  it('calls onSuccess callback when an upload completes', async () => {
    const onSuccess = vi.fn()
    const { result } = renderHook(() =>
      useUpload({
        request: okRequest,
        chunkSize: 1024,
        autoStart: true,
        onSuccess,
      }),
    )
    await act(async () => {
      result.current.upload(makeFile(2048, 'done.bin'))
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(onSuccess.mock.calls[0]?.[0].file.name).toBe('done.bin')
  })

  it('reports overall progress and isUploading transitions', async () => {
    const { result } = renderHook(() =>
      useUpload({
        request: okRequest,
        chunkSize: 1024,
        autoStart: true,
      }),
    )
    await act(async () => {
      result.current.upload(makeFile(2048, 'p.bin'))
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(result.current.overallProgress).toBe(100)
    expect(result.current.isUploading).toBe(false)
  })

  it('returns input props with sensible defaults', () => {
    const { result } = renderHook(() =>
      useUpload({ request: okRequest, accept: '.png,.jpg' }),
    )
    const input = result.current.getInputProps()
    expect(input.type).toBe('file')
    expect(input.multiple).toBe(true)
    expect(input.accept).toBe('.png,.jpg')
  })

  it('clear() removes all files', async () => {
    const { result } = renderHook(() =>
      useUpload({ request: okRequest, autoStart: false }),
    )
    await act(async () => {
      result.current.upload([makeFile(10, 'a.bin'), makeFile(10, 'b.bin')])
    })
    expect(result.current.files).toHaveLength(2)
    await act(async () => {
      result.current.clear()
    })
    expect(result.current.files).toHaveLength(0)
  })
})
