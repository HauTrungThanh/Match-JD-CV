import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchJson, RequestTimeoutError } from '../../shared/http-json.mjs'

const waitForAbort = (signal) => new Promise((resolve, reject) => {
  if (signal.aborted) reject(signal.reason)
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
})

test('JSON request preserves credentials/body, valid null, HTTP errors and rejects invalid successful JSON', async () => {
  const payload = { method: 'POST', credentials: 'same-origin', body: '{"synthetic":true}' }
  const result = await fetchJson('/api/synthetic', payload, { fetcher: async (input, init) => {
    assert.equal(input, '/api/synthetic'); assert.equal(init.credentials, payload.credentials)
    assert.equal(init.method, payload.method); assert.equal(init.body, payload.body)
    return Response.json({ saved: true })
  } })
  assert.deepEqual(result, { ok: true, status: 200, result: { saved: true } })
  assert.equal((await fetchJson('/session', {}, { fetcher: async () => Response.json(null) })).result, null)
  assert.deepEqual(await fetchJson('/error', {}, { fetcher: async () => Response.json({ error: 'Denied' }, { status: 403 }) }),
    { ok: false, status: 403, result: { error: 'Denied' } })
  assert.equal((await fetchJson('/error', {}, { fetcher: async () => new Response('<html>Error</html>', { status: 502 }) })).result, null)
  await assert.rejects(() => fetchJson('/session', {}, { fetcher: async () => new Response('<html>Not JSON</html>') }), /dữ liệu không hợp lệ/)
})

test('request timeout aborts fetch and never retries a possibly committed write', async () => {
  let calls = 0
  await assert.rejects(() => fetchJson('/write', { method: 'POST' }, { timeoutMs: 10, fetcher: async (input, init) => {
    calls++; return waitForAbort(init.signal)
  } }), RequestTimeoutError)
  assert.equal(calls, 1)
})

test('timeout also covers stalled JSON body after headers arrive', async () => {
  await assert.rejects(() => fetchJson('/body', {}, { timeoutMs: 10, fetcher: async (input, init) => ({
    ok: true, status: 200, json: () => waitForAbort(init.signal),
  }) }), RequestTimeoutError)
})

test('navigation cancellation propagates original reason and removes forwarding listener', async () => {
  const source = new AbortController(), reason = new DOMException('Navigation changed', 'AbortError')
  let removeCalls = 0
  const remove = source.signal.removeEventListener.bind(source.signal)
  source.signal.removeEventListener = (...args) => { removeCalls++; return remove(...args) }
  const pending = fetchJson('/cancel', { signal: source.signal }, { fetcher: async (input, init) => {
    source.abort(reason); return waitForAbort(init.signal)
  } })
  await assert.rejects(() => pending, (error) => error === reason)
  assert.equal(removeCalls, 1)
  let called = false
  await assert.rejects(() => fetchJson('/already-cancelled', { signal: source.signal }, { fetcher: async () => { called = true } }),
    (error) => error === reason)
  assert.equal(called, false)
})

test('transport failures have an actionable message and successful request cleans up its timer', async () => {
  await assert.rejects(() => fetchJson('/offline', {}, { fetcher: async () => { throw new TypeError('Failed to fetch') } }), /Kiểm tra kết nối mạng/)
  let usedSignal
  await fetchJson('/done', {}, { timeoutMs: 10, fetcher: async (input, init) => { usedSignal = init.signal; return Response.json({}) } })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(usedSignal.aborted, false)
})
