// Same conditional JSON-record semantics in SQLite and DynamoDB. No network calls here.
export const maxRecordBytes = 240 * 1024

export function validateTransaction(operations) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 25) throw new TypeError('Transaction requires 1..25 operations')
  const keys = new Set()
  for (const op of operations) {
    if (!op || !['create', 'update', 'remove', 'check'].includes(op.type) || typeof op.key !== 'string' || !op.key || keys.has(op.key)) throw new TypeError('Invalid or duplicate transaction key')
    keys.add(op.key)
    if (op.type !== 'create' && op.expected === undefined) throw new TypeError('Conditional operation requires expected record')
    if (op.type === 'create' || op.type === 'update') {
      if (op.value === undefined || Buffer.byteLength(JSON.stringify(op.value)) > maxRecordBytes) throw new RangeError('Record exceeds inline size limit')
    }
  }
  return operations
}

export function dynamoTransaction(table, operations) {
  const text = (value) => ({ S: value })
  return { TransactItems: validateTransaction(operations).map((op) => {
    const key = { key: text(op.key) }
    if (op.type === 'create') {
      const item = { ...key, value: text(JSON.stringify(op.value)) }
      for (const name of ['scope', 'secondary']) if (op.indexes?.[name]) item[name] = text(op.indexes[name])
      return { Put: { TableName: table, Item: item, ConditionExpression: 'attribute_not_exists(#key)', ExpressionAttributeNames: { '#key': 'key' } } }
    }
    const conditional = {
      TableName: table, Key: key, ConditionExpression: '#value = :expected',
      ExpressionAttributeNames: { '#value': 'value' },
      ExpressionAttributeValues: { ':expected': text(JSON.stringify(op.expected)) },
    }
    if (op.type === 'check') return { ConditionCheck: conditional }
    if (op.type === 'remove') return { Delete: conditional }
    return { Update: { ...conditional, UpdateExpression: 'SET #value = :value',
      ExpressionAttributeValues: { ...conditional.ExpressionAttributeValues, ':value': text(JSON.stringify(op.value)) } } }
  }) }
}

export function transactionConflict(error) {
  const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code).filter((code) => code && code !== 'None')
  return error.name === 'TransactionCanceledException' && codes.length > 0 && codes.every((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict')
}
