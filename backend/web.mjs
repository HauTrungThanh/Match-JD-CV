import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const media = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2',
}

const security = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com",
}

function preferredEncodings(header) {
  const preferences = new Map(header.split(',').map((part) => {
    const [name, ...parameters] = part.trim().toLowerCase().split(';')
    const quality = parameters.map((value) => value.trim()).find((value) => value.startsWith('q='))
    const weight = quality === undefined ? 1 : Number(quality.slice(2))
    return [name, Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : 0]
  }))
  const weight = (name) => preferences.get(name) ?? (name === 'identity'
    ? (preferences.get('*') === 0 ? 0 : 0.001) : preferences.get('*') ?? 0)
  return ['br', 'gzip', 'identity'].filter((name) => weight(name) > 0)
    .sort((first, second) => weight(second) - weight(first))
}

async function serve(path, request) {
  const method = request.method
  if (method !== 'GET' && method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
  const file = path === '/' ? 'index.html' :
    /^(?:\/(?:assets|images)\/[\w.-]+|\/(?:favicon\.svg|theme\.js))$/.test(path) ? path.slice(1) : ''
  const contentType = media[extname(file)]
  if (!file || !contentType) return new Response('Not found', { status: 404 })
  try {
    const original = await readFile(join(dist, file))
    let data, encoding
    for (const candidate of preferredEncodings(request.headers.get('accept-encoding') ?? '')) {
      if (candidate === 'identity') { data = original; break }
      try {
        data = await readFile(join(dist, file + (candidate === 'br' ? '.br' : '.gz')))
        encoding = candidate
        break
      } catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    if (!data) return new Response('No acceptable encoding', { status: 406 })
    const etag = '"' + createHash('sha256').update(data).digest('hex') + '"'
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': file.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      ETag: etag, Vary: 'Accept-Encoding',
      ...(encoding ? { 'Content-Encoding': encoding } : {}),
    }
    const matches = request.headers.get('if-none-match')?.split(',')
      .some((value) => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag)
    if (matches) return new Response(null, { status: 304, headers })
    return new Response(method === 'HEAD' ? null : data, { headers: {
      ...headers, 'Content-Length': String(data.length),
    } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

export function createWebHandler(api) {
  return async (request, requester) => {
    const { pathname, protocol } = new URL(request.url)
    const response = pathname.startsWith('/api/') ? await api(request, requester) : await serve(pathname, request)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(security)) headers.set(key, value)
    if (protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000')
    return new Response(response.body, { status: response.status, headers })
  }
}
