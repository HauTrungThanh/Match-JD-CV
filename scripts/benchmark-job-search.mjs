// Synthetic/local only. API payload/CPU observations, never Lambda/billing metrics.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { openLocalStore } from '../backend/storage/local-store.mjs'
import { createApi } from '../backend/api.mjs'

const cases = []
for (const count of [500, 10_000]) {
  const directory = await mkdtemp(join(tmpdir(), 'jd-synthetic-job-benchmark-'))
  const store = await openLocalStore(directory)
  try {
    for (let i = 0; i < count; i += 25) {
      const ops = Array.from({ length: Math.min(25, count - i) }, (_, offset) => {
        const n = i + offset, id = 'synthetic-' + String(n).padStart(5, '0')
        return { type: 'create', key: 'job:' + id, indexes: { scope: 'jobs' }, value: {
          id, title: 'Synthetic Developer ' + n, company: 'Synthetic Studio', department: 'Engineering',
          location: 'Hồ Chí Minh', experience: '2+ năm', summary: 'Nội dung tổng hợp cho phép đo local. '.repeat(24),
          responsibilities: ['Xây dựng API tổng hợp.', 'Duy trì giao diện tổng hợp.'],
          publishedAt: new Date(Date.UTC(2026, 10, 29) - n * 60_000).toISOString(),
          criteria: [{ id: 'synthetic', label: 'Private synthetic rubric', weight: 100 }],
        } }
      })
      assert.equal(await store.transact(ops), true)
    }
    const api = createApi(store)
    const sample = async (path) => {
      const start = performance.now(), response = await api(new Request('http://127.0.0.1:4174' + path))
      assert.equal(response.status, 200)
      const body = await response.text()
      return { body, ms: performance.now() - start }
    }
    const summarize = async (path) => {
      await sample(path) // warmup same in-process handler
      const samples = []
      for (let run = 0; run < 5; run++) samples.push(await sample(path))
      const times = samples.map((sample) => sample.ms).sort((a, b) => a - b), body = samples[0].body
      return { jsonBytes: Buffer.byteLength(body), gzipBytes: gzipSync(body).length,
        p50LocalMs: times[2], p95LocalMs: times[4], samples: times, data: JSON.parse(body) }
    }
    const legacy = await summarize('/api/jobs'), cursor = await summarize('/api/jobs/search?take=10')
    assert.deepEqual(legacy.data.slice(0, 10), cursor.data.items)
    assert.equal(cursor.data.evaluated, 10)
    const { data: legacyData, ...legacyMetrics } = legacy, { data: cursorData, ...cursorMetrics } = cursor
    cases.push({ syntheticJobs: count, legacy: { ...legacyMetrics, returned: legacyData.length },
      cursor: { ...cursorMetrics, returned: cursorData.items.length, evaluated: cursorData.evaluated, evaluationLimit: 50 },
      queryPlan: store.jobQueryPlan(), firstTenEquivalent: true })
  } finally {
    store.close()
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()))
    assert.ok(directory.includes('jd-synthetic-job-benchmark-'))
    await rm(directory, { recursive: true, force: true })
  }
}
console.log(JSON.stringify({ scope: 'synthetic-local-in-process', runtime: process.version, samplesPerPath: 5, cases,
  excludes: ['AWS invocations/billed duration/billing', 'HTTP/network overhead or compression', 'browser/company/logo requests', 'concurrent load', 'facet requests', 'sparse-filter latency'],
  note: 'gzip bytes are an offline comparison only; private API responses currently are not gzip-compressed.' }, null, 2))
