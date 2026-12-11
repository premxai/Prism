#!/usr/bin/env node
/**
 * Serves the production build (dist/) and the real /api/lesson handler on one port, the way
 * Vercel does — so the public demo is the built app, not a dev server.
 * The handler is bundled once with esbuild into .server/lesson.js.
 */
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const PORT = Number(process.env.PORT ?? process.argv[2] ?? 5199)
const ROOT = new URL('../dist/', import.meta.url).pathname
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon'
}

const { default: lesson } = await import(new URL('../.server/lesson.js', import.meta.url).pathname)

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/api/lesson') {
    try {
      await lesson(req, res)
    } catch (err) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: String(err) }))
    }
    return
  }
  const safe = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '')
  let file = join(ROOT, safe)
  try {
    const info = await stat(file)
    if (info.isDirectory()) file = join(file, 'index.html')
  } catch {
    file = join(ROOT, 'index.html') // SPA fallback (hash routes make this rare)
  }
  try {
    const body = await readFile(file)
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      // Hashed asset names can be cached hard; the HTML must not be.
      'cache-control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable'
    })
    res.end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
})

server.listen(PORT, '0.0.0.0', () => console.log(`visual tutor on http://0.0.0.0:${PORT}`))
