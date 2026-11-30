import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { aws, options, requireValue } from './measurement/common.mjs'

const config = options({
  table: { type: 'string' }, worker: { type: 'string' }, job: { type: 'string' },
  limit: { type: 'string', default: '10' }, execute: { type: 'boolean', default: false },
})
for (const name of ['region', 'profile', 'table', 'worker', 'job']) requireValue(config[name], '--' + name)
if (!/^[a-z0-9-]{1,80}$/.test(config.job)) throw new Error('Invalid job ID')
const limit = Number(config.limit)
if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('--limit must be between 1 and 10')

const result = await aws(config, 'dynamodb', 'query', [
  '--table-name', config.table, '--index-name', 'scope',
  '--key-condition-expression', '#scope = :scope',
  '--expression-attribute-names', JSON.stringify({ '#scope': 'scope' }),
  '--expression-attribute-values', JSON.stringify({ ':scope': { S: 'job:' + config.job } }),
])
const pending = (result.Items ?? []).map((item) => JSON.parse(item.value.S))
  .filter((item) => item.reviewState === 'pending').slice(0, limit)
console.log(JSON.stringify({ pending: pending.length, execute: config.execute, limit }))
if (config.execute) {
  const directory = resolve(import.meta.dirname, '../.local/aws-deploy/recovery')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  for (const application of pending) {
    if (!/^[a-f0-9]{64}$/.test(application.id)) throw new Error('Invalid application ID in storage')
    const payloadPath = resolve(directory, application.id + '-request.json')
    const outputPath = resolve(directory, application.id + '-response.json')
    await writeFile(payloadPath, JSON.stringify({ Records: [{
      eventName: 'INSERT', eventID: application.id,
      dynamodb: { Keys: { key: { S: 'application:' + application.id } } },
    }] }), { mode: 0o600 })
    const invocation = await aws(config, 'lambda', 'invoke', [
      '--function-name', config.worker, '--cli-binary-format', 'raw-in-base64-out',
      '--payload', 'fileb://' + payloadPath, outputPath,
    ])
    const response = JSON.parse(await readFile(outputPath, 'utf8'))
    if (invocation.FunctionError || response.batchItemFailures?.length) {
      throw new Error('Review retry failed; inspect restricted worker logs before retrying again')
    }
    console.log(JSON.stringify({ recoveredApplication: application.id }))
  }
}
