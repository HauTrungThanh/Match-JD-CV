import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalStore } from '../storage/local-store.mjs'
import { uploadCv } from '../documents/cvs.mjs'
import { planLegacyProfile } from '../documents/contracts.mjs'
import { cvPdf } from './helpers/pdf.mjs'

const owner = { id: 'synthetic', role: 'candidate' }
const request = (revision) => {
  const form = new FormData(); form.set('cv', cvPdf())
  if (revision) form.set('revision', String(revision))
  return new Request('http://127.0.0.1/api/cvs', { method: 'POST', body: form })
}
async function temporary(work) {
  const directory = await mkdtemp(join(tmpdir(), 'jd-failures-'))
  const store = await openLocalStore(directory)
  try { await work(store, directory) } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
}

test('CV file failure cleans proven orphan; uncertain transaction retains bytes; committed timeout is recovered', async () => {
  await temporary(async (store, directory) => {
    const put = store.putFile.bind(store)
    store.putFile = async (key, ...args) => { if (key.endsWith('.json')) throw new Error('synthetic-write-failure'); return put(key, ...args) }
    await assert.rejects(uploadCv(store, request(), owner), /synthetic-write-failure/)
    assert.deepEqual((await readdir(join(directory, 'uploads'))).filter((f) => /\.(pdf|json)$/.test(f)), [])
  })
  await temporary(async (store, directory) => {
    store.transact = async () => { throw new Error('synthetic-uncertain-transport') }
    await assert.rejects(uploadCv(store, request(), owner), /synthetic-uncertain-transport/)
    assert.equal((await readdir(join(directory, 'uploads'))).filter((f) => /\.(pdf|json)$/.test(f)).length, 2)
    assert.equal((await store.list('cvs:synthetic')).length, 0)
  })
  await temporary(async (store) => {
    const transact = store.transact.bind(store)
    store.transact = async (ops) => { await transact(ops); throw new Error('synthetic-timeout-after-commit') }
    const cv = await uploadCv(store, request(), owner)
    const version = await store.get('cv-version:' + cv.currentVersionId)
    assert.ok((await store.getFile(version.fileKey)).size > 0)
    assert.ok((await store.getFile(version.parsedKey)).size > 0)
  })
})

test('CV/version lifetime limits enforced before file writes and rollback refuses changed records', async () => {
  await temporary(async (store, directory) => {
    const cv = await uploadCv(store, request(), owner)
    const profile = await store.get('candidate-profile:synthetic')
    await store.update('candidate-profile:synthetic', { ...profile, cvCount: 20 }, profile)
    const filesBefore = await readdir(join(directory, 'uploads'))
    await assert.rejects(uploadCv(store, request(), owner), { status: 409 })
    const version = await store.get('cv-version:' + cv.currentVersionId)
    await store.update('cv-version:' + version.id, { ...version, number: 20 }, version)
    await assert.rejects(uploadCv(store, request(cv.revision), owner, cv.id), { status: 409 })
    assert.deepEqual(await readdir(join(directory, 'uploads')), filesBefore)
  })
  await temporary(async (store) => {
    const profile = { accountId: 'synthetic', resume: { fileKey: 'legacy.pdf', fileName: 'legacy.pdf', uploadedAt: '2026-01-01T00:00:00Z' } }
    await store.create('candidate-profile:synthetic', profile)
    const plan = planLegacyProfile('synthetic', profile)
    assert.equal(await store.transact(plan.operations), true)
    const current = await store.get('candidate-profile:synthetic')
    await store.update('candidate-profile:synthetic', { ...current, changed: true }, current)
    assert.equal(await store.transact(plan.rollback), false)
    assert.equal((await store.list('cvs:synthetic')).length, 1, 'failed rollback cannot partially delete CV')
    assert.equal((await store.get('candidate-profile:synthetic')).changed, true)
  })
})
