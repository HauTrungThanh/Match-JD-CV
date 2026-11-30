import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-professional-profile-42!'

test('professional profile API is candidate-only, bounded, revision-safe, and preserves CV data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-professional-profile-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  async function request(path, { method = 'GET', session, data } = {}) {
    const headers = new Headers({ Origin: origin })
    if (session) headers.set('Cookie', session)
    if (data) headers.set('Content-Type', 'application/json')
    return api(new Request(origin + path, { method, headers, body: data ? JSON.stringify(data) : undefined }))
  }
  async function register(email) {
    const response = await request('/api/auth/register', { method: 'POST', data: { name: 'Synthetic Candidate', email, password } })
    assert.equal(response.status, 201)
    return { session: response.headers.get('set-cookie').split(';')[0], account: await store.get('user:' + email) }
  }
  try {
    await bootstrapAdmin(store, { email: 'professional-hr@example.invalid', password })
    const hr = (await request('/api/auth/login', { method: 'POST', data: { email: 'professional-hr@example.invalid', password } })).headers.get('set-cookie').split(';')[0]
    const owner = await register('professional-owner@example.invalid')
    const other = await register('professional-other@example.invalid')
    const key = 'candidate-profile:' + owner.account.id
    const legacy = { accountId: owner.account.id, schemaVersion: 2, resume: { fileKey: 'private/legacy.pdf', fileName: 'legacy.pdf', uploadedAt: '2026-01-02T03:04:05.000Z' },
      defaultCvId: 'cv-original', cvCount: 2, cvLibraryRevision: 7, customLegacyField: 'preserve me' }
    await store.create(key, legacy, { scope: 'candidate-profiles' })

    assert.equal((await request('/api/profile/professional')).status, 401)
    assert.equal((await request('/api/profile/professional', { session: hr })).status, 403)
    const initialResponse = await request('/api/profile/professional', { session: owner.session })
    assert.equal(initialResponse.status, 200)
    const initial = await initialResponse.json()
    assert.equal(initial.revision, 0)
    assert.deepEqual(initial.profile.skills, [])
    const otherProfile = await (await request('/api/profile/professional', { session: other.session })).json()
    assert.equal(otherProfile.revision, 0)
    assert.equal(otherProfile.profile.experience.length, 0)

    const profile = {
      skills: ['TypeScript', 'React'],
      experience: [{ title: 'Frontend Developer', company: 'Synthetic Studio', startDate: '2023-04', endDate: '2025-12', description: 'Built accessible interfaces.' }],
      education: [{ institution: 'Example University', degree: 'BSc', field: 'Information Technology', graduationYear: '2024' }],
      certifications: ['AWS Cloud Practitioner'],
      projects: [{ name: 'Synthetic portfolio', description: 'A small demonstration project.' }],
      languages: [{ name: 'Vietnamese', proficiency: 'Native' }],
      preferences: { titles: ['Frontend Developer'], locations: ['Ho Chi Minh City'], workModes: ['Hybrid'] },
    }
    const savedResponse = await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 0, profile } })
    assert.equal(savedResponse.status, 200)
    assert.deepEqual(await savedResponse.json(), { revision: 1, profile })
    const persisted = await store.get(key)
    assert.deepEqual(persisted.resume, legacy.resume)
    assert.equal(persisted.defaultCvId, legacy.defaultCvId)
    assert.equal(persisted.cvCount, legacy.cvCount)
    assert.equal(persisted.cvLibraryRevision, legacy.cvLibraryRevision)
    assert.equal(persisted.customLegacyField, legacy.customLegacyField)
    assert.deepEqual(persisted.professionalProfile, profile)

    const savedPersonal = await (await request('/api/profile', { session: owner.session })).json()
    const { name, phone, positionTitle, location, desiredTitle } = savedPersonal
    for (const recommendationsEnabled of [true, false]) {
      const toggled = await request('/api/profile', { method: 'PATCH', session: owner.session,
        data: { name, phone, positionTitle, location, desiredTitle, recommendationsEnabled } })
      assert.equal(toggled.status, 200)
      const result = await toggled.json()
      assert.equal(result.recommendationsEnabled, recommendationsEnabled)
      assert.equal(result.name, savedPersonal.name)
      assert.deepEqual(await store.get(key), persisted, 'recommendation setting must preserve professional profile and CV library')
    }

    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 0, profile } })).status, 409,
      'stale writes must fail rather than overwrite newer profile data')
    const tooManySkills = { ...profile, skills: Array.from({ length: 41 }, (_, index) => 'Skill ' + index) }
    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 1, profile: tooManySkills } })).status, 400)
    const invalidRange = { ...profile, experience: [{ ...profile.experience[0], startDate: '2025-01', endDate: '2024-12' }] }
    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 1, profile: invalidRange } })).status, 400)
    const malformedPreferences = { ...profile, preferences: [] }
    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 1, profile: malformedPreferences } })).status, 400)
    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 1.5, profile } })).status, 400)
    assert.equal((await request('/api/profile/professional', { method: 'PATCH', session: owner.session, data: { revision: 1, profile: { experience: [{ title: 42 }] } } })).status, 400)

    const personal = await (await request('/api/profile', { session: owner.session })).json()
    assert.equal(personal.professionalProfile, undefined, 'existing personal profile projection must not expose structured profile data')
    assert.equal((await request('/api/profile/professional', { session: other.session })).status, 200)
    assert.equal((await request('/api/profile/professional', { session: hr })).status, 403)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('professional profile competing first writes use conditional create', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-professional-profile-race-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  async function request(path, { method = 'GET', session, data } = {}) {
    const headers = new Headers({ Origin: origin })
    if (session) headers.set('Cookie', session)
    if (data) headers.set('Content-Type', 'application/json')
    return api(new Request(origin + path, { method, headers, body: data ? JSON.stringify(data) : undefined }))
  }
  try {
    const registered = await request('/api/auth/register', { method: 'POST', data: {
      name: 'Synthetic Candidate', email: 'professional-race@example.invalid', password,
    } })
    const session = registered.headers.get('set-cookie').split(';')[0]
    const account = await store.get('user:professional-race@example.invalid')
    const key = 'candidate-profile:' + account.id
    const originalGet = store.get.bind(store)
    let hold = true
    let reads = 0
    let release
    const barrier = new Promise((resolve) => { release = resolve })
    store.get = async (requestedKey) => {
      if (hold && requestedKey === key) {
        reads += 1
        if (reads === 2) release()
        await barrier
        if (reads === 2) hold = false
      }
      return originalGet(requestedKey)
    }
    const dataFor = (skill) => ({ revision: 0, profile: { skills: [skill] } })
    const responses = await Promise.all([
      request('/api/profile/professional', { method: 'PATCH', session, data: dataFor('React') }),
      request('/api/profile/professional', { method: 'PATCH', session, data: dataFor('Vue') }),
    ])
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409], 'only one initial write may create the profile')
    const winner = await originalGet(key)
    assert.equal(winner.professionalProfileRevision, 1)
    assert.equal(winner.professionalProfile.skills.length, 1)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})
