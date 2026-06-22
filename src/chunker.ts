export const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024

export function sliceFile(file: File, chunkSize: number): Blob[] {
  if (chunkSize <= 0) throw new Error('chunkSize must be > 0')
  if (file.size === 0) return [file.slice(0, 0)]

  const chunks: Blob[] = []
  let offset = 0
  while (offset < file.size) {
    const end = Math.min(offset + chunkSize, file.size)
    chunks.push(file.slice(offset, end))
    offset = end
  }
  return chunks
}

export function countChunks(fileSize: number, chunkSize: number): number {
  if (fileSize === 0) return 1
  return Math.ceil(fileSize / chunkSize)
}

export function getChunk(file: File, index: number, chunkSize: number): Blob {
  const start = index * chunkSize
  const end = Math.min(start + chunkSize, file.size)
  return file.slice(start, end)
}

export function fingerprint(file: File): string {
  return [
    file.name,
    file.size,
    file.lastModified,
    file.type || 'application/octet-stream',
  ].join(':')
}
