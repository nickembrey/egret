/** The built example on this computer, under the rules that its public site sends with it. */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
}

const RULES = {
  'Cache-Control': 'private, no-cache',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "font-src 'self' blob: data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
}

export async function serveExample(folder) {
  const server = createServer(async (request, response) => {
    const path = normalize(new URL(request.url, 'http://example').pathname)
    const file = path.endsWith('/') ? `${path}index.html` : path
    try {
      const body = await readFile(join(folder, file))
      response
        .writeHead(200, {
          ...RULES,
          'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        })
        .end(body)
    } catch {
      response.writeHead(404, RULES).end()
    }
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { address: `http://localhost:${server.address().port}/`, close: () => server.close() }
}
