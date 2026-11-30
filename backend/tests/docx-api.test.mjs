import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi, bootstrapAdmin } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { processTask } from '../processing/worker.mjs'
import { docxMime } from '../documents/formats.mjs'
import { syntheticDocx } from './helpers/docx.mjs'
import { cvPdf } from './helpers/pdf.mjs'

test('DOCX CV/JD use actual sync and isolated-worker flows; private files, immutable pin and unscored manual application remain correct', async () => {
  for (const asynchronous of [false, true]) {
    const directory = await mkdtemp(join(tmpdir(), 'jd-docx-api-')), store = await openLocalStore(directory)
    const api = createApi(store, { documentProcessing: asynchronous ? {} : false, deferReview: true })
    const origin = 'http://127.0.0.1:4174', password = 'Synthetic-docx-api-password42!'
    const request = (path, { session, data, form, method = data || form ? 'POST' : 'GET' } = {}) => api(new Request(origin + path, {
      method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: form ?? (data ? JSON.stringify(data) : undefined),
    }))
    const upload = (name, bytes, extra = {}) => {
      const form = new FormData(); form.set(name, new File([bytes], 'synthetic.docx', { type: docxMime }))
      for (const [key, value] of Object.entries(extra)) form.set(key, String(value))
      return form
    }
    try {
      await bootstrapAdmin(store, { email: 'docx-hr@example.invalid', password })
      const hr = (await request('/api/auth/login', { data: { email: 'docx-hr@example.invalid', password } })).headers.get('set-cookie').split(';')[0]
      const candidate = (await request('/api/auth/register', { data: { name: 'Synthetic', email: 'docx-candidate@example.invalid', password } })).headers.get('set-cookie').split(';')[0]
      const other = (await request('/api/auth/register', { data: { name: 'Other', email: 'docx-other@example.invalid', password } })).headers.get('set-cookie').split(';')[0]
      const bytes = syntheticDocx(['Họ tên: Ứng viên tổng hợp', 'Kỹ năng: React.js, AWS', 'Học vấn', 'Cử nhân Công nghệ thông tin'])
      const response = await request('/api/cvs', { session: candidate, form: upload('cv', bytes) })
      assert.equal(response.status, 201)
      const cv = await response.json(), version = await store.get('cv-version:' + cv.currentVersionId)
      assert.equal(version.sourceType, 'docx')
      if (asynchronous) assert.equal((await processTask(store, cv.currentVersion.processingTaskId)).state, 'Completed')
      const parsed = await (await request(`/api/cvs/${cv.id}/versions/${cv.currentVersionId}/parsed`, { session: candidate })).json()
      assert.equal(parsed.document.sourceType, 'docx'); assert.equal(parsed.processingState, 'Completed')
      const filePath = `/api/cvs/${cv.id}/versions/${cv.currentVersionId}/file`
      assert.equal((await request(filePath, { session: other })).status, 404)
      assert.equal((await request(filePath, { session: hr })).status, 403)
      const file = await request(filePath, { session: candidate })
      assert.equal(file.headers.get('content-type'), docxMime); assert.match(file.headers.get('content-disposition'), /^attachment; filename="cv.docx"/)
      assert.equal(file.headers.get('cache-control'), 'no-store'); assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes)
      assert.equal((await request('/api/profile/cv', { session: candidate })).headers.get('content-type'), docxMime)

      const draftResponse = await request('/api/admin/job-drafts', { session: hr, form: upload('jd', syntheticDocx([
        'Vị trí: Frontend Developer', 'Nhiệm vụ: Xây dựng giao diện React dễ sử dụng.', 'Yêu cầu: JavaScript',
      ]), { company: 'Synthetic DOCX Company' }) })
      assert.equal(draftResponse.status, 201)
      const draft = await draftResponse.json()
      if (asynchronous) assert.equal((await processTask(store, draft.processingTaskId)).state, 'Completed')
      const reviewed = await (await request('/api/admin/job-drafts/' + draft.id, { session: hr })).json()
      assert.equal(reviewed.fields.title, 'Frontend Developer'); assert.ok(reviewed.warnings.includes('docx-text-only'))
      assert.equal((await request('/api/admin/job-drafts/' + draft.id, { session: candidate })).status, 403)
      assert.deepEqual(await (await request('/api/jobs')).json(), [])

      const posted = await request('/api/admin/jobs', { session: hr, data: { confirmed: true, title: 'Synthetic Frontend',
        company: 'Synthetic DOCX Company', location: 'HCM', department: 'Engineering', summary: 'Build accessible synthetic interfaces.', responsibilities: ['Build UI'],
        criteria: [{ label: 'React', weight: 100, required: true }] } })
      assert.equal(posted.status, 201)
      const job = await posted.json(), form = new FormData()
      form.set('jobId', job.id); form.set('cvId', cv.id); form.set('cvVersionId', cv.currentVersionId)
      const applied = await request('/api/applications', { session: candidate, form })
      assert.equal(applied.status, 201)
      const application = await applied.json()
      const raw = await request('/api/applications', { session: other, form: upload('cv', bytes, { jobId: job.id }) })
      assert.equal(raw.status, 201)
      const inbox = await (await request(`/api/admin/jobs/${job.id}/applications`, { session: hr })).json()
      for (const item of inbox) {
        assert.equal(item.reviewState, 'manual'); assert.equal(item.manualReview, true); assert.equal(item.assessment.score, null)
      }
      const nextForm = new FormData(); nextForm.set('cv', cvPdf()); nextForm.set('revision', String(cv.revision))
      assert.equal((await request('/api/cvs/' + cv.id + '/versions', { session: candidate, form: nextForm })).status, 201)
      const pinned = await request(`/api/admin/applications/${application.id}/cv`, { session: hr })
      assert.equal(pinned.headers.get('content-type'), docxMime)
      assert.deepEqual(Buffer.from(await pinned.arrayBuffer()), bytes)
      const unsafe = upload('cv', syntheticDocx(['Synthetic valid content with enough text.'], [['../escape', 'unsafe']]))
      assert.equal((await request('/api/cvs', { session: candidate, form: unsafe })).status, 400)
    } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
  }
})
