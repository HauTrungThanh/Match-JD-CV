import { DynamoDBClient, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { parseArgs } from 'node:util'
import { starterJobs } from '../backend/fixtures.mjs'
import { additionalDemoJobs } from '../backend/demo-jobs.mjs'
import { sampleDeadlineAfter } from '../backend/sample-job-dates.mjs'
import { toIsoDateTime, vietnamDayNumber } from '../shared/job-dates.mjs'

const { values } = parseArgs({ options: {
  table: { type: 'string' }, 'confirm-sample-data': { type: 'boolean', default: false },
} })
if (!values.table || !values['confirm-sample-data'] || !process.env.AWS_REGION || !process.env.AWS_PROFILE) {
  throw new Error('Set AWS_REGION and AWS_PROFILE; pass --table and --confirm-sample-data for the demo dataset.')
}

// Only IDs from the checked-in synthetic catalog are eligible. User-created jobs stay untouched.
const samples = [...starterJobs, ...additionalDemoJobs]
const client = new DynamoDBClient({})
const totals = {
  checked: 0, updated: 0, alreadyValid: 0, missingJobs: 0, missingPublicationDate: 0, conflicts: 0,
  consumedReadCapacity: 0, consumedWriteCapacity: 0,
}

function recordCapacity(capacity) {
  if (!capacity) return
  totals.consumedReadCapacity += capacity.Table?.ReadCapacityUnits ?? 0
  totals.consumedWriteCapacity += capacity.Table?.WriteCapacityUnits ?? 0
  for (const index of Object.values(capacity.GlobalSecondaryIndexes ?? {})) {
    totals.consumedReadCapacity += index.ReadCapacityUnits ?? 0
    totals.consumedWriteCapacity += index.WriteCapacityUnits ?? 0
  }
}

for (const sample of samples) {
  totals.checked++
  const key = 'job:' + sample.id
  const result = await client.send(new GetItemCommand({
    TableName: values.table, Key: { key: { S: key } }, ConsistentRead: true, ReturnConsumedCapacity: 'INDEXES',
  }))
  recordCapacity(result.ConsumedCapacity)
  if (!result.Item?.value?.S) { totals.missingJobs++; continue }

  const original = result.Item.value.S
  const current = JSON.parse(original)
  const publishedAt = toIsoDateTime(current.publishedAt)
  if (!publishedAt) { totals.missingPublicationDate++; continue }
  const deadline = toIsoDateTime(current.applicationDeadline)
  if (deadline && vietnamDayNumber(deadline) >= vietnamDayNumber(publishedAt)) {
    totals.alreadyValid++
    continue
  }

  // Preserve the job and publication time byte-for-byte; change only its absent/invalid deadline.
  const next = JSON.stringify({ ...current, applicationDeadline: sampleDeadlineAfter(publishedAt) })
  try {
    const updated = await client.send(new UpdateItemCommand({
      TableName: values.table, Key: { key: { S: key } },
      ConditionExpression: '#value = :original', UpdateExpression: 'SET #value = :next',
      ExpressionAttributeNames: { '#value': 'value' },
      ExpressionAttributeValues: { ':original': { S: original }, ':next': { S: next } },
      ReturnConsumedCapacity: 'INDEXES',
    }))
    recordCapacity(updated.ConsumedCapacity)
    totals.updated++
  } catch (error) {
    if (error.name !== 'ConditionalCheckFailedException') throw error
    totals.conflicts++
  }
}

client.destroy()
console.log(JSON.stringify({ table: values.table, timeZone: 'Asia/Ho_Chi_Minh', ...totals }))
