// One sequential GET per public asset. This is not a concurrency/load test.
import https from 'node:https'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { phase: { type: 'string' } } })
const phase = values.phase
if (!['before', 'after'].includes(phase)) throw new Error('Use --phase before or --phase after')
const base = 'https://rzknkxhn4fzh7jyinbmeckhtba0mwxmp.lambda-url.ap-southeast-1.on.aws'
const root = fileURLToPath(new URL('../', import.meta.url))
const agent = new https.Agent({ keepAlive: false })

function read(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    const request = https.get(new URL(path, base + '/'), { agent, headers: { 'accept-encoding': 'br, gzip', ...headers } }, (response) => {
      const firstByteMs = performance.now() - started
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        const body = Buffer.concat(chunks)
        resolve({ path, status: response.statusCode, bytes: body.length,
          firstByteMs, totalMs: performance.now() - started,
          cacheControl: response.headers['cache-control'], contentEncoding: response.headers['content-encoding'] ?? 'identity',
          etag: response.headers.etag ?? null, body })
      })
    })
    request.setTimeout(20000, () => request.destroy(new Error('Public asset timeout')))
    request.on('error', reject)
  })
}

try {
  const home = await read('/', { 'accept-encoding': 'identity' })
  const html = home.body.toString('utf8')
  const script = /src="([^" ]+\.js)"/.exec(html)?.[1]
  const css = /href="([^" ]+\.css)"/.exec(html)?.[1]
  const paths = phase === 'before' ? [
    '/images/office-team.jpg', '/images/home-interview-1920.webp', '/images/jobs-workplace.jpg', '/images/companies-team.jpg',
  ] : await Promise.all(['office-team-1920-', 'home-interview-1920-', 'jobs-workplace-1920-', 'companies-team-1600-'].map(async (prefix) => {
    const names = await readdir(root + 'dist/assets')
    const name = names.find((entry) => entry.startsWith(prefix) && entry.endsWith('.webp'))
    if (!name) throw new Error('Build missing photo: ' + prefix)
    return '/assets/' + name
  }))
  const measurements = [home]
  for (const path of [...paths, script, css].filter(Boolean)) measurements.push(await read(path))
  const photo = measurements.find((entry) => entry.path === paths[0])
  if (photo?.etag) measurements.push({ ...await read(paths[0], { 'if-none-match': photo.etag }), conditionalRequest: true })
  for (const item of measurements) delete item.body
  const report = { recordedAt: new Date().toISOString(), phase, region: 'ap-southeast-1', base,
    scope: 'Single sequential public GETs from this machine, including network time. Not 500-user results, Lambda billed duration, cold/warm proof or an AWS bill.',
    measurements }
  await mkdir(root + '.local/performance-500', { recursive: true })
  await writeFile(root + `.local/performance-500/${phase}.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
} finally { agent.destroy() }
