import { DynamoDBClient, DeleteItemCommand, GetItemCommand, PutItemCommand, QueryCommand, TransactWriteItemsCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { S3Client, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { measurementEnabled, recordDynamo, recordS3 } from '../measurement.mjs'
import { dynamoTransaction, transactionConflict } from './transactions.mjs'
import { dynamoPageCursor, dynamoPageQuery } from './paging.mjs'

export function openAwsStore(table, bucket) {
  const dynamo = new DynamoDBClient({})
  const storage = new S3Client({})
  async function send(client, command, record) {
    if (!measurementEnabled()) return client.send(command)
    if (client === dynamo) command.input.ReturnConsumedCapacity = 'INDEXES'
    try {
      const result = await client.send(command)
      record(command, result)
      return result
    } catch (error) {
      record(command, undefined, error)
      throw error
    }
  }
  const sendDynamo = (command) => send(dynamo, command, recordDynamo)
  const sendStorage = (command) => send(storage, command, recordS3)
  const text = (value) => ({ S: value })
  const number = (value) => ({ N: String(value) })
  const keyOf = (key) => ({ key: text(key) })
  const conditions = ['ConditionalCheckFailedException']

  return {
    async page(scope, options) {
      const result = await sendDynamo(new QueryCommand(dynamoPageQuery(table, scope, options)))
      const items = (result.Items ?? []).filter((item) => !item.expires || Number(item.expires.N) > Date.now() / 1000)
      return { items: items.map((item) => JSON.parse(item.value.S)), cursor: dynamoPageCursor(result.LastEvaluatedKey) }
    },
    async transact(operations) {
      try {
        await sendDynamo(new TransactWriteItemsCommand(dynamoTransaction(table, operations)))
        return true
      } catch (error) {
        if (transactionConflict(error)) return false
        throw error
      }
    },
    async get(key) {
      const { Item } = await sendDynamo(new GetItemCommand({ TableName: table, Key: keyOf(key), ConsistentRead: true }))
      if (!Item?.value || (Item.expires && Number(Item.expires.N) <= Date.now() / 1000)) return null
      return JSON.parse(Item.value.S)
    },
    async list(key, index = 'scope') {
      const items = []
      let next
      do {
        const result = await sendDynamo(new QueryCommand({
          TableName: table, IndexName: index,
          KeyConditionExpression: '#index = :index', ExpressionAttributeNames: { '#index': index },
          ExpressionAttributeValues: { ':index': text(key) }, ExclusiveStartKey: next,
        }))
        items.push(...(result.Items ?? []).map((item) => JSON.parse(item.value.S)))
        next = result.LastEvaluatedKey
      } while (next)
      return items
    },
    async create(key, value, { scope, secondary, expires } = {}) {
      const item = { ...keyOf(key), value: text(JSON.stringify(value)) }
      if (scope) item.scope = text(scope)
      if (secondary) item.secondary = text(secondary)
      if (expires) item.expires = number(expires)
      try {
        await sendDynamo(new PutItemCommand({ TableName: table, Item: item, ConditionExpression: 'attribute_not_exists(#key)', ExpressionAttributeNames: { '#key': 'key' } }))
        return true
      } catch (error) {
        if (conditions.includes(error.name)) return false
        throw error
      }
    },
    async createAndUpdate(key, value, { scope, secondary }, change) {
      try {
        await sendDynamo(new TransactWriteItemsCommand({
          TransactItems: [
            { Put: {
              TableName: table,
              Item: { ...keyOf(key), value: text(JSON.stringify(value)), scope: text(scope), secondary: text(secondary) },
              ConditionExpression: 'attribute_not_exists(#key)',
              ExpressionAttributeNames: { '#key': 'key' },
            } },
            { Update: {
              TableName: table, Key: keyOf(change.key),
              ConditionExpression: '#value = :expected', UpdateExpression: 'SET #value = :value',
              ExpressionAttributeNames: { '#value': 'value' },
              ExpressionAttributeValues: { ':value': text(JSON.stringify(change.value)), ':expected': text(JSON.stringify(change.expected)) },
            } },
          ],
        }))
        return true
      } catch (error) {
        const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code).filter((code) => code && code !== 'None')
        if (error.name === 'TransactionCanceledException' && codes.length &&
            codes.every((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict')) return false
        throw error
      }
    },
    async update(key, value, expected) {
      const attributes = { ':value': text(JSON.stringify(value)) }
      if (expected !== undefined) attributes[':expected'] = text(JSON.stringify(expected))
      try {
        await sendDynamo(new UpdateItemCommand({
          TableName: table, Key: keyOf(key),
          ConditionExpression: expected === undefined ? 'attribute_exists(#key)' : '#value = :expected',
          UpdateExpression: 'SET #value = :value',
          ExpressionAttributeNames: expected === undefined ? { '#key': 'key', '#value': 'value' } : { '#value': 'value' },
          ExpressionAttributeValues: attributes,
        }))
        return true
      } catch (error) {
        if (conditions.includes(error.name)) return false
        throw error
      }
    },
    async remove(key) { await sendDynamo(new DeleteItemCommand({ TableName: table, Key: keyOf(key) })) },
    async bump(key, expires) {
      const { Attributes } = await sendDynamo(new UpdateItemCommand({
        TableName: table, Key: keyOf(key), UpdateExpression: 'SET expires = :expires ADD #count :one',
        ExpressionAttributeNames: { '#count': 'count' }, ExpressionAttributeValues: { ':expires': number(expires), ':one': number(1) },
        ReturnValues: 'UPDATED_NEW',
      }))
      return Number(Attributes.count.N)
    },
    async putFile(key, bytes, { namespace = 'cv', contentType = 'application/pdf' } = {}) {
      await sendStorage(new PutObjectCommand({
        Bucket: bucket, Key: (namespace === 'logos' ? 'logos/' : 'cv/') + key, Body: bytes, ContentType: contentType, ServerSideEncryption: 'AES256',
      }))
    },
    async getFile(key, { namespace = 'cv' } = {}) {
      const file = await sendStorage(new GetObjectCommand({ Bucket: bucket, Key: (namespace === 'logos' ? 'logos/' : 'cv/') + key }))
      return { bytes: await file.Body.transformToByteArray(), size: file.ContentLength }
    },
    async removeFile(key, { namespace = 'cv' } = {}) {
      await sendStorage(new DeleteObjectCommand({ Bucket: bucket, Key: (namespace === 'logos' ? 'logos/' : 'cv/') + key }))
    },
  }
}
