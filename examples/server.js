// Minimal Express server that matches react-chunk-uploader's default protocol.
//
// Each chunk arrives as POST /upload with:
//   - raw bytes as the HTTP body (NOT multipart)
//   - X-Upload-Id, X-Chunk-Index, X-Chunk-Count, X-File-Name (URL-encoded),
//     X-File-Size, X-File-Type as headers
//
// Run:
//   npm install
//   node server.js

import {
  existsSync,
  mkdirSync,
  readdirSync,
  createReadStream,
  createWriteStream,
  unlinkSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import express from 'express'
import cors from 'cors'

const ROOT = '.uploads'
if (!existsSync(ROOT)) mkdirSync(ROOT, { recursive: true })

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

const app = express()

app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'X-Upload-Id',
      'X-Chunk-Index',
      'X-Chunk-Count',
      'X-File-Name',
      'X-File-Size',
      'X-File-Type',
    ],
  }),
)

app.post('/upload', async (req, res) => {
  const uploadId = req.header('X-Upload-Id')
  const chunkIndex = req.header('X-Chunk-Index')
  const totalChunks = req.header('X-Chunk-Count')
  const fileNameEncoded = req.header('X-File-Name')

  if (!uploadId || chunkIndex == null || !totalChunks || !fileNameEncoded) {
    return res.status(400).json({ error: 'missing required headers' })
  }

  const buffer = await readRawBody(req)

  console.log('[recv]', {
    uploadId,
    chunkIndex,
    totalChunks,
    bodyLength: buffer.length,
  })

  if (buffer.length === 0) {
    return res.status(400).json({ error: 'empty chunk body' })
  }

  const fileName = decodeURIComponent(fileNameEncoded)
  const idx = Number(chunkIndex)
  const total = Number(totalChunks)

  const dir = join(ROOT, uploadId)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })

  const chunkPath = join(dir, String(idx))
  writeFileSync(chunkPath, buffer)

  const present = readdirSync(dir).length

  if (present === total) {
    const finalPath = join(ROOT, `${uploadId}-${fileName}`)
    await new Promise((resolve, reject) => {
      const out = createWriteStream(finalPath)
      out.on('error', reject)
      out.on('finish', resolve)
      ;(async () => {
        for (let i = 0; i < total; i++) {
          const partPath = join(dir, String(i))
          await new Promise((r, j) => {
            const rs = createReadStream(partPath)
            rs.on('error', j)
            rs.on('end', r)
            rs.pipe(out, { end: false })
          })
        }
        out.end()
      })().catch(reject)
    })

    for (let i = 0; i < total; i++) unlinkSync(join(dir, String(i)))
    rmdirSync(dir)

    console.log(`[done] ${fileName} -> ${finalPath}`)
    return res.json({ complete: true, url: `/files/${uploadId}-${fileName}` })
  }

  res.json({ complete: false, received: present, total })
})

app.use('/files', express.static(ROOT))

const PORT = 3001
app.listen(PORT, () => console.log(`upload server listening on :${PORT}`))
