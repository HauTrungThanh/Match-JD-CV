import assert from 'node:assert/strict'
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { starterJobs } from '../fixtures.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf as syntheticPdf } from './helpers/pdf.mjs'

const origin = 'http://127.0.0.1:4174'
const testPassword = 'Test-only-password-32!'

function cvPdf() {
  const content = 'BT /F1 12 Tf 72 700 Td (Built REST API services in Python and PostgreSQL.) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new File([pdf], 'test-cv.pdf', { type: 'application/pdf' })
}

test('guest browse, candidate submission, and admin ownership against the actual API', async (t) => {
  const parent = await realpath(tmpdir())
  const directory = await mkdtemp(join(parent, 'jd-match-api-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  async function request(path, { method = 'GET', data, form, session, requestOrigin = origin, handler = api } = {}) {
    const headers = new Headers()
    if (method !== 'GET') headers.set('Origin', requestOrigin)
    if (session) headers.set('Cookie', session)
    if (data) headers.set('Content-Type', 'application/json')
    return handler(new Request(origin + path, { method, headers, body: form ?? (data ? JSON.stringify(data) : undefined) }))
  }
  function sessionFrom(response) {
    const header = response.headers.get('set-cookie')
    assert.match(header, /HttpOnly; SameSite=Lax/)
    return header.split(';')[0]
  }
  async function signIn(email) {
    const response = await request('/api/auth/login', { method: 'POST', data: { email, password: testPassword } })
    assert.equal(response.status, 200)
    return sessionFrom(response)
  }
  try {
    await bootstrapAdmin(store, { email: 'admin@example.com', password: testPassword, seedJobs: starterJobs })
    await bootstrapAdmin(store, { email: 'other-admin@example.com', password: testPassword })
    const publicJobs = await (await request('/api/jobs')).json()
    assert.equal(publicJobs.length, 2)
    assert.deepEqual(Object.keys(publicJobs[0]), [
      'id', 'title', 'department', 'location', 'summary', 'responsibilities', 'company', 'workMode', 'employmentType', 'overtime', 'salary',
      'schedule', 'address', 'requirements', 'benefits', 'experience',
      'publishedAt', 'applicationDeadline', 'applicationAvailability',
    ])
    assert.equal((await request('/api/admin/jobs')).status, 401)
    assert.equal((await request('/api/applications', { method: 'POST' })).status, 401)
    assert.equal((await request('/api/auth/register', { method: 'POST', data: { role: 'recruiter' } })).status, 403)

    const signUp = await request('/api/auth/register', {
      method: 'POST', data: { name: 'Ứng viên thử', email: 'candidate@example.com', password: testPassword },
    })
    assert.equal(signUp.status, 201)
    const candidate = sessionFrom(signUp)
    assert.equal((await request('/api/admin/jobs', { session: candidate })).status, 403)
    assert.equal((await request('/api/admin/jobs', { method: 'POST', session: candidate })).status, 403)

    const administrator = await signIn('admin@example.com')
    const outsider = await signIn('other-admin@example.com')
    const data = {
      confirmed: true,
      title: 'Kiểm thử JD', company: 'Công ty thử nghiệm', department: 'Engineering', location: 'Hà Nội',
      workMode: 'Từ xa', employmentType: 'Toàn thời gian', overtime: 'Không yêu cầu', salary: '20–30 triệu/tháng',
      schedule: { days: 'Thứ 2 – Thứ 6', start: '09:00', end: '18:00' },
      address: 'Văn phòng thử nghiệm', experience: 'Từ 2 năm',
      requirements: ['Có kinh nghiệm phát triển API.'], benefits: ['Ngân sách học tập.'],
      summary: 'Triển khai dịch vụ cho khách hàng.', responsibilities: ['Duy trì dịch vụ'],
      criteria: [{ label: 'Python', weight: 100, required: true }],
      applicationDeadline: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    }
    assert.equal((await request('/api/admin/jobs', { method: 'POST', data, session: administrator, requestOrigin: 'https://elsewhere.example' })).status, 403)
    const posted = await request('/api/admin/jobs', { method: 'POST', data, session: administrator })
    assert.equal(posted.status, 201)
    let job = await posted.json()
    assert.equal(job.criteria[0].weight, 100)
    const published = (await (await request('/api/jobs')).json()).find((item) => item.id === job.id)
    assert.equal(published.title, data.title)
    assert.equal(published.company, data.company)
    assert.equal(published.location, data.location)
    assert.equal(published.workMode, data.workMode)
    assert.equal(published.employmentType, data.employmentType)
    assert.equal(published.overtime, data.overtime)
    assert.equal(published.salary, data.salary)
    assert.deepEqual(published.schedule, data.schedule)
    assert.deepEqual(published.requirements, data.requirements)
    assert.deepEqual(published.benefits, data.benefits)
    assert.equal(published.address, data.address)
    assert.equal(published.experience, data.experience)
    assert.equal(published.publishedAt, job.publishedAt)
    assert.equal(published.applicationDeadline, job.applicationDeadline)
    const originalPublishedAt = job.publishedAt
    const originalDeadline = job.applicationDeadline
    assert.equal(published.criteria, undefined)
    assert.equal(published.criteriaVersion, undefined)
    assert.equal(published.criteriaLocked, undefined)
    assert.equal((await request(`/api/admin/jobs/${job.id}/applications`, { session: outsider })).status, 404)

    const criteriaPath = `/api/admin/jobs/${job.id}/criteria`
    const nextRubric = { criteriaVersion: job.criteriaVersion, criteria: [
      { label: 'Python', weight: 70, required: true },
      { label: 'Git', weight: 30, required: false },
    ] }
    const edit = (session, rubric = nextRubric) => request(criteriaPath, { method: 'PATCH', data: rubric, session })
    assert.equal((await edit(candidate)).status, 403)
    assert.equal((await edit(outsider)).status, 404)
    const edited = await edit(administrator)
    assert.equal(edited.status, 200)
    job = await edited.json()
    assert.equal(job.criteriaVersion, 2)
    assert.equal(job.criteria[0].weight, 70)
    assert.equal(job.publishedAt, originalPublishedAt)
    assert.equal(job.applicationDeadline, originalDeadline)
    assert.equal((await store.get('job:' + job.id)).publishedAt, originalPublishedAt)
    assert.equal((await edit(administrator)).status, 409)

    function form(jobId = job.id) {
      const payload = new FormData()
      payload.set('jobId', jobId)
      payload.set('cv', cvPdf())
      return payload
    }
    const applied = await request('/api/applications', { method: 'POST', session: candidate, form: form() })
    assert.equal(applied.status, 201)
    const application = await applied.json()
    assert.equal(application.evidence, undefined)
    assert.equal(application.criteriaVersion, undefined)
    assert.equal(application.assessment, undefined)
    assert.equal((await request('/api/applications', { method: 'POST', session: candidate, form: form() })).status, 409)
    assert.equal((await edit(administrator, { ...nextRubric, criteriaVersion: 2 })).status, 409)

    const inbox = await (await request(`/api/admin/jobs/${job.id}/applications`, { session: administrator })).json()
    assert.equal(inbox[0].criteriaVersion, 2)
    assert.equal(inbox[0].assessment.algorithmVersion, 'rubric-evidence-v1')
    assert.equal(inbox[0].assessment.criteriaVersion, 2)
    assert.equal(inbox[0].assessment.score, 70)
    assert.equal(inbox[0].assessment.requiredMatched, 1)
    assert.equal(inbox[0].assessment.requiredCount, 1)
    assert.equal(inbox[0].assessment.status, 'qualified')
    assert.equal((await store.get('application:' + application.id)).assessment, undefined)
    const candidateItems = await (await request('/api/applications', { session: candidate })).json()
    assert.ok(candidateItems.every((item) => item.assessment === undefined && item.evidence === undefined))
    const snapshot = await (await request(`/api/admin/jobs/${job.id}/applications?withJob=1`, { session: administrator })).json()
    assert.equal(snapshot.job.criteriaLocked, true)
    assert.equal(snapshot.job.criteriaVersion, snapshot.items[0].criteriaVersion)
    const storedJob = await store.get('job:' + job.id)
    await store.update('job:' + job.id, { ...storedJob, criteriaLocked: false })
    assert.equal((await edit(administrator, { ...nextRubric, criteriaVersion: 2 })).status, 409)
    await store.update('job:' + job.id, storedJob)
    assert.equal(inbox[0].evidence[job.criteria[0].id].status, 'matched')
    assert.match(inbox[0].evidence[job.criteria[0].id].quote, /Python/)
    const cvPath = `/api/admin/applications/${application.id}/cv`
    assert.equal((await request(cvPath, { session: candidate })).status, 403)
    assert.equal((await request(cvPath, { session: outsider })).status, 404)
    assert.match((await request(cvPath, { session: administrator })).headers.get('content-disposition'), /^attachment/)
    assert.equal((await request(`/api/admin/applications/${application.id}`, {
      method: 'PATCH', data: { status: 'Mời phỏng vấn' }, session: administrator,
    })).status, 200)
    assert.equal((await (await request('/api/applications', { session: candidate })).json())[0].status, 'Mời phỏng vấn')

    await t.test('workflow policy enforces ownership, forward-only updates and idempotency', async () => {
      const path = `/api/admin/applications/${application.id}`
      const change = (status, session = administrator, handler = api) => request(path, {
        method: 'PATCH', data: { status }, session, handler,
      })
      assert.equal((await change('Đã kết thúc')).status, 200)
      // Already at the last step: backward requests must not change the stored application.
      assert.equal((await change('Đã nộp')).status, 409)
      assert.equal((await change('Mời phỏng vấn')).status, 409)
      assert.equal((await change('Hired')).status, 400)
      assert.equal((await change(null)).status, 400)
      assert.equal((await change('Đã kết thúc', candidate)).status, 403)
      assert.equal((await change('Đã kết thúc', outsider)).status, 404)
      assert.equal((await request(path, { method: 'PATCH', data: { status: 'Đã kết thúc' } })).status, 401)

      const key = 'application:' + application.id
      let applicationWrites = 0
      const observeWrites = createApi({
        ...store,
        async update(recordKey, ...args) {
          if (recordKey === key) applicationWrites += 1
          return store.update(recordKey, ...args)
        },
        async transact(operations) {
          applicationWrites += operations.filter((operation) => operation.key === key && operation.type !== 'check').length
          return store.transact(operations)
        },
      })
      const unchanged = await change('Đã kết thúc', administrator, observeWrites)
      assert.equal(unchanged.status, 200)
      assert.equal((await unchanged.json()).status, 'Đã kết thúc')
      assert.equal(applicationWrites, 0)
      assert.equal((await store.get(key)).status, 'Đã kết thúc')

      const stored = await store.get(key)
      assert.equal(await store.update(key, { ...stored, status: 'legacy-unknown' }, stored), true)
      assert.equal((await change('Đã nộp')).status, 409)
      assert.equal((await store.get(key)).status, 'legacy-unknown')
      assert.equal(await store.update(key, stored), true)
    })

    await t.test('simultaneous status changes reject a stale write instead of overwriting the winner', { timeout: 5000 }, async () => {
      const key = 'application:' + application.id
      const stored = await store.get(key)
      // Synthetic legacy intermediate state has no recorded history. Do not pair a
      // past status with the terminal history created by the preceding subtest.
      assert.equal(await store.update(key, { ...stored, status: 'Đang xem xét', statusHistoryVersion: undefined, statusHistory: undefined }, stored), true)
      const { promise: bothRead, resolve: releaseReads } = Promise.withResolvers()
      let reads = 0
      const handler = createApi({
        ...store,
        async get(recordKey) {
          const value = await store.get(recordKey)
          if (recordKey === key && reads < 2) {
            reads += 1
            if (reads === 2) releaseReads()
            await bothRead
          }
          return value
        },
      })
      const responses = await Promise.all(['Mời phỏng vấn', 'Đã kết thúc'].map((status) => request(
        `/api/admin/applications/${application.id}`, { method: 'PATCH', data: { status }, session: administrator, handler },
      )))
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409])
      const winner = await responses.find((response) => response.status === 200).json()
      assert.equal((await store.get(key)).status, winner.status)
      const candidateView = await (await request('/api/applications', { session: candidate })).json()
      assert.equal(candidateView.find((item) => item.id === application.id).status, winner.status)
    })

    await t.test('private assessments keep pending/manual states unscored and never leak through candidate APIs', async () => {
      for (const mode of ['pending', 'manual']) {
        const response = await request('/api/admin/jobs', { method: 'POST', session: administrator,
          data: { ...data, title: 'Synthetic ' + mode } })
        const job = await response.json()
        const payload = new FormData()
        payload.set('jobId', job.id)
        payload.set('cv', syntheticPdf(mode === 'manual' ? 'Unreadable scan' : undefined))
        const submitted = await request('/api/applications', { method: 'POST', session: candidate, form: payload,
          handler: mode === 'pending' ? createApi(store, { deferReview: true }) : api })
        assert.equal(submitted.status, 201)
        const publicItem = await submitted.json()
        assert.equal(publicItem.assessment, undefined)
        const items = await (await request(`/api/admin/jobs/${job.id}/applications`, { session: administrator })).json()
        assert.equal(items[0].assessment.status, mode)
        assert.equal(items[0].assessment.score, null)
        assert.equal(items[0].assessment.algorithmVersion, 'rubric-evidence-v1')
        const ownItems = await (await request('/api/applications', { session: candidate })).json()
        assert.equal(ownItems.find((item) => item.id === publicItem.id).assessment, undefined)
      }
    })

    await t.test('concurrent submissions keep one application and its PDF', { timeout: 5000 }, async () => {
      const posted = await request('/api/admin/jobs', {
        method: 'POST', session: administrator, data: { ...data, title: 'Kiểm thử nộp hồ sơ đồng thời' },
      })
      assert.equal(posted.status, 201)
      const { id: jobId } = await posted.json()
      const { promise: bothRead, resolve: releaseReads } = Promise.withResolvers()
      let missingApplicationReads = 0
      const uploadedKeys = []
      const handler = createApi({
        ...store,
        async get(key) {
          const value = await store.get(key)
          // Let both requests see the missing application before either can write it.
          if (key.startsWith('application:') && value === null && missingApplicationReads < 2) {
            missingApplicationReads += 1
            if (missingApplicationReads === 2) releaseReads()
            await bothRead
          }
          return value
        },
        async putFile(key, bytes) {
          await store.putFile(key, bytes)
          uploadedKeys.push(key)
        },
      })
      const submit = () => request('/api/applications', { method: 'POST', session: candidate, form: form(jobId), handler })
      const responses = await Promise.all([submit(), submit()])
      assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409])
      const applications = await store.list('job:' + jobId)
      assert.equal(applications.length, 1)
      assert.equal(uploadedKeys.length, 2)
      const remainingFiles = await readdir(join(directory, 'uploads'))
      assert.deepEqual(uploadedKeys.filter((key) => remainingFiles.includes(key)), [applications[0].fileKey])
    })

    await t.test('a rubric edit during the first submission triggers a review with the new version', { timeout: 5000 }, async () => {
      const posted = await request('/api/admin/jobs', {
        method: 'POST', session: administrator, data: { ...data, title: 'Kiểm thử đổi tiêu chí khi nộp CV' },
      })
      assert.equal(posted.status, 201)
      const { id: jobId, criteriaVersion } = await posted.json()
      let updatedJob
      const handler = createApi({
        ...store,
        async createAndUpdate(...args) {
          if (!updatedJob) {
            const result = await request(`/api/admin/jobs/${jobId}/criteria`, {
              method: 'PATCH', session: administrator,
              data: { criteriaVersion, criteria: [{ label: 'PostgreSQL', weight: 100, required: true }] },
            })
            assert.equal(result.status, 200)
            updatedJob = await result.json()
          }
          return store.createAndUpdate(...args)
        },
      })
      const response = await request('/api/applications', { method: 'POST', session: candidate, form: form(jobId), handler })
      assert.equal(response.status, 201)
      const snapshot = await (await request(`/api/admin/jobs/${jobId}/applications?withJob=1`, { session: administrator })).json()
      assert.equal(snapshot.job.criteriaLocked, true)
      assert.equal(snapshot.items[0].criteriaVersion, updatedJob.criteriaVersion)
      assert.equal(snapshot.items[0].evidence[updatedJob.criteria[0].id].status, 'matched')
    })

    assert.equal((await request('/api/auth/logout', { method: 'POST', session: candidate })).status, 200)
    assert.equal((await request('/api/applications', { session: candidate })).status, 401)
  } finally {
    store.close()
    if (dirname(directory) === parent) await rm(directory, { recursive: true, force: true })
  }
})
