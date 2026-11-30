import { createServer } from 'node:http'
import { createWebHandler } from './web.mjs'

const port = Number(process.env.PORT ?? 4174)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535')
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
// ponytail: init serves static and health only; backend import supplies business routes.
const app = createWebHandler((request) => new URL(request.url).pathname === '/api/health'
  ? Response.json({ status: 'ok', stage: 'init' }, { headers: { 'Cache-Control': 'no-store' } })
  : Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } }))
const server = createServer(async (incoming, outgoing) => {
  function fail(status, message) {
    outgoing.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close' })
    outgoing.end(JSON.stringify({ error: message }))
  }
  if (!hosts.has(incoming.headers.host) || !incoming.url?.startsWith('/') || incoming.url.startsWith('//') || incoming.url.includes('\\')) return fail(400, 'Invalid request')
  if (incoming.method !== 'GET' && incoming.method !== 'HEAD') return fail(405, 'Method not allowed')
  try {
    const response = await app(new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers: incoming.headers }))
    const bytes = incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer())
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(bytes)
  } catch {
    if (!outgoing.headersSent) fail(500, 'Internal server error')
    else outgoing.end()
  }
})
server.requestTimeout = 30_000
server.on('error', () => { console.error('Local server could not start'); process.exitCode = 1 })
server.listen(port, '127.0.0.1', () => console.log(`Match JD-CV init: http://127.0.0.1:${port}/`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close())
