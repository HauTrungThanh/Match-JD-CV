import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, bootstrapAdministrator, createApi } from '../api.mjs'
import { companyIdForName } from '../companies.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'

test('HR applicant profile is application-scoped, allowlisted, read-only and keeps submitted CV pinned', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-applicant-profile-'))
  const store = await openLocalStore(directory), api = createApi(store)
  const origin = 'http://127.0.0.1:4174', password = 'Synthetic-applicant-only-42!'
  const request = (path, { method = 'GET', session, data, form } = {}) => api(new Request(origin + '/api' + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const login = async (email) => {
    const response = await request('/auth/login', { method: 'POST', data: { email, password } })
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  const upload = (file = cvPdf()) => { const form = new FormData(); form.set('cv', file); return form }
  try {
    await bootstrapAdmin(store, { email: 'profile-owner-hr@example.invalid', password })
    const member = await bootstrapAdmin(store, { email: 'profile-member-hr@example.invalid', password })
    await bootstrapAdmin(store, { email: 'profile-outsider-hr@example.invalid', password })
    await bootstrapAdministrator(store, { email: 'profile-operator@example.invalid', password })
    const ownerSession = await login('profile-owner-hr@example.invalid'), memberSession = await login(member.email)
    const outsiderSession = await login('profile-outsider-hr@example.invalid'), operatorSession = await login('profile-operator@example.invalid')
    const registered = await request('/auth/register', { method: 'POST', data: { name: 'Ứng viên tổng hợp', email: 'profile-candidate@example.invalid', password } })
    assert.equal(registered.status, 201)
    const session = registered.headers.get('set-cookie').split(';')[0]
    const candidate = await store.get('user:profile-candidate@example.invalid')
    const published = await request('/admin/jobs', { method: 'POST', session: ownerSession, data: {
      confirmed: true, title: 'Backend', company: 'Profile Synthetic Company', department: 'Engineering', location: 'HCM', summary: 'Build API',
      responsibilities: ['Build services'], criteria: [{ label: 'Python', weight: 100, required: true }],
    } })
    assert.equal(published.status, 201)
    const job = await published.json()
    const cvResponse = await request('/cvs', { method: 'POST', session, form: upload() })
    assert.equal(cvResponse.status, 201)
    const cv = await cvResponse.json()
    const form = new FormData(); form.set('jobId', job.id); form.set('cvId', cv.id); form.set('cvVersionId', cv.currentVersionId)
    const submitted = await request('/applications', { method: 'POST', session, form })
    assert.equal(submitted.status, 201)
    const application = await submitted.json(), path = `/admin/applications/${application.id}/profile`
    const cvPath = `/admin/applications/${application.id}/cv`
    const originalFile = Buffer.from(await (await request(cvPath, { session: ownerSession })).arrayBuffer())
    const initial = await (await request(path, { session: ownerSession })).json()
    assert.deepEqual(initial.profile.skills, [], 'missing professional profile is a safe empty view')
    assert.deepEqual(Object.keys(initial).sort(), ['application', 'candidateName', 'profile'])
    assert.deepEqual(Object.keys(initial.application).sort(), ['fileName', 'id', 'jobId', 'submittedAt'])

    assert.equal((await request(path)).status, 401)
    for (const denied of [session, operatorSession]) assert.equal((await request(path, { session: denied })).status, 403)
    for (const denied of [outsiderSession, memberSession]) assert.equal((await request(path, { session: denied })).status, 404)
    assert.equal((await request('/admin/applications/' + 'f'.repeat(64) + '/profile', { session: ownerSession })).status, 404)
    assert.equal((await request(path, { method: 'PATCH', session: ownerSession, data: { profile: { skills: ['Not allowed'] } } })).status, 404)
    assert.equal((await request('/profile/professional', { session: ownerSession })).status, 403)

    const saved = await request('/profile/professional', { method: 'PATCH', session, data: {
      revision: 0, profile: { skills: ['React'], experience: [{ title: 'Developer', company: 'Synthetic' }], preferences: { workModes: ['Hybrid'] } },
    } })
    assert.equal(saved.status, 200)
    const canonical = (await saved.json()).profile
    const key = 'candidate-profile:' + candidate.id, record = await store.get(key)
    await store.update(key, { ...record, privateSentinel: 'PRIVATE_SENTINEL',
      professionalProfile: { ...canonical, email: 'PRIVATE_SENTINEL', experience: [{ ...canonical.experience[0], phone: 'PRIVATE_SENTINEL' }] } }, record)
    const companyKey = 'company:' + companyIdForName(job.company), company = await store.get(companyKey)
    await store.update(companyKey, { ...company, memberIds: [...company.memberIds, member.id] }, company)
    const response = await request(path, { session: memberSession })
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store')
    const view = await response.json()
    assert.deepEqual(view.profile, canonical, 'HR sees current professional allowlist only')
    assert.equal(JSON.stringify(view).includes('PRIVATE_SENTINEL'), false)
    for (const field of ['email', 'phone', 'candidateId', 'fileKey', 'resume', 'defaultCvId', 'cvCount', 'recommendationsEnabled', 'settings', 'revision']) {
      assert.equal(Object.hasOwn(view, field), false)
    }
    const newer = await request('/cvs', { method: 'POST', session, form: upload(cvPdf('New default CV about SQL and reporting.')) })
    assert.equal(newer.status, 201)
    const nextCv = await newer.json()
    assert.equal((await request('/cvs/' + nextCv.id, { method: 'PATCH', session, data: { revision: nextCv.revision, isDefault: true } })).status, 200)
    const pinned = Buffer.from(await (await request(cvPath, { session: memberSession })).arrayBuffer())
    assert.deepEqual(pinned, originalFile)
    assert.equal((await (await request(path, { session: memberSession })).json()).application.fileName, application.fileName)
    const latestCompany = await store.get(companyKey)
    await store.update(companyKey, { ...latestCompany, memberIds: latestCompany.memberIds.filter((id) => id !== member.id) }, latestCompany)
    assert.equal((await request(path, { session: memberSession })).status, 404, 'membership revocation applies to the next read')
    assert.equal((await request(cvPath, { session: memberSession })).status, 404)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})
