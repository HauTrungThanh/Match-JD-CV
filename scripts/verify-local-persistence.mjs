// Synthetic-only, separate-process persistence checks. No AWS clients or real user database.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bootstrapAdmin, createApi } from '../backend/api.mjs'
import { starterJobs } from '../backend/fixtures.mjs'
import { openLocalStore } from '../backend/storage/local-store.mjs'
import { cvPdf } from '../backend/tests/helpers/pdf.mjs'

const script = fileURLToPath(import.meta.url), root = resolve(dirname(script), '..')
const [mode, directory] = process.argv.slice(2)
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function basicProbe() {
  const { openLocalStore: openBasic } = await import(pathToFileURL(join(directory, 'basic-store.mjs')))
  const store = await openBasic(join(directory, 'basic'))
  try {
    if (mode === 'basic-write') {
      assert.equal(await store.create('synthetic:record', { title: 'Synthetic persistence probe' }, { scope: 'probe' }), true)
      await store.putFile('synthetic.pdf', Buffer.from('Synthetic file bytes; not a personal CV.'))
    } else {
      assert.equal((await store.get('synthetic:record')).title, 'Synthetic persistence probe')
      assert.equal((await store.list('probe')).length, 1)
      assert.equal((await store.getFile('synthetic.pdf')).bytes.toString(), 'Synthetic file bytes; not a personal CV.')
    }
    return { phase: mode, passed: true }
  } finally { store.close() }
}

async function currentProbe() {
  const store = await openLocalStore(join(directory, 'current'))
  const api = createApi(store), origin = 'http://127.0.0.1:4174'
  const request = (path, { session, method = 'GET', data, form } = {}) => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const probePath = join(directory, 'synthetic-probe.json')
  try {
    if (mode === 'current-write') {
      await bootstrapAdmin(store, { email: 'persistence-hr@example.invalid', password: 'Synthetic-persistence-42!', seedJobs: starterJobs })
      const registered = await request('/api/auth/register', { method: 'POST', data: {
        name: 'Synthetic Persistence Candidate', email: 'persistence-candidate@example.invalid', password: 'Synthetic-persistence-42!',
      } })
      assert.equal(registered.status, 201)
      const session = registered.headers.get('set-cookie').split(';')[0]
      const jobs = await (await request('/api/jobs')).json()
      assert.ok(jobs.length > 0, 'explicit synthetic seed must produce public jobs')
      const form = new FormData(), file = cvPdf()
      const expectedHash = hash(Buffer.from(await file.arrayBuffer()))
      form.set('cv', file)
      const uploaded = await request('/api/cvs', { method: 'POST', form, session })
      assert.equal(uploaded.status, 201)
      const cv = await uploaded.json()
      assert.equal(cv.currentVersion.processingState, 'Completed')
      const applicationForm = new FormData()
      applicationForm.set('jobId', jobs[0].id); applicationForm.set('cvId', cv.id); applicationForm.set('cvVersionId', cv.currentVersionId)
      const applied = await request('/api/applications', { method: 'POST', form: applicationForm, session })
      assert.equal(applied.status, 201)
      const application = await applied.json()
      await writeFile(probePath, JSON.stringify({ session, cvId: cv.id, versionId: cv.currentVersionId,
        applicationId: application.id, jobId: jobs[0].id, jobCount: jobs.length, expectedHash }), { mode: 0o600, flag: 'wx' })
    } else {
      const probe = JSON.parse(await readFile(probePath, 'utf8')), session = probe.session
      assert.equal((await (await request('/api/session', { session })).json()).role, 'candidate')
      const cvs = await (await request('/api/cvs', { session })).json()
      assert.equal(cvs.find((cv) => cv.id === probe.cvId).currentVersionId, probe.versionId)
      const parsed = await (await request(`/api/cvs/${probe.cvId}/versions/${probe.versionId}/parsed`, { session })).json()
      assert.equal(parsed.document.documentId, probe.versionId)
      const file = await request(`/api/cvs/${probe.cvId}/versions/${probe.versionId}/file`, { session })
      assert.equal(file.status, 200); assert.equal(hash(Buffer.from(await file.arrayBuffer())), probe.expectedHash)
      const application = (await (await request('/api/applications', { session })).json()).find((item) => item.id === probe.applicationId)
      assert.equal(application.cvVersionId, probe.versionId); assert.equal(application.jobSnapshot.id, probe.jobId)
      assert.equal((await (await request('/api/jobs')).json()).length, probe.jobCount)
      assert.equal((await request(`/api/cvs/${probe.cvId}/versions/${probe.versionId}/file`)).status, 401)
    }
    return { phase: mode, passed: true }
  } finally { store.close() }
}

if (mode?.startsWith('basic-')) console.log(JSON.stringify(await basicProbe()))
else if (mode?.startsWith('current-')) console.log(JSON.stringify(await currentProbe()))
else {
  const probeParent = join(root, '.local', 'persistence-probes')
  await mkdir(probeParent, { recursive: true })
  const parent = await realpath(probeParent), prefix = 'jd-v2-persistence-'
  const temporary = await mkdtemp(join(parent, prefix))
  try {
    const basicRef = execFileSync('git', ['rev-parse', 'main'], { cwd: root, encoding: 'utf8' }).trim()
    const basicSource = execFileSync('git', ['show', `${basicRef}:backend/storage/local-store.mjs`], { cwd: root })
    await writeFile(join(temporary, 'basic-store.mjs'), basicSource, { flag: 'wx' })
    const checks = ['basic-write', 'basic-read', 'current-write', 'current-read'].map((phase) => JSON.parse(execFileSync(
      process.execPath, [script, phase, temporary], { cwd: root, encoding: 'utf8', timeout: 30_000, windowsHide: true },
    )))
    console.log(JSON.stringify({ collectedAt: new Date().toISOString(), scope: 'local synthetic only', basicRef,
      node: process.version, separateProcesses: 4, checks, checked: ['Basic SQLite record/file persistence',
        'Current API session, job, CV metadata/parsed fields, original file hash, application CV version/JD snapshot',
        'Unauthenticated file denial'], notChecked: ['Basic full browser workflow', 'Cloud persistence/redeploy', 'Load or billing'],
    }, null, 2))
  } finally {
    // Verify the absolute deletion target stays inside the named temporary parent.
    const resolved = await realpath(temporary)
    assert.equal(dirname(resolved).toLowerCase(), parent.toLowerCase())
    assert.ok(basename(resolved).startsWith(prefix))
    await rm(resolved, { recursive: true, force: true })
  }
}
