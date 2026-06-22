import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CHUNK_SIZE,
  countChunks,
  fingerprint,
  getChunk,
  sliceFile,
} from '../src/chunker.js'

function makeFile(size: number, name = 'test.bin', type = 'application/octet-stream'): File {
  const data = new Uint8Array(size)
  for (let i = 0; i < size; i++) data[i] = i % 256
  return new File([data], name, { type, lastModified: 1700000000000 })
}

describe('chunker', () => {
  describe('countChunks', () => {
    it('returns 1 for an empty file', () => {
      expect(countChunks(0, 1024)).toBe(1)
    })
    it('returns ceil(fileSize/chunkSize)', () => {
      expect(countChunks(1024, 256)).toBe(4)
      expect(countChunks(1025, 256)).toBe(5)
      expect(countChunks(255, 256)).toBe(1)
    })
  })

  describe('sliceFile', () => {
    it('slices into evenly sized chunks', () => {
      const file = makeFile(1024)
      const chunks = sliceFile(file, 256)
      expect(chunks).toHaveLength(4)
      for (const c of chunks) expect(c.size).toBe(256)
    })
    it('makes the last chunk smaller when size is not a multiple', () => {
      const file = makeFile(1000)
      const chunks = sliceFile(file, 256)
      expect(chunks).toHaveLength(4)
      expect(chunks[3].size).toBe(232)
    })
    it('handles a chunk size larger than the file', () => {
      const file = makeFile(100)
      const chunks = sliceFile(file, 1024)
      expect(chunks).toHaveLength(1)
      expect(chunks[0].size).toBe(100)
    })
    it('returns one empty chunk for an empty file', () => {
      const file = makeFile(0)
      const chunks = sliceFile(file, 1024)
      expect(chunks).toHaveLength(1)
      expect(chunks[0].size).toBe(0)
    })
    it('throws on non-positive chunk size', () => {
      const file = makeFile(100)
      expect(() => sliceFile(file, 0)).toThrow()
      expect(() => sliceFile(file, -1)).toThrow()
    })
  })

  describe('getChunk', () => {
    it('returns the correct slice for index', () => {
      const file = makeFile(1000)
      const c0 = getChunk(file, 0, 256)
      const c3 = getChunk(file, 3, 256)
      expect(c0.size).toBe(256)
      expect(c3.size).toBe(232)
    })
  })

  describe('fingerprint', () => {
    it('is stable for the same file', () => {
      const a = makeFile(100, 'a.bin')
      const b = makeFile(100, 'a.bin')
      expect(fingerprint(a)).toBe(fingerprint(b))
    })
    it('differs for different name/size', () => {
      const a = makeFile(100, 'a.bin')
      const b = makeFile(101, 'a.bin')
      const c = makeFile(100, 'b.bin')
      expect(fingerprint(a)).not.toBe(fingerprint(b))
      expect(fingerprint(a)).not.toBe(fingerprint(c))
    })
  })

  it('exports a sane DEFAULT_CHUNK_SIZE', () => {
    expect(DEFAULT_CHUNK_SIZE).toBeGreaterThan(1024 * 1024)
  })
})
