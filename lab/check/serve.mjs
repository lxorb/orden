import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
}

export async function serve(root, wanted = 0, other = () => false) {
  const server = createServer(async (request, response) => {
    if (await other(request, response)) return
    const { pathname } = new URL(request.url, 'http://localhost')
    const path = join(root, normalize(decodeURIComponent(pathname)).replace(/^([/\\]|\.\.)+/, '') || 'index.html')
    const found = await stat(path).catch(() => null)
    if (!found?.isFile()) return response.writeHead(404).end('Not found')
    const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '') ?? []
    const start = from ? Number(from) : to ? found.size - Number(to) : 0
    const end = from && to ? Math.min(Number(to), found.size - 1) : found.size - 1
    const part = from !== undefined
    response.writeHead(part ? 206 : 200, {
      'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
      'content-length': end - start + 1,
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      ...(part && { 'content-range': `bytes ${start}-${end}/${found.size}` }),
    })
    createReadStream(path, { start, end }).pipe(response)
  })
  await new Promise((ready) => server.listen(wanted, '127.0.0.1', ready))
  return { port: server.address().port, close: () => server.close() }
}
