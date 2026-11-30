import test from 'node:test'
import assert from 'node:assert/strict'
import { estimate } from '../../scripts/measurement/readiness-estimate.mjs'
import { readFile } from 'node:fs/promises'

test('planning formula uses explicit assumptions, includes fixed alarms and never claims measured billing', async () => {
  const prices = JSON.parse(await readFile(new URL('../../scripts/measurement/prices-snapshot.json', import.meta.url), 'utf8'))
  const small = estimate(prices), large = estimate(prices, { applications: 1000 })
  assert.equal(small.assumptions.apiInvocations, 250)
  assert.equal(small.assumptions.workerInvocations, 100)
  assert.equal(small.breakdownUsd.standardAlarms, 3 * prices.rates.standardAlarmMonth.usd)
  assert.equal(large.breakdownUsd.lambdaCompute, small.breakdownUsd.lambdaCompute * 10)
  assert.equal(large.breakdownUsd.standardAlarms, small.breakdownUsd.standardAlarms)
  assert.ok(Math.abs(Object.values(small.breakdownUsd).reduce((a, b) => a + b, 0) - small.modeledSubtotalUsd) < 1e-12)
  assert.match(small.basis, /not measured usage/)
  assert.throws(() => estimate(prices, { applications: -1 }), /assumptions/)
  assert.throws(() => estimate({ rates: {} }), /rate/)
})
