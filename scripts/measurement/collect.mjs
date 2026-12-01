import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { aws, load, options, requireValue, root, save, sum } from './common.mjs'

const config = options({ run: { type: 'string' }, billing: { type: 'boolean', default: false } })
const directory = resolve(root, requireValue(config.run, '--run directory'))
const manifest = await load(resolve(directory, 'manifest.json'))
if (!manifest.endedAt) throw new Error('Run must have ended before collecting evidence')
config.region = manifest.region
const resources = manifest.resources
const start = new Date(Date.parse(manifest.startedAt) - 60000).toISOString()
const end = new Date(Date.parse(manifest.endedAt) + 60000).toISOString()
const collectedAt = new Date().toISOString()
const result = { collectedAt, runId: manifest.runId, window: { start, end }, metrics: null,
  invocations: [], s3Snapshot: null, dynamoSnapshot: null, failures: [], billing: null }
const snapshot = resolve(directory, 'collections', collectedAt.replace(/[:.]/g, '-'))
const http = (await readFile(resolve(directory, 'http.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse)
const requestIds = new Set(http.map((row) => row.awsRequestId).filter(Boolean))
const metricQueries = []
function metric(id, namespace, name, dimensions, stat) {
  metricQueries.push({ Id: id, MetricStat: { Metric: { Namespace: namespace, MetricName: name,
    Dimensions: Object.entries(dimensions).map(([Name, Value]) => ({ Name, Value })) }, Period: 60, Stat: stat }, ReturnData: true })
}
for (const name of ['Invocations', 'Errors', 'Throttles', 'Duration']) {
  metric(name.toLowerCase(), 'AWS/Lambda', name, { FunctionName: resources.functionName }, 'Sum')
}
metric('concurrency', 'AWS/Lambda', 'ConcurrentExecutions', { FunctionName: resources.functionName }, 'Maximum')
for (const [suffix, dimensions] of [
  ['table', { TableName: resources.table }],
  ['scope', { TableName: resources.table, GlobalSecondaryIndexName: 'scope' }],
  ['secondary', { TableName: resources.table, GlobalSecondaryIndexName: 'secondary' }],
]) {
  for (const [unit, name] of [['read', 'ConsumedReadCapacityUnits'], ['write', 'ConsumedWriteCapacityUnits']]) {
    metric(`${unit}_${suffix}`, 'AWS/DynamoDB', name, dimensions, 'Sum')
  }
}
metric('logbytes', 'AWS/Logs', 'IncomingBytes', { LogGroupName: resources.lambda.LoggingConfig?.LogGroup ?? '/aws/lambda/' + resources.functionName }, 'Sum')
try {
  const requestFile = resolve(snapshot, 'metric-queries.json')
  await save(requestFile, metricQueries)
  result.metrics = await aws(config, 'cloudwatch', 'get-metric-data', [
    '--metric-data-queries', 'file://' + requestFile.replaceAll('\\', '/'), '--start-time', start, '--end-time', end,
  ])
  await save(resolve(snapshot, 'cloudwatch.json'), result.metrics)
} catch (error) { result.failures.push(error.message) }

try {
  const events = []
  let token
  for (let page = 0; page < 50; page++) {
    const args = ['--log-group-name', resources.lambda.LoggingConfig?.LogGroup ?? '/aws/lambda/' + resources.functionName,
      '--start-time', String(Date.parse(start)), '--end-time', String(Date.parse(end)), '--no-paginate', '--limit', '10000']
    if (token) args.push('--next-token', token)
    const response = await aws(config, 'logs', 'filter-log-events', args)
    events.push(...(response.events ?? []))
    if (!response.nextToken || response.nextToken === token) { token = null; break }
    token = response.nextToken
  }
  if (token) result.failures.push('Log collection page limit reached. Evidence may be incomplete.')
  const telemetry = new Map()
  const reports = new Map()
  for (const event of events) {
    const message = event.message
    const marker = message.indexOf('{"kind":"jdm_measurement"')
    if (marker >= 0) {
      try {
        const record = JSON.parse(message.slice(marker))
        if (record.runId === manifest.runId) telemetry.set(record.requestId, { ...record, timestamp: event.timestamp, logStream: event.logStreamName })
      } catch { /* Only persist allowlisted, parseable measurement records. */ }
    }
    const text = /REPORT RequestId:\s*(\S+)\s+Duration:\s*([\d.]+) ms\s+Billed Duration:\s*(\d+) ms\s+Memory Size:\s*(\d+) MB\s+Max Memory Used:\s*(\d+) MB/.exec(message)
    if (text) {
      const init = /Init Duration:\s*([\d.]+) ms/.exec(message)
      reports.set(text[1], { durationMs: Number(text[2]), billedMs: Number(text[3]), memoryMb: Number(text[4]),
        maxMemoryMb: Number(text[5]), initMs: init ? Number(init[1]) : null, source: 'Lambda REPORT', logStream: event.logStreamName })
    }
    try {
      const json = JSON.parse(message)
      if (json.type === 'platform.report' && json.record?.requestId) {
        const metrics = json.record.metrics
        reports.set(json.record.requestId, { durationMs: metrics.durationMs, billedMs: metrics.billedDurationMs,
          memoryMb: metrics.memorySizeMB, maxMemoryMb: metrics.maxMemoryUsedMB, initMs: metrics.initDurationMs ?? null,
          source: 'Lambda platform.report', logStream: event.logStreamName })
      }
      if (json.message?.kind === 'jdm_measurement' && json.message.runId === manifest.runId) telemetry.set(json.message.requestId, json.message)
      if (typeof json.message === 'string') {
        try {
          const record = JSON.parse(json.message)
          if (record.kind === 'jdm_measurement' && record.runId === manifest.runId) telemetry.set(record.requestId, record)
        } catch { /* Plain-text messages contain no measurement data. */ }
      }
    } catch { /* Other log content is deliberately excluded from the evidence export. */ }
  }
  const allIds = new Set([...requestIds, ...telemetry.keys()])
  result.invocations = [...allIds].map((requestId) => ({ requestId, telemetry: telemetry.get(requestId) ?? null, report: reports.get(requestId) ?? null }))
  await save(resolve(snapshot, 'invocations.json'), result.invocations)
  result.coverage = { httpRequests: http.length, httpWithRequestId: requestIds.size, telemetryRecords: telemetry.size,
    reportRecords: result.invocations.filter((invocation) => invocation.report).length }
} catch (error) { result.failures.push(error.message) }

try {
  const objects = await aws(config, 's3api', 'list-objects-v2', ['--bucket', resources.bucket, '--prefix', 'cv/', '--query', 'Contents[].{Size:Size,LastModified:LastModified}'])
  result.s3Snapshot = { recordedAt: new Date().toISOString(), scope: 'all cv/ objects in dedicated bucket',
    objectCount: objects?.length ?? 0, bytes: sum((objects ?? []).map((object) => object.Size)), objects }
} catch (error) { result.failures.push(error.message) }
try {
  result.dynamoSnapshot = await aws(config, 'dynamodb', 'describe-table', ['--table-name', resources.table, '--query',
    'Table.{Bytes:TableSizeBytes,Items:ItemCount,Indexes:GlobalSecondaryIndexes[].{Name:IndexName,Bytes:IndexSizeBytes,Items:ItemCount}}'])
} catch (error) { result.failures.push(error.message) }

if (config.billing) {
  // Cost Explorer requests are chargeable. This flag is explicit and paginated requests are bounded.
  const from = manifest.startedAt.slice(0, 10)
  const until = new Date(Date.parse(manifest.endedAt.slice(0, 10)) + 86400000).toISOString().slice(0, 10)
  const pages = []
  let token
  try {
    for (let page = 0; page < 3; page++) {
      const args = ['--time-period', `Start=${from},End=${until}`, '--granularity', 'DAILY', '--metrics', 'UnblendedCost',
        '--group-by', 'Type=DIMENSION,Key=SERVICE', 'Type=DIMENSION,Key=USAGE_TYPE',
        '--filter', JSON.stringify({ Dimensions: { Key: 'REGION', Values: [manifest.region] } })]
      if (token) args.push('--next-page-token', token)
      const response = await aws({ ...config, region: 'us-east-1' }, 'ce', 'get-cost-and-usage', args)
      pages.push(response)
      token = response.NextPageToken
      if (!token) break
    }
    result.billing = { scope: 'ACCOUNT AND REGION AND UTC DAY, includes other resources and all runs',
      isolatedRunCost: null, pages, truncated: Boolean(token), requestCount: pages.length, collectedAt }
  } catch (error) { result.failures.push(error.message) }
}
await save(resolve(snapshot, 'evidence.json'), result)
console.log(JSON.stringify({ output: snapshot, coverage: result.coverage ?? null, failures: result.failures }))
if (result.failures.length) process.exitCode = 2
