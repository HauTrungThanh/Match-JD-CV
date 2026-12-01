import { Worker } from 'node:worker_threads'
import { claimTask, digest, failTask, finishTask, safeTaskError, taskKey, taskPolicy } from './tasks.mjs'
import { cvParserVersion, jdParserVersion } from '../documents/structured.mjs'
import { taxonomy } from '../taxonomy/skills.mjs'
import { suggestions } from '../documents/job-drafts.mjs'

const failure = (code) => Object.assign(new Error(code), { code })
export function parseIsolated(task, bytes, { timeoutMs = taskPolicy.timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./parser-thread.mjs', import.meta.url), {
      workerData: { kind: task.kind, documentId: task.documentId, sourceType: task.sourceType, bytes, at: task.createdAt },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 }, stdout: true, stderr: true,
    })
    // Library diagnostic output may contain document text; never forward it to logs.
    worker.stdout.resume(); worker.stderr.resume()
    let settled = false
    const settle = async (error, result) => {
      if (settled) return
      settled = true; clearTimeout(timer)
      await worker.terminate()
      if (error) reject(error); else resolve(result)
    }
    const timer = setTimeout(() => void settle(failure('worker-timeout')), timeoutMs)
    worker.once('message', (message) => void settle(message.errorCode ? failure(safeTaskError(message.errorCode)) : null, message.parsed))
    worker.once('error', () => void settle(failure('worker-failed')))
    worker.once('exit', () => { if (!settled) void settle(failure('worker-failed')) })
  })
}

export async function processTask(store, id, { clock = Date.now, parse = parseIsolated, afterClaim, afterOutput } = {}) {
  const claimed = await claimTask(store, id, clock())
  if (!claimed) return { id, state: 'Skipped' }
  // Fault-injection hooks deliberately sit outside catch to simulate process death.
  if (afterClaim) await afterClaim(claimed)
  let injectedCrash = false
  try {
    const expectedParser = claimed.kind === 'cv-parse' ? cvParserVersion : jdParserVersion
    if (claimed.parserVersion !== expectedParser || claimed.taxonomyVersion !== taxonomy.version) throw failure('version-unavailable')
    let file
    try { file = await store.getFile(claimed.sourceKey) } catch (error) {
      throw failure(error.code === 'ENOENT' ? 'source-missing' : 'storage-unavailable')
    }
    if (file.bytes.length > 3 * 1024 * 1024) throw failure('text-limit')
    if (digest(file.bytes) !== claimed.sourceHash) throw failure('source-changed')
    const parsed = await parse(claimed, file.bytes)
    if (!parsed || parsed.documentId !== claimed.documentId || parsed.parserVersion !== expectedParser || parsed.taxonomyVersion !== claimed.taxonomyVersion) throw failure('parse-failed')
    const changes = []
    if (claimed.kind === 'jd-parse') {
      const key = 'job-draft:' + claimed.documentId, draft = await store.get(key)
      if (!draft || draft.processingTaskId !== id || draft.state !== 'Draft') throw failure('source-changed')
      const fields = suggestions(parsed, draft.company)
      changes.push({ type: 'update', key, expected: draft, value: { ...draft, fields, warnings: parsed.warnings,
        parsedKey: claimed.history.at(-1).outputKey, revision: draft.revision + 1, updatedAt: new Date(clock()).toISOString() } })
    }
    const bytes = Buffer.from(JSON.stringify(parsed))
    if (bytes.length > 1536 * 1024) throw failure('text-limit')
    const parsedKey = claimed.history.at(-1).outputKey
    await store.putFile(parsedKey, bytes, { contentType: 'application/json' })
    if (afterOutput) { injectedCrash = true; await afterOutput(claimed); injectedCrash = false }
    const committed = await finishTask(store, claimed, { parsedKey, bytes: bytes.length, hash: digest(bytes) }, changes, clock())
    return { id, state: committed ? 'Completed' : 'Stale' }
  } catch (error) {
    if (injectedCrash) throw error
    // Unknown commit outcome: primary reread; never delete a potentially referenced output.
    const saved = await store.get(taskKey(id)).catch(() => null)
    if (saved?.state === 'Completed') return { id, state: 'Completed' }
    await failTask(store, claimed, error.code ?? 'worker-failed', clock())
    return { id, state: 'FailedAttempt', errorCode: safeTaskError(error.code) }
  }
}

export async function processTaskPage(store, { cursor = '', limit = 25, ...options } = {}) {
  const page = await store.page('processing-tasks', { cursor, limit })
  const results = []
  // Sequential default bounds CPU/memory; CAS also permits independent local worker processes.
  for (const task of page.items) results.push(await processTask(store, task.id, options))
  return { cursor: page.cursor, results }
}
