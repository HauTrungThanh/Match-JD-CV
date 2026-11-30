// Pure planning estimate. Never calls AWS or substitutes local time for Billed Duration.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export function estimate(prices, { applications = 100, alarmMonths = 1 } = {}) {
  if (!Number.isInteger(applications) || applications < 1 || applications > 1_000_000 || !Number.isFinite(alarmMonths) || alarmMonths < 0) throw new Error('Invalid estimate assumptions')
  const rate = (key) => {
    const value = prices.rates[key]?.usd
    if (!Number.isFinite(value) || value < 0) throw new Error('Missing or invalid rate: ' + key)
    return value
  }
  const assumptions = {
    applications, apiInvocations: Math.ceil(applications * 2.5), workerInvocations: applications,
    memoryGb: 0.5, assumedApiBilledSeconds: 2, assumedWorkerBilledSeconds: 3,
    readUnitsIncludingIndexesAndTransactions: applications * 50,
    writeUnitsIncludingIndexesAndTransactions: applications * 20,
    pdfBytes: 128 * 1024, s3Puts: applications, s3Gets: applications,
    s3GbMonths: applications * 128 * 1024 / 2 ** 30,
    dynamoGbMonthsIncludingIndexes: applications * 0.0001,
    logIngestGb: applications * 0.0001, retainedLogGbMonths: applications * 0.0001 * 7 / 30,
    standardAlarmCount: 3, alarmMonths, getMetricDataMetrics: 100,
  }
  const a = assumptions
  const breakdownUsd = {
    lambdaCompute: (a.apiInvocations * a.assumedApiBilledSeconds + a.workerInvocations * a.assumedWorkerBilledSeconds) * a.memoryGb * rate('lambdaGbSecondX86'),
    lambdaRequests: (a.apiInvocations + a.workerInvocations) * rate('lambdaRequest'),
    dynamoRequests: a.readUnitsIncludingIndexesAndTransactions * rate('dynamoRead') + a.writeUnitsIncludingIndexesAndTransactions * rate('dynamoWrite'),
    dynamoStorage: a.dynamoGbMonthsIncludingIndexes * rate('dynamoStorageGbMonth'),
    s3Requests: a.s3Puts * rate('s3Put') + a.s3Gets * rate('s3Get'),
    s3Storage: a.s3GbMonths * rate('s3StorageGbMonth'),
    logIngestAndStorage: a.logIngestGb * rate('logIngestGb') + a.retainedLogGbMonths * rate('logStorageGbMonth'),
    standardAlarms: a.standardAlarmCount * a.alarmMonths * rate('standardAlarmMonth'),
    metricCollection: a.getMetricDataMetrics * rate('metricDataMetric'),
  }
  return { basis: 'Planning assumptions only; not measured usage, an AWS bill or a spending cap', region: prices.region,
    pricesCheckedAt: prices.checkedAt, currency: 'USD', assumptions, breakdownUsd,
    modeledSubtotalUsd: Object.values(breakdownUsd).reduce((sum, value) => sum + value, 0),
    excluded: ['Internet transfer and static assets', 'SQS failure destination traffic', 'Logs Insights queries', 'SAM package bucket and old artifacts', 'CloudFront/WAF/API Gateway/new worker infrastructure', 'Account-shared resources, existing data, repeated runs/retries, growing retained versions', 'Taxes, discounts, credits and Free Tier'],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { prices: { type: 'string', default: 'scripts/measurement/prices-snapshot.json' }, out: { type: 'string' } } })
  const prices = JSON.parse(await readFile(resolve(values.prices), 'utf8'))
  const result = { test100: estimate(prices), projection1000PerMonth: estimate(prices, { applications: 1000 }) }
  const output = JSON.stringify(result, null, 2) + '\n'
  if (values.out) await writeFile(resolve(values.out), output)
  console.log(output)
}
