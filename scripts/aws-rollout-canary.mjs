// Read-only rollout check; never logs response bodies, cookies or credentials.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { toIsoDateTime } from '../shared/job-dates.mjs'

const { values } = parseArgs({ options: { origin: { type: 'string' }, out: { type: 'string' } } })
const origin = values.origin
assert.match(origin ?? '', /^https:\/\/[a-z0-9]+\.lambda-url\.ap-southeast-1\.on\.aws$/)
assert.ok(values.out, 'Pass an explicit evidence output path')
const root = resolve(import.meta.dirname, '..'), started = Date.now(), rows = []
const report = { startedAt: new Date(started).toISOString(), origin, maxRequests: 20, maxSeconds: 300,
  concurrency: 1, writes: 0, status: 'running', rows, limitations: 'Public/guest checks only; no authenticated CV/HR/worker execution or load/Billing measurement.' }
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function get(path, status = 200, extraHeaders = {}) {
  assert.match(path, /^\/(?:[a-zA-Z0-9_.\/-]*)$/)
  assert.ok(rows.length < 20 && Date.now() - started < 300000, 'Canary limit reached')
  const row = { path, expected: status, sentAt: new Date().toISOString() }
  rows.push(row)
  const before = performance.now()
  try {
    const response = await fetch(origin + path, { headers: { 'Accept-Encoding': 'identity', ...extraHeaders },
      redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(Math.min(35000, 300000 - (Date.now() - started))) })
    row.status = response.status
    row.requestId = response.headers.get('x-amzn-requestid')
    const bytes = Buffer.from(await response.arrayBuffer())
    row.bytes = bytes.length
    assert.equal(response.status, status, `HTTP contract failed: ${path}`)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    if (path.startsWith('/api/')) assert.equal(response.headers.get('cache-control'), 'no-store')
    return { bytes, headers: response.headers, json: () => JSON.parse(bytes.toString('utf8')) }
  } finally { row.ms = performance.now() - before }
}

try {
  const home = await get('/'), localHome = await readFile(resolve(root, 'dist/index.html'))
  assert.equal(hash(home.bytes), hash(localHome), 'Deployed index differs from local build')
  report.indexSha256 = hash(home.bytes)
  for (const asset of new Set([...localHome.toString().matchAll(/(?:src|href)="\.\/(assets\/[^"/]+\.(?:js|css))"/g)].map((m) => m[1]))) {
    const response = await get('/' + asset)
    assert.equal(hash(response.bytes), hash(await readFile(resolve(root, 'dist', asset))), 'Deployed asset differs from build')
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    assert.equal((await get('/' + asset, 304, { 'If-None-Match': response.headers.get('etag') })).bytes.length, 0)
  }
  assert.deepEqual((await get('/api/auth/options')).json(), { demo: false })
  assert.deepEqual((await get('/api/jobs/mode')).json(), { mode: 'legacy', numberedPages: false })
  const jobs = (await get('/api/jobs')).json()
  assert.ok(Array.isArray(jobs) && jobs.length > 0)
  report.jobCount = jobs.length
  for (const job of jobs) {
    for (const key of ['criteria', 'criteriaVersion', 'criteriaSnapshot', 'assessment', 'evidence', 'ownerId']) assert.equal(Object.hasOwn(job, key), false)
    for (const field of ['publishedAt', 'applicationDeadline']) assert.ok(job[field] === null || toIsoDateTime(job[field]) === job[field], 'Invalid public date')
  }
  assert.match(jobs[0].id, /^[a-z0-9-]+$/)
  const detail = (await get('/api/jobs/' + jobs[0].id)).json()
  assert.deepEqual(detail, jobs[0], 'Catalogue/detail diverged')
  assert.ok(Array.isArray((await get('/api/companies')).json()))
  for (const path of ['/api/profile', '/api/profile/professional', '/api/cvs', '/api/applications', '/api/admin/jobs',
    '/api/admin/applications/' + 'f'.repeat(64) + '/profile']) await get(path, 401)
  report.status = 'passed'
} catch (error) {
  report.status = 'failed'
  report.failure = { name: error.name, check: error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'Request or local evidence read failed' }
  process.exitCode = 1
} finally {
  report.endedAt = new Date().toISOString()
  const out = resolve(values.out)
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  console.log(JSON.stringify({ status: report.status, requests: rows.length, writes: 0, evidence: out }))
}
