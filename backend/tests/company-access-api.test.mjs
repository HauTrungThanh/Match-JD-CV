import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { companyIdForName } from '../companies.mjs'
import { openLocalStore } from '../storage/local-store.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-company-access-42!'

test('HR company and job lists follow current company membership', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-company-access-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const request = (path, { method = 'GET', session, data } = {}) => api(new Request(origin + '/api' + path, {
    method,
    headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  }))
  const login = async (email) => {
    const response = await request('/auth/login', { method: 'POST', data: { email, password } })
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie').split(';', 1)[0]
  }
  const publish = async (session, company) => {
    const response = await request('/admin/jobs', { method: 'POST', session, data: {
      confirmed: true, title: 'Synthetic Software Engineer', company, department: 'Engineering', location: 'HCM',
      summary: 'Build synthetic services.', responsibilities: ['Build and maintain services.'],
      criteria: [{ label: 'Node.js', weight: 100, required: true }],
    } })
    assert.equal(response.status, 201)
    return response.json()
  }

  try {
    const ownerAEmail = 'company-a-owner@example.invalid'
    const ownerBEmail = 'company-b-owner@example.invalid'
    const memberEmail = 'company-a-member@example.invalid'
    await bootstrapAdmin(store, { email: ownerAEmail, password })
    await bootstrapAdmin(store, { email: ownerBEmail, password })
    await bootstrapAdmin(store, { email: memberEmail, password })
    const sessionA = await login(ownerAEmail)
    const sessionB = await login(ownerBEmail)
    const companyAName = 'Synthetic Company Alpha'
    const companyBName = 'Synthetic Company Beta'
    const jobA = await publish(sessionA, companyAName)
    const jobB = await publish(sessionB, companyBName)
    const companyAId = companyIdForName(companyAName)

    const inviteResponse = await request(`/admin/companies/${companyAId}/members`, {
      method: 'POST', session: sessionA, data: { email: memberEmail },
    })
    assert.equal(inviteResponse.status, 201)
    const invite = await inviteResponse.json()
    const memberLogin = await request('/company-invites/login', { method: 'POST', data: { token: invite.token, password } })
    assert.equal(memberLogin.status, 200)
    const memberSession = memberLogin.headers.get('set-cookie').split(';', 1)[0]

    const namesFor = async (session) => (await (await request('/admin/companies', { session })).json()).map((company) => company.name)
    const jobsFor = async (session) => (await (await request('/admin/jobs', { session })).json()).map((job) => job.id)
    assert.deepEqual(await namesFor(sessionA), [companyAName])
    assert.deepEqual(await namesFor(sessionB), [companyBName])
    assert.deepEqual(await namesFor(memberSession), [companyAName])
    assert.deepEqual((await jobsFor(sessionA)).sort(), [jobA.id])
    assert.deepEqual((await jobsFor(sessionB)).sort(), [jobB.id])
    assert.deepEqual((await jobsFor(memberSession)).sort(), [jobA.id])

    assert.equal((await request(`/admin/companies/${companyAId}/members`, { session: sessionB })).status, 404)
    assert.equal((await request(`/admin/jobs/${jobA.id}/applications`, { session: sessionB })).status, 404)
    const publicCompanies = await (await request('/companies')).json()
    assert.equal(publicCompanies.some((company) => company.name === companyAName), true)
    assert.equal(publicCompanies.some((company) => company.name === companyBName), true)

    const companyKey = 'company:' + companyAId
    const company = await store.get(companyKey)
    const member = await store.get('user:' + memberEmail)
    assert.equal(await store.update(companyKey, {
      ...company, memberIds: company.memberIds.filter((id) => id !== member.id),
    }, company), true)
    assert.deepEqual(await namesFor(memberSession), [])
    assert.deepEqual(await jobsFor(memberSession), [])
    assert.equal((await request(`/admin/companies/${companyAId}/members`, { session: memberSession })).status, 404)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})
