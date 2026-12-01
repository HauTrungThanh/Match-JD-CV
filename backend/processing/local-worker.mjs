import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { openLocalStore } from '../storage/local-store.mjs'
import { processTaskPage } from './worker.mjs'

const { values } = parseArgs({ options: { data: { type: 'string' }, once: { type: 'boolean' } } })
const store = await openLocalStore(resolve(values.data ?? '.local'))
let stopping = false, cursor = ''
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true })
try {
  do {
    try {
      const page = await processTaskPage(store, { cursor })
      cursor = page.cursor ?? ''
      const counts = Object.fromEntries(['Completed', 'FailedAttempt', 'Stale'].map((state) => [state, page.results.filter((r) => r.state === state).length]))
      if (Object.values(counts).some(Boolean)) console.log(JSON.stringify({ event: 'processing-cycle', ...counts }))
    } catch { console.error(JSON.stringify({ event: 'processing-cycle', errorCode: 'storage-unavailable' })) }
    if (!values.once && !stopping) await delay(cursor ? 50 : 1000)
  } while (!values.once && !stopping)
} finally { store.close() }
