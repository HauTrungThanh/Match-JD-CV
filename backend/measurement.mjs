import { AsyncLocalStorage } from 'node:async_hooks'

const current = new AsyncLocalStorage()
export const measurementEnabled = () => process.env.JD_MEASURE_USAGE === '1'

export function recordDynamo(command, result, error) {
  const context = current.getStore()
  if (!context) return
  context.dynamo.push({
    operation: command.constructor.name,
    capacity: result?.ConsumedCapacity ?? null,
    attempts: result?.$metadata?.attempts ?? error?.$metadata?.attempts ?? null,
    error: error?.name ?? null,
  })
}

export function recordS3(command, result, error) {
  const context = current.getStore()
  if (!context) return
  const bytes = command.constructor.name === 'PutObjectCommand' ? command.input.Body?.byteLength : result?.ContentLength
  context.s3.push({
    operation: command.constructor.name, bytes: bytes ?? null,
    attempts: result?.$metadata?.attempts ?? error?.$metadata?.attempts ?? null,
    error: error?.name ?? null,
  })
}

let firstObservedInvocation = true

export async function measureInvocation(event, lambdaContext, handler) {
  if (!measurementEnabled()) return handler()
  const marker = (name) => Object.entries(event.headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1]
  const safeMarker = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : null
  const context = {
    kind: 'jdm_measurement', runId: safeMarker(marker('x-jdm-run')),
    phase: safeMarker(marker('x-jdm-phase')), requestId: lambdaContext?.awsRequestId ?? null,
    firstObservedInvocation, dynamo: [], s3: [], status: null,
  }
  firstObservedInvocation = false
  return current.run(context, async () => {
    try {
      const response = await handler()
      context.status = response.statusCode
      return { ...response, headers: { ...response.headers, 'x-jdm-request-id': context.requestId ?? '' } }
    } finally {
      // Contains only operation metadata. Never log PDF text, keys, cookies, credentials or request bodies.
      console.log(JSON.stringify(context))
    }
  })
}
