export function dynamoPageQuery(table, scope, { cursor = '', limit = 25 } = {}) {
  if (typeof cursor !== 'string' || cursor.length > 1500 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new TypeError('Invalid page')
  let key
  if (cursor) {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw new TypeError('Invalid cursor')
    try { key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) } catch { throw new TypeError('Invalid cursor') }
    if (!key || Object.keys(key).sort().join(',') !== 'key,scope' || key.scope?.S !== scope || typeof key.key?.S !== 'string' || key.key.S.length > 500 ||
        Object.keys(key.scope).join(',') !== 'S' || Object.keys(key.key).join(',') !== 'S') throw new TypeError('Invalid cursor scope')
  }
  return { TableName: table, IndexName: 'scope', KeyConditionExpression: '#scope = :scope', ExpressionAttributeNames: { '#scope': 'scope' },
    ExpressionAttributeValues: { ':scope': { S: scope } }, Limit: limit, ...(key ? { ExclusiveStartKey: key } : {}) }
}

export const dynamoPageCursor = (key) => key ? Buffer.from(JSON.stringify(key)).toString('base64url') : null
