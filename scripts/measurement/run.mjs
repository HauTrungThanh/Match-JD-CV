import { randomBytes, createHash } from 'node:crypto'
import { syntheticPdf } from './fixtures.mjs'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { load, options, percentile, requireValue, root, save } from './common.mjs'
import { publicationPayload } from './scenario.mjs'

const config = options({
  execute: { type: 'boolean', default: false },
  count: { type: 'string', default: '100' },
  concurrency: { type: 'string', default: '2' },
  'static-paths': { type: 'string' },
})
if (!config.execute) throw new Error('Use --execute only after approving the AWS experiment and budget')
const count = Number(config.count)
const concurrency = Number(config.concurrency)
if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('count must be 1..100')
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 2) throw new Error('concurrency must be 1..2')
const base = resolve(root, config.out)
const preflight = await load(resolve(base, 'preflight.json'))
if (!preflight.verified || Date.now() - Date.parse(preflight.checkedAt) > 3600000) {
  throw new Error('Run a successful AWS preflight within the last hour')
}
const origin = new URL(preflight.resources.url).origin
if (!/^https:\/\/[a-z0-9]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/.test(origin)) {
  throw new Error('Expected the deployed HTTPS Lambda Function URL from preflight')
}
const hrEmail = requireValue(process.env.JD_BENCH_HR_EMAIL, 'JD_BENCH_HR_EMAIL in local environment')
const hrPassword = requireValue(process.env.JD_BENCH_HR_PASSWORD, 'JD_BENCH_HR_PASSWORD in local environment')
const runId = 'run_' + new Date().toISOString().replace(/[-:.TZ]/g, '') + '_' + randomBytes(3).toString('hex')
const directory = resolve(base, runId)
await mkdir(directory, { recursive: true })
const started = Date.now()
const manifest = {
  runId, startedAt: new Date(started).toISOString(), endedAt: null, origin,
  region: preflight.region, stack: preflight.stack, resources: preflight.resources,
  requestedApplications: count, concurrency, maxRequests: 300, maxElapsedSeconds: 900,
  candidateCount: 10, jobCount: Math.ceil(count / 10), pdfBytes: 128 * 1024,
  generator: 'ASCII PDF, one text page or one synthetic image page, padding to 128 KiB',
  isolation: 'Dedicated tagged stack. No automatic cleanup or submission retries.',
  completedApplications: 0, errors: 0, requests: 0, status: 'running',
}
await save(resolve(directory, 'manifest.json'), manifest)
let stop = false
let inFlight = 0
let maxObservedInFlight = 0
const latencies = []
const jobIds = []
const applications = []
const candidates = []

async function request(path, { phase, method = 'GET', json, form, cookie, expected = 200, pdfBytes = 0 } = {}) {
  if (stop || manifest.requests >= manifest.maxRequests || Date.now() - started > 900000) throw new Error('Run limit reached')
  manifest.requests++
  const sequence = manifest.requests
  const headers = { Origin: origin, 'x-jdm-run': runId, 'x-jdm-phase': phase }
  if (cookie) headers.Cookie = cookie
  if (json) headers['Content-Type'] = 'application/json'
  const start = performance.now()
  const row = { sequence, phase, path, method, pdfBytes, sentAt: new Date().toISOString(), status: null }
  inFlight++
  maxObservedInFlight = Math.max(maxObservedInFlight, inFlight)
  try {
    const response = await fetch(origin + path, {
      method, headers, body: form ?? (json ? JSON.stringify(json) : undefined),
      signal: AbortSignal.timeout(35000), redirect: 'error',
    })
    const body = new Uint8Array(await response.arrayBuffer())
    row.status = response.status
    row.responseBytes = body.byteLength
    row.awsRequestId = response.headers.get('x-jdm-request-id')
    row.ok = response.status === expected
    if (!row.ok) {
      manifest.errors++
      if ([401, 403, 429].includes(response.status) || manifest.errors >= 3) stop = true
      throw new Error(`Unexpected HTTP ${response.status} in ${phase}`)
    }
    let data = null
    if (response.headers.get('content-type')?.includes('application/json')) data = JSON.parse(new TextDecoder().decode(body))
    return { data, body, cookie: response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') }
  } catch (error) {
    if (row.status === null) { manifest.errors++; stop = true }
    row.failure = error.name
    throw error
  } finally {
    row.ms = performance.now() - start
    inFlight--
    if (phase === 'apply' && row.ok) latencies.push(row.ms)
    await appendFile(resolve(directory, 'http.jsonl'), JSON.stringify(row) + '\n', { mode: 0o600 })
  }
}


try {
  await request('/api/jobs', { phase: 'guest' })
  await request('/api/applications', { phase: 'authorization', method: 'POST', expected: 401 })
  const hr = await request('/api/auth/login', { phase: 'setup', method: 'POST', json: { email: hrEmail, password: hrPassword } })
  if (hr.data?.role !== 'recruiter') throw new Error('HR account role check failed')
  for (let index = 0; index < 10; index++) {
    const account = await request('/api/auth/register', { phase: 'setup', method: 'POST', expected: 201,
      json: { name: `Synthetic ${index}`, email: `${runId}-${index}@example.invalid`, password: randomBytes(24).toString('base64url') } })
    if (account.data?.role !== 'candidate') throw new Error('Candidate account role check failed')
    candidates.push(account.cookie)
  }
  for (let index = 0; index < manifest.jobCount; index++) {
    const job = await request('/api/admin/jobs', { phase: 'setup', method: 'POST', cookie: hr.cookie, expected: 201,
      json: publicationPayload(runId, index) })
    jobIds.push(job.data.id)
  }
  const catalogue = (await request('/api/jobs', { phase: 'verify' })).data
  if (catalogue.some((job) => 'criteria' in job || 'criteriaVersion' in job)) throw new Error('Private rubric leaked in public data')
  const fixtures = Object.fromEntries(['text', 'keyword', 'image'].map((kind) => [kind, syntheticPdf(kind)]))
  manifest.fixtures = {}
  for (const [kind, bytes] of Object.entries(fixtures)) {
    manifest.fixtures[kind] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  }
  let next = 0
  async function worker() {
    while (!stop && next < count) {
      const index = next++
      const kind = index % 10 === 9 ? 'image' : index % 10 === 8 ? 'keyword' : 'text'
      const bytes = fixtures[kind]
      const form = new FormData()
      const jobId = jobIds[Math.floor(index / 10)]
      form.set('jobId', jobId)
      form.set('cv', new Blob([bytes], { type: 'application/pdf' }), `synthetic-${index}.pdf`)
      try {
        const result = await request('/api/applications', { phase: 'apply', method: 'POST', form,
          cookie: candidates[index % 10], expected: 201, pdfBytes: bytes.length })
        applications.push({ id: result.data.id, jobId, kind, candidateIndex: index % 10, sha256: manifest.fixtures[kind].sha256 })
        if ('review' in result.data || 'evidence' in result.data) throw new Error('Private evidence leaked to candidate')
        manifest.completedApplications++
      } catch (error) {
        if (!['Error', 'TimeoutError', 'TypeError', 'AbortError'].includes(error.name)) stop = true
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  if (stop || manifest.completedApplications !== count) throw new Error('Incomplete submission run')
  for (const jobId of jobIds) {
    const expected = applications.filter((application) => application.jobId === jobId)
    let result
    for (let attempt = 0; attempt < 5; attempt++) {
      result = (await request(`/api/admin/jobs/${jobId}/applications?withJob=1`, { phase: 'verify', cookie: hr.cookie })).data
      if (result.items.length === expected.length) break
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000))
    }
    if (!result.job.criteriaLocked || result.items.length !== expected.length) throw new Error('HR count or rubric lock check failed')
    for (const application of expected) {
      const record = result.items.find((item) => item.id === application.id)
      if (!record || record.criteriaVersion !== 1) throw new Error('HR application version check failed')
      if (application.kind === 'image' ? !record.manualReview : record.manualReview) throw new Error('PDF review mode check failed')
      const states = Object.values(record.evidence).map((evidence) => evidence.status)
      if (application.kind !== 'image' && (states.length !== 2 || states.some((state) => state !== (application.kind === 'text' ? 'matched' : 'review')))) {
        throw new Error('Evidence check failed')
      }
    }
  }
  const sample = applications[0]
  const download = await request(`/api/admin/applications/${sample.id}/cv`, { phase: 'verify', cookie: hr.cookie })
  if (createHash('sha256').update(download.body).digest('hex') !== sample.sha256) throw new Error('Downloaded PDF differs from uploaded PDF')
  await request(`/api/admin/applications/${sample.id}`, { phase: 'verify', method: 'PATCH', cookie: hr.cookie,
    json: { status: 'Đang xem xét' } })
  let candidateStatusVerified = false
  for (let attempt = 0; attempt < 5 && !candidateStatusVerified; attempt++) {
    const candidateList = (await request('/api/applications', { phase: 'verify', cookie: candidates[sample.candidateIndex] })).data
    candidateStatusVerified = candidateList.some((application) => application.id === sample.id && application.status === 'Đang xem xét')
    if (!candidateStatusVerified) await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000))
  }
  if (!candidateStatusVerified) throw new Error('Candidate status propagation check failed')
  if (config['static-paths']) {
    const paths = JSON.parse(await readFile(resolve(config['static-paths']), 'utf8'))
    if (!Array.isArray(paths) || paths.length > 20 || paths.some((path) => !/^\/(?:$|assets\/[\w.-]+$|images\/[\w.-]+$|favicon\.svg$)/.test(path))) throw new Error('Invalid static paths file, max 20 local paths')
    for (const path of paths) await request(path, { phase: 'static' })
  }
  manifest.status = 'completed'
} catch (error) {
  manifest.status = 'stopped'
  manifest.stopReason = error.message
  process.exitCode = 1
} finally {
  manifest.endedAt = new Date().toISOString()
  manifest.maxObservedInFlight = maxObservedInFlight
  manifest.latency = { scope: 'successful apply HTTP requests, client wall clock', samples: latencies.length,
    p50Ms: percentile(latencies, 0.5), p95Ms: percentile(latencies, 0.95), p99Ms: percentile(latencies, 0.99) }
  manifest.applicationIds = applications.map(({ id, jobId, kind }) => ({ id, jobId, kind }))
  manifest.jobIds = jobIds
  await save(resolve(directory, 'manifest.json'), manifest)
  console.log(JSON.stringify({ directory, status: manifest.status, applications: manifest.completedApplications, requests: manifest.requests, errors: manifest.errors }))
}
