import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { load, options, requireValue, root, save, sum } from './common.mjs'

const config = options({ run: { type: 'string' }, evidence: { type: 'string' }, prices: { type: 'string' } })
const directory = resolve(root, requireValue(config.run, '--run'))
const manifest = await load(resolve(directory, 'manifest.json'))
const evidence = await load(resolve(root, requireValue(config.evidence, '--evidence file')))
const prices = await load(resolve(root, requireValue(config.prices, '--prices file')))
if (manifest.runId !== evidence.runId) throw new Error('Evidence belongs to another run')
if (manifest.region !== prices.region) throw new Error('Pricing region does not match the measured region')
const http = (await readFile(resolve(directory, 'http.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse)
const invocations = evidence.invocations
const reports = invocations.flatMap((invocation) => invocation.report ? [invocation.report] : [])
const telemetry = invocations.flatMap((invocation) => invocation.telemetry ? [invocation.telemetry] : [])
const capacities = telemetry.flatMap((record) => record.dynamo).flatMap((operation) => {
  const entries = Array.isArray(operation.capacity) ? operation.capacity : operation.capacity ? [operation.capacity] : []
  return entries.map((capacity) => ({ operation: operation.operation, capacity }))
})
const ddbUnknown = telemetry.flatMap((record) => record.dynamo).filter((operation) => !operation.capacity).length
const s3 = telemetry.flatMap((record) => record.s3)
const successful = (name) => s3.filter((operation) => operation.operation === name && !operation.error)
const putCalls = telemetry.length ? successful('PutObjectCommand').length : null
const getCalls = telemetry.length ? successful('GetObjectCommand').length : null
const gbSeconds = reports.length ? sum(reports.map((report) => report.billedMs / 1000 * report.memoryMb / 1024)) : null
const readUnits = capacities.length ? sum(capacities.map(({ operation, capacity }) =>
  capacity.ReadCapacityUnits ?? (['GetItemCommand', 'QueryCommand'].includes(operation) ? capacity.CapacityUnits ?? 0 : 0))) : null
const writeUnits = capacities.length ? sum(capacities.map(({ operation, capacity }) =>
  capacity.WriteCapacityUnits ?? (!['GetItemCommand', 'QueryCommand'].includes(operation) ? capacity.CapacityUnits ?? 0 : 0))) : null
const dynamoBreakdown = {}
for (const { operation, capacity } of capacities) {
  for (const [name, units] of Object.entries({ table: capacity.Table, ...capacity.GlobalSecondaryIndexes })) {
    if (!units) continue
    dynamoBreakdown[name] ??= { read: 0, write: 0 }
    const isRead = ['GetItemCommand', 'QueryCommand'].includes(operation)
    dynamoBreakdown[name].read += units.ReadCapacityUnits ?? (isRead ? units.CapacityUnits ?? 0 : 0)
    dynamoBreakdown[name].write += units.WriteCapacityUnits ?? (isRead ? 0 : units.CapacityUnits ?? 0)
  }
}
const metric = (id) => evidence.metrics?.MetricDataResults?.find((item) => item.Id === id)
const logBytes = metric('logbytes')?.Values?.length ? sum(metric('logbytes').Values) : null
const architecture = manifest.resources.lambda.Architectures?.[0] ?? 'x86_64'
const computeRate = architecture === 'arm64' ? prices.rates.lambdaGbSecondArm.usd : prices.rates.lambdaGbSecondX86.usd
const rows = [
  ['Lambda compute, captured REPORT records', gbSeconds, 'GB-s', gbSeconds === null ? null : gbSeconds * computeRate],
  ['Lambda requests, captured REPORT records', reports.length || null, 'requests', reports.length ? reports.length * prices.rates.lambdaRequest.usd : null],
  ['DynamoDB read, returned capacity including GSI', readUnits, 'RRU', readUnits === null ? null : readUnits * prices.rates.dynamoRead.usd],
  ['DynamoDB write, returned capacity including GSI', writeUnits, 'WRU', writeUnits === null ? null : writeUnits * prices.rates.dynamoWrite.usd],
  ['S3 successful logical PUT, retries excluded', putCalls, 'calls', putCalls === null ? null : putCalls * prices.rates.s3Put.usd],
  ['S3 successful logical GET, retries excluded', getCalls, 'calls', getCalls === null ? null : getCalls * prices.rates.s3Get.usd],
  ['CloudWatch log ingest, entire metric window', logBytes, 'bytes', logBytes === null ? null : logBytes / 2 ** 30 * prices.rates.logIngestGb.usd],
]
const knownCosts = rows.flatMap((row) => row[3] === null ? [] : [row[3]])
const result = {
  generatedAt: new Date().toISOString(), runId: manifest.runId, region: manifest.region,
  usage: { httpRequests: http.length, httpErrors: http.filter((row) => !row.ok).length,
    reports: reports.length, telemetry: telemetry.length, gbSeconds, readUnits, writeUnits, dynamoBreakdown,
    ddbOperationsWithoutCapacity: ddbUnknown, s3LogicalOperations: s3.length,
    s3SdkAttempts: sum(s3.map((operation) => operation.attempts ?? 0)),
    pdfStoredBytesSnapshot: evidence.s3Snapshot?.bytes ?? null,
    responseBodyBytes: sum(http.map((row) => row.responseBytes ?? 0)),
    maxMemoryMb: reports.length ? Math.max(...reports.map((report) => report.maxMemoryMb)) : null,
    initDurationObservedCount: reports.filter((report) => report.initMs !== null).length,
    firstObservedInvocationCount: telemetry.filter((record) => record.firstObservedInvocation).length,
  },
  calculatedCost: { rows, partialSubtotalUsd: knownCosts.length ? sum(knownCosts) : null,
    complete: false, priceCheckedAt: prices.checkedAt, basis: prices.basis },
  billing: evidence.billing,
  monthlyProjection: null,
  limitations: [
    'Calculated cost is a partial gross estimate from captured usage, not the AWS invoice.',
    'Missing telemetry, missing REPORTs, failed DynamoDB capacity and SDK retries can leave uncounted usage.',
    'CloudWatch includes the whole padded time window and may include bootstrap or other traffic.',
    'S3 request counts are logical SDK calls. They do not establish the exact number of billable requests.',
    'Storage byte-months, transfer, deployment artifacts, monitoring API calls, Cost Explorer, email and tax are outside this subtotal.',
    'DynamoDB table and index sizes update approximately every six hours and cannot measure a short-run storage delta.',
    'HTTP response body bytes exclude transport overhead and are not billable egress bytes.',
    'Absent Init Duration does not prove warm execution. First-observed markers are per Node process.',
    'Cost Explorer output covers the account, region and UTC day and cannot isolate this run by itself.',
    'Monthly projection requires traffic mix, retention, static cache behavior, PDF distribution and measured cold/warm mix.',
  ],
}
await save(resolve(directory, 'report.json'), result)
const format = (value) => value === null ? 'Chưa có dữ liệu' : String(value)
const markdown = `# Kết quả ${manifest.runId}\n\nRegion ${manifest.region}. Đơn giá tra cứu ${prices.checkedAt}.\n\n` +
  `Đã hoàn thành ${manifest.completedApplications}/${manifest.requestedApplications} lượt nộp. Có ${reports.length}/${http.length} REPORT được ghép với HTTP.\n\n` +
  '| Khoản tính từ lượng sử dụng | Lượng | Đơn vị | USD |\n|---|---:|---|---:|\n' +
  rows.map(([name, usage, unit, cost]) => `| ${name} | ${format(usage)} | ${unit} | ${cost === null ? format(null) : cost.toFixed(10)} |`).join('\n') +
  `\n\nTạm tính một phần ${result.calculatedCost.partialSubtotalUsd === null ? 'chưa có dữ liệu' : result.calculatedCost.partialSubtotalUsd.toFixed(10) + ' USD'}.\n\n` +
  result.limitations.map((limitation) => '- ' + limitation).join('\n') + '\n'
await writeFile(resolve(directory, 'report.md'), markdown)
console.log(JSON.stringify({ output: directory, partialSubtotalUsd: result.calculatedCost.partialSubtotalUsd, complete: false }))
