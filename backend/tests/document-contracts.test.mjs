import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalStore } from '../storage/local-store.mjs'
import { dynamoTransaction, transactionConflict, validateTransaction } from '../storage/transactions.mjs'
import { planLegacyProfile, profileKey } from '../documents/contracts.mjs'

test('additive legacy dry-run, atomic migration, idempotence and exact rollback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jd-contracts-'))
  const store = await openLocalStore(dir)
  try {
    const profile = { accountId: 'synthetic', resume: { fileKey: 'synthetic.pdf', fileName: 'sample.pdf', uploadedAt: '2026-01-01T00:00:00Z' }, extra: { preserved: true } }
    await store.create(profileKey('synthetic'), profile, { scope: 'candidate-profiles' })
    const plan = planLegacyProfile('synthetic', profile)
    assert.equal(plan.operations.length, 3)
    assert.deepEqual(await store.get(profileKey('synthetic')), profile, 'dry run writes nothing')
    assert.deepEqual(planLegacyProfile('synthetic', profile), plan)
    assert.equal(await store.transact(plan.operations), true)
    assert.equal(await store.transact(plan.operations), false)
    assert.equal(planLegacyProfile('synthetic', await store.get(profileKey('synthetic'))).operations.length, 0)
    assert.equal((await store.list('cvs:synthetic')).length, 1)
    assert.equal(await store.transact(plan.rollback), true)
    assert.deepEqual(await store.get(profileKey('synthetic')), profile)
    assert.equal((await store.list('cvs:synthetic')).length, 0)
    assert.equal(await store.transact([{ type: 'create', key: 'new', value: {} }, { type: 'check', key: 'absent', expected: {} }]), false)
    assert.equal(await store.get('new'), null)
    assert.throws(() => planLegacyProfile('other', profile), /owner/)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('DynamoDB builder uses same CAS and size/duplicate bounds; no AWS request', () => {
  const operations = [
    { type: 'create', key: 'c', value: { id: 1 }, indexes: { scope: 'owner' } },
    { type: 'update', key: 'u', value: { revision: 2 }, expected: { revision: 1 } },
    { type: 'check', key: 'k', expected: {} }, { type: 'remove', key: 'd', expected: {} },
  ]
  const items = dynamoTransaction('synthetic-table', operations).TransactItems
  assert.equal(items[0].Put.Item.scope.S, 'owner')
  assert.equal(items[1].Update.ExpressionAttributeValues[':expected'].S, '{"revision":1}')
  assert.ok(items[2].ConditionCheck)
  assert.ok(items[3].Delete)
  assert.throws(() => validateTransaction([operations[0], operations[0]]), /duplicate/)
  assert.throws(() => validateTransaction([{ type: 'update', key: 'x', value: {} }]), /expected/)
  assert.throws(() => validateTransaction([{ type: 'create', key: 'x', value: 'x'.repeat(250 * 1024) }]), /size/)
  assert.equal(transactionConflict({ name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] }), true)
  assert.equal(transactionConflict({ name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'AccessDenied' }] }), false)
})
