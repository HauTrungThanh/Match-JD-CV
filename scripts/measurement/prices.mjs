import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { options, root, save } from './common.mjs'

const config = options({ downloaded: { type: 'boolean', default: false } })
config.region ??= 'ap-southeast-1'
if (!/^[a-z]{2}-[a-z]+-\d+$/.test(config.region)) throw new Error('Invalid region')
const directory = resolve(root, config.out, 'pricing')
const services = ['AWSLambda', 'AmazonDynamoDB', 'AmazonS3', 'AmazonCloudWatch']
const offers = {}
const sources = []
for (const service of services) {
  const url = `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/${service}/current/${config.region}/index.json`
  const path = resolve(directory, service + '.json')
  let text
  if (config.downloaded) {
    text = await readFile(path, 'utf8')
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!response.ok) throw new Error(`${service}: HTTP ${response.status}`)
    text = await response.text()
    await save(path, JSON.parse(text))
    text = await readFile(path, 'utf8')
  }
  const offer = JSON.parse(text)
  offers[service] = offer
  sources.push({ service, url, checkedAt: new Date().toISOString(), publicationDate: offer.publicationDate,
    sha256: createHash('sha256').update(text).digest('hex') })
}

function rate(service, usageSuffix, { positive = true } = {}) {
  const offer = offers[service]
  const matches = []
  for (const [sku, product] of Object.entries(offer.products)) {
    const attributes = product.attributes
    if (attributes.regionCode !== config.region || attributes.usagetype?.split('-').slice(1).join('-') !== usageSuffix) continue
    for (const term of Object.values(offer.terms.OnDemand[sku] ?? {})) {
      for (const dimension of Object.values(term.priceDimensions)) {
        if (positive && Number(dimension.pricePerUnit.USD) <= 0) continue
        matches.push({ sku, rateCode: dimension.rateCode, usd: Number(dimension.pricePerUnit.USD), unit: dimension.unit,
          beginRange: dimension.beginRange, endRange: dimension.endRange, description: dimension.description, effectiveDate: term.effectiveDate })
      }
    }
  }
  matches.sort((a, b) => Number(a.beginRange) - Number(b.beginRange))
  if (!matches.length) throw new Error(`No rate matched ${service} ${usageSuffix}`)
  return matches[0]
}
const result = {
  checkedAt: new Date().toISOString(), region: config.region, currency: 'USD',
  basis: 'Published on-demand rates, first paid tier, before Free Tier, credits, discounts and tax', sources,
  rates: {
    lambdaGbSecondX86: rate('AWSLambda', 'Lambda-GB-Second'),
    lambdaGbSecondArm: rate('AWSLambda', 'Lambda-GB-Second-ARM'),
    lambdaRequest: rate('AWSLambda', 'Request'),
    dynamoRead: rate('AmazonDynamoDB', 'ReadRequestUnits'),
    dynamoWrite: rate('AmazonDynamoDB', 'WriteRequestUnits'),
    dynamoStorageGbMonth: rate('AmazonDynamoDB', 'TimedStorage-ByteHrs'),
    s3Put: rate('AmazonS3', 'Requests-Tier1'),
    s3Get: rate('AmazonS3', 'Requests-Tier2'),
    s3StorageGbMonth: rate('AmazonS3', 'TimedStorage-ByteHrs'),
    logIngestGb: rate('AmazonCloudWatch', 'DataProcessing-Bytes'),
    logStorageGbMonth: rate('AmazonCloudWatch', 'TimedStorage-ByteHrs'),
    metricDataMetric: rate('AmazonCloudWatch', 'CW:GMD-Metrics'),
    standardAlarmMonth: rate('AmazonCloudWatch', 'CW:AlarmMonitorUsage'),
  },
}
await save(resolve(root, config.out, 'prices.json'), result)
console.log(JSON.stringify(result))
