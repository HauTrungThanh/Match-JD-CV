import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openLocalStore } from '../storage/local-store.mjs'
import { claimTask, digest, failTask, finishTask, notifyTask, taskKey, taskPlan, taskPolicy, taskProjection } from '../processing/tasks.mjs'

const input = { kind: 'cv-parse', ownerId: 'synthetic', documentId: 'version1', sourceKey: 'synthetic.pdf', sourceHash: digest('synthetic'), sourceType: 'pdf', parserVersion: 'cv-v1', taxonomyVersion: 'tax-v1' }
test('durable task dedupe, concurrent claim, stale fencing, backoff and bounded dead letter', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-policy-')), store = await openLocalStore(dir)
  try {
    const { task, operation } = taskPlan(input, 1000)
    assert.equal(taskPlan(input, 1001).task.id, task.id)
    assert.notEqual(taskPlan({ ...input, taxonomyVersion: 'tax-v2' }, 1000).task.id, task.id)
    assert.equal(await store.transact([operation]), true)
    assert.equal(await store.transact([operation]), false)
    await notifyTask(async () => { throw new Error('synthetic enqueue failure') }, task.id)
    const claims = await Promise.all([claimTask(store, task.id, 1000), claimTask(store, task.id, 1000)])
    assert.equal(claims.filter(Boolean).length, 1)
    const first = claims.find(Boolean)
    assert.equal(await claimTask(store, task.id, 1001), null)
    const second = await claimTask(store, task.id, 1000 + taskPolicy.leaseMs)
    assert.equal(second.attempts, 2)
    assert.equal(await finishTask(store, first, { parsedKey: 'stale' }, [], 47000), false)
    assert.equal(await failTask(store, first, 'worker-timeout', 47000), false)
    assert.equal(await failTask(store, second, 'worker-timeout', 47000), true)
    assert.equal(await claimTask(store, task.id, 48999), null)
    const third = await claimTask(store, task.id, 49000)
    assert.equal(third.attempts, 3)
    assert.equal(await failTask(store, third, 'untrusted raw PII error', 49001), true)
    const failed = await store.get(taskKey(task.id))
    assert.equal(failed.state, 'Failed'); assert.equal(failed.deadLetter, true)
    assert.equal(failed.errorCode, 'worker-failed')
    assert.equal(await claimTask(store, task.id, 500000), null)
    assert.equal('sourceKey' in taskProjection(failed), false)
    assert.equal('token' in taskProjection(failed), false)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('completion is atomic with domain changes and duplicate delivery cannot rewrite result', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-atomic-')), store = await openLocalStore(dir)
  try {
    const { task, operation } = taskPlan(input, 1000)
    await store.transact([operation, { type: 'create', key: 'synthetic-domain', value: { revision: 2 } }])
    const claim = await claimTask(store, task.id, 1000)
    assert.equal(await finishTask(store, claim, { parsedKey: 'test.json' }, [{ type: 'update', key: 'synthetic-domain', expected: { revision: 1 }, value: { revision: 3 } }], 1001), false)
    assert.equal((await store.get(taskKey(task.id))).state, 'Processing')
    assert.equal(await finishTask(store, claim, { parsedKey: 'test.json' }, [{ type: 'update', key: 'synthetic-domain', expected: { revision: 2 }, value: { revision: 3 } }], 1002), true)
    assert.equal(await finishTask(store, claim, { parsedKey: 'overwrite' }, [], 1003), false)
    assert.equal((await store.get(taskKey(task.id))).result.parsedKey, 'test.json')
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})
