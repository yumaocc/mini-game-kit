// Local development only. Expose only files inside this starter, even if a symlink points outside.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { extname, join, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = await realpath(fileURLToPath(new URL('.', import.meta.url)))
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.html': 'text/html',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}
const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
  try {
    const url = new URL(req.url, 'http://localhost')
    const segments = decodeURIComponent(url.pathname).slice(1).split('/')
    if (segments.some((part) => part.startsWith('.') || part === 'node_modules' || part.includes('\\')))
      throw new Error()
    const file = await realpath(join(root, url.pathname === '/' ? 'index.html' : segments.join('/')))
    const sub = relative(root, file)
    if (!sub || sub.startsWith('..') || isAbsolute(sub)) throw new Error()
    const data = await readFile(file)
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => {
  console.log('本机空工程 http://127.0.0.1:' + server.address().port + '/')
})
