import { createApi, bootstrapAdmin, maxBodyBytes } from './api.mjs'
import { resendPasswordReset } from './auth/reset-delivery.mjs'
import { openAwsStore } from './storage/aws-store.mjs'
import { createWebHandler } from './web.mjs'
import { measureInvocation } from './measurement.mjs'

const store = openAwsStore(process.env.JD_TABLE, process.env.JD_CV_BUCKET)
const app = createWebHandler(createApi(store, {
  deferReview: process.env.JD_ASYNC_REVIEW === '1',
  sendPasswordReset: resendPasswordReset({ apiKey: process.env.JD_RESET_EMAIL_KEY, from: process.env.JD_RESET_EMAIL_FROM }),
}))
let boot

export function handler(event, context) {
  return measureInvocation(event, context, () => handle(event))
}

async function handle(event) {
  if (event.rawPath.startsWith('/api/')) {
    // Static assets do not need a database read when an environment starts.
    // The deployment seed creates this account; no password is stored in Lambda.
    boot ??= bootstrapAdmin(store, { email: process.env.JD_ADMIN_EMAIL })
      .catch((error) => { boot = undefined; throw error })
    await boot
  }
  const context = event.requestContext
  const body = event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : undefined
  if (body?.length > maxBodyBytes) return {
    statusCode: 413, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify({ error: 'Dữ liệu gửi lên quá lớn.' }),
  }
  const headers = new Headers(event.headers)
  if (event.cookies?.length) headers.set('cookie', event.cookies.join('; '))
  const origin = 'https://' + context.domainName
  const url = origin + event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : '')
  const response = await app(new Request(url, { method: context.http.method, headers, body }), context.http.sourceIp)
  const responseHeaders = Object.fromEntries(response.headers)
  delete responseHeaders['set-cookie']
  const text = !response.headers.has('content-encoding') && /^(text\/|application\/json)/.test(response.headers.get('content-type') ?? '')
  const bytes = Buffer.from(await response.arrayBuffer())
  return {
    statusCode: response.status, headers: responseHeaders, cookies: response.headers.getSetCookie(),
    body: bytes.toString(text ? 'utf8' : 'base64'), isBase64Encoded: !text,
  }
}
