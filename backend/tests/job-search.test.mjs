import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openLocalStore } from '../storage/local-store.mjs'
import { createApi } from '../api.mjs'
import { searchJobs } from '../jobs/search.mjs'

test('legacy local records get atomic derived-index metadata without modifying JSON; rollback/reopen rebuild is repeatable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jd-job-index-legacy-'))
  const db = new DatabaseSync(join(dir, 'recruiting.sqlite'))
  db.exec('CREATE TABLE records(key TEXT PRIMARY KEY, scope TEXT, secondary TEXT, value TEXT NOT NULL, expires INTEGER)')
  const job = { id: 'legacy', title: 'Legacy', location: 'Hà Nội', publishedAt: '2026-11-29T10:00:00+07:00' }
  db.prepare('INSERT INTO records(key,scope,value) VALUES(?,?,?)').run('job:legacy', 'jobs', JSON.stringify(job)); db.close()
  let store = await openLocalStore(dir)
  try {
    assert.deepEqual(await store.get('job:legacy'), job)
    assert.equal((await store.jobWindow()).rows[0].time, '2026-11-29T03:00:00.000Z')
    store.close()
    const prior = new DatabaseSync(join(dir, 'recruiting.sqlite'))
    prior.exec('DROP INDEX records_jobs_seek')
    prior.prepare('UPDATE records SET value = ? WHERE key = ?').run(JSON.stringify({ ...job, publishedAt: '2026-11-28T10:00:00+07:00' }), 'job:legacy')
    prior.close(); store = await openLocalStore(dir)
    assert.equal((await store.jobWindow()).rows[0].time, '2026-11-28T03:00:00.000Z')
    const source = await store.get('job:legacy')
    assert.equal(await store.transact([{ type: 'update', key: 'job:legacy', expected: source, value: { ...source, publishedAt: '2026-11-27T10:00:00+07:00' } },
      { type: 'check', key: 'missing', expected: {} }]), false)
    assert.equal((await store.jobWindow()).rows[0].time, '2026-11-28T03:00:00.000Z', 'failed transaction also rolls back index metadata')
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('indexed cursor uses bounded keyset ordering, ties, filters and sparse pages without duplicate/lost public jobs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jd-job-search-')), store = await openLocalStore(dir)
  try {
    for (let i = 0; i < 128; i++) {
      const id = 'synthetic-' + String(i).padStart(3, '0')
      await store.create('job:' + id, { id, title: 'React Developer', company: 'Công ty Tổng Hợp',
        department: 'Engineering', location: i % 2 ? 'Hà Nội' : 'Đà Nẵng', experience: i === 0 ? 'Không yêu cầu kinh nghiệm' : '2+ năm',
        summary: 'Synthetic', responsibilities: [], criteria: [{ label: 'Private', weight: 100 }],
        publishedAt: i === 127 ? 'invalid-date' : i === 126 ? undefined : '2026-11-29T03:00:00.000Z',
        ...(i === 125 ? { state: 'Closed' } : {}), ...(i === 124 ? { state: 'Archived' } : {}) }, { scope: 'jobs' })
    }
    assert.match(JSON.stringify(store.jobQueryPlan()), /SEARCH.*records_jobs_seek/, 'tuple query must seek index')
    const rows = [], seenCursors = new Set(); let cursor = '', requests = 0
    do {
      const page = await searchJobs(store, new URLSearchParams({ cursor, take: '10' }))
      assert.ok(page.items.length <= 10); assert.ok(page.evaluated <= 50)
      assert.equal(JSON.stringify(page).includes('Private'), false)
      rows.push(...page.items); requests++; cursor = page.nextCursor ?? ''
      if (cursor) { assert.equal(seenCursors.has(cursor), false); seenCursors.add(cursor) }
    } while (cursor)
    assert.equal(rows.length, 126); assert.equal(new Set(rows.map((r) => r.id)).size, 126); assert.equal(requests, 13)
    assert.equal(rows[0].id, 'synthetic-123')
    assert.equal(rows.at(-1).id, 'synthetic-126'); assert.equal(rows.at(-2).id, 'synthetic-127')
    const numbered = await searchJobs(store, new URLSearchParams('page=1&take=10'))
    assert.equal(numbered.total, 126); assert.equal(numbered.totalPages, 13)
    assert.deepEqual(numbered.items.map((row) => row.id), rows.slice(0, 10).map((row) => row.id))
    const last = await searchJobs(store, new URLSearchParams('page=13&take=10'))
    assert.equal(last.page, 13); assert.equal(last.items.length, 6)
    assert.deepEqual(last.items.map((row) => row.id), rows.slice(120).map((row) => row.id))
    assert.equal(JSON.stringify(last).includes('Private'), false)
    assert.equal((await searchJobs(store, new URLSearchParams('page=999999&take=10'))).page, 13)
    assert.equal((await searchJobs(store, new URLSearchParams('page=1&take=5'))).totalPages, 26)
    const filtered = await searchJobs(store, new URLSearchParams('page=1&q=tong+hop&experience=Không+yêu+cầu+kinh+nghiệm'))
    assert.equal(filtered.total, 1); assert.equal(filtered.totalPages, 1)
    assert.deepEqual(filtered.items.map((row) => row.id), ['synthetic-000'])
    const empty = await searchJobs(store, new URLSearchParams('page=2&q=not-present'))
    assert.deepEqual({ total: empty.total, page: empty.page, totalPages: empty.totalPages, items: empty.items }, { total: 0, page: 1, totalPages: 1, items: [] })
    const first = await searchJobs(store, new URLSearchParams('take=5'))
    await assert.rejects(() => searchJobs(store, new URLSearchParams({ cursor: first.nextCursor, location: 'Hà Nội' })), { status: 400 })
    for (const text of ['take=0', 'take=11', 'take=5&take=10', 'cursor=%%%%', 'cursor=bnVsbA', 'q=' + 'x'.repeat(161),
      'page=0', 'page=-1', 'page=1.5', 'page=1000000', 'page=1&page=2', 'page=1&cursor=', 'page=1&q=a&q=b']) {
      await assert.rejects(() => searchJobs(store, new URLSearchParams(text)), { status: 400 })
    }
    let sparse = await searchJobs(store, new URLSearchParams('q=tong+hop&experience=Không+yêu+cầu+kinh+nghiệm'))
    assert.equal(sparse.evaluated, 50); assert.equal(sparse.items.length, 0); assert.ok(sparse.nextCursor)
    const matches = []
    while (sparse.nextCursor) {
      sparse = await searchJobs(store, new URLSearchParams({ q: 'tong hop', experience: 'Không yêu cầu kinh nghiệm', cursor: sparse.nextCursor }))
      matches.push(...sparse.items)
    }
    assert.deepEqual(matches.map((r) => r.id), ['synthetic-000'])
    const facets = await store.jobFacets()
    assert.ok(facets.options.experience.includes('Không yêu cầu kinh nghiệm'))
    assert.deepEqual(new Set(facets.options.location), new Set(['Hà Nội', 'Đà Nẵng']))
    assert.equal(facets.truncated.position, false)
    const job = await store.get('job:synthetic-123')
    await store.update('job:synthetic-123', { ...job, state: 'Closed' }, job)
    assert.equal((await searchJobs(store, new URLSearchParams())).items.some((r) => r.id === job.id), false)
    assert.equal((await store.get('job:synthetic-123')).publishedAt, job.publishedAt)
    assert.equal((await searchJobs(store, new URLSearchParams('page=1'))).total, 125)
    await store.create('job:expired-record', { ...job, id: 'expired-record' }, { scope: 'jobs', expires: Math.floor(Date.now() / 1000) + 100 })
    const originalNow = Date.now
    try {
      Date.now = () => originalNow() + 200_000
      assert.equal((await searchJobs(store, new URLSearchParams('page=1'))).total, 125, 'TTL-expired rows cannot enter page totals')
    } finally { Date.now = originalNow }
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('public API keeps legacy array and primary detail, projects privacy and gates cloud cursor without fake unbounded adapter', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jd-job-search-api-')); let store = await openLocalStore(dir)
  try {
    const job = { id: 'synthetic-api', title: 'Synthetic', department: 'Engineering', location: 'Hà Nội',
      company: 'Synthetic Company', summary: 'Only test', responsibilities: [], publishedAt: '2026-11-29T03:00:00Z',
      criteria: [{ id: 'private', label: 'Never public', weight: 100 }] }
    await store.create('job:' + job.id, job, { scope: 'jobs' })
    store.close(); store = await openLocalStore(dir)
    const api = createApi(store), request = (path, handler = api) => handler(new Request('http://127.0.0.1:4174/api' + path))
    assert.deepEqual(await (await request('/jobs/mode')).json(), { mode: 'cursor', numberedPages: true })
    const numbered = await (await request('/jobs/search?page=1&take=5')).json()
    assert.equal(numbered.total, 1); assert.equal(numbered.totalPages, 1)
    const response = await request('/jobs/search')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const page = await response.json()
    assert.equal(page.items.length, 1); assert.equal('criteria' in page.items[0], false)
    const detail = await (await request('/jobs/' + job.id)).json()
    assert.deepEqual(page.items[0], detail)
    assert.ok(Array.isArray(await (await request('/jobs')).json()))
    assert.equal((await request('/jobs/not-found')).status, 404)
    const cursorOnly = createApi({ ...store, jobPage: undefined })
    assert.deepEqual(await (await request('/jobs/mode', cursorOnly)).json(), { mode: 'cursor', numberedPages: false })
    assert.equal((await request('/jobs/search?page=1', cursorOnly)).status, 503)
    assert.equal((await request('/jobs/search', cursorOnly)).status, 200)
    const cloud = createApi({ ...store, jobPage: undefined, jobWindow: undefined, jobFacets: undefined, list() { throw new Error('Unbounded fallback forbidden for cursor') } })
    assert.equal((await (await request('/jobs/mode', cloud)).json()).mode, 'legacy')
    assert.equal((await request('/jobs/search', cloud)).status, 503)
    assert.equal((await request('/jobs/facets', cloud)).status, 503)
    for (let i = 0; i < 205; i++) await store.create('job:facet-' + i, { ...job, id: 'facet-' + i, title: 'Position ' + i }, { scope: 'jobs' })
    const facets = await (await request('/jobs/facets')).json()
    assert.equal(facets.options.position.length, 200); assert.equal(facets.truncated.position, true)
    await store.update('job:' + job.id, { ...job, state: 'Archived' }, job)
    assert.equal((await request('/jobs/' + job.id)).status, 404)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})
