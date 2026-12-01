import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createApi, bootstrapAdmin, bootstrapAdministrator, bootstrapDemoCandidate, maxBodyBytes } from './api.mjs'
import { resendPasswordReset } from './auth/reset-delivery.mjs'
import { additionalDemoJobs } from './demo-jobs.mjs'
import { demoCompanies } from './demo-companies.mjs'
import { starterJobs } from './fixtures.mjs'
import { openLocalStore } from './storage/local-store.mjs'
import { createWebHandler } from './web.mjs'

const { values } = parseArgs({ options: {
  port: { type: 'string' }, data: { type: 'string' }, demo: { type: 'boolean' }, 'no-worker': { type: 'boolean' },
} })
if (values.demo && values.data) throw new Error('Chế độ demo dùng riêng thư mục .local/demo-ui.')
const port = Number(values.port ?? process.env.PORT ?? (values.demo ? 4175 : 4174))
const directory = resolve(values.demo ? '.local/demo-ui' : values.data ?? '.local')
const store = await openLocalStore(directory)

async function localCredentials(file, defaultEmail) {
  const path = join(directory, file)
  try {
    const [email, password] = (await readFile(path, 'utf8')).trim().split(/\r?\n/)
    return { email, password }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const password = randomBytes(24).toString('base64url')
    try { await writeFile(path, `${defaultEmail}\n${password}\n`, { mode: 0o600, flag: 'wx' }) } catch (failure) {
      if (failure.code === 'EEXIST') return localCredentials(file, defaultEmail)
      throw failure
    }
    return { email: defaultEmail, password }
  }
}

async function localAdmin() {
  if (values.demo) return localCredentials('admin-access.txt', 'hr.demo@jdmatch.local')
  if (process.env.JD_ADMIN_EMAIL || process.env.JD_ADMIN_PASSWORD) {
    if (!process.env.JD_ADMIN_EMAIL || !process.env.JD_ADMIN_PASSWORD) throw new Error('Cần cấu hình cả email và mật khẩu HR.')
    return { email: process.env.JD_ADMIN_EMAIL, password: process.env.JD_ADMIN_PASSWORD }
  }
  return localCredentials('admin-access.txt', 'hr@jdmatch.local')
}

async function saveDemoReset({ email, link }) {
  const outbox = join(directory, 'reset-outbox')
  await mkdir(outbox, { recursive: true, mode: 0o700 })
  await writeFile(join(outbox, Date.now() + '-' + randomUUID() + '.txt'), `${email}\n${link}\n`, { flag: 'wx', mode: 0o600 })
}

const seedJobs = values.demo ? [...starterJobs, ...additionalDemoJobs] : starterJobs
const recruiter = await bootstrapAdmin(store, { ...await localAdmin(), seedJobs, seedCompanies: values.demo ? demoCompanies : [] })
if (process.env.JD_OPERATOR_EMAIL || process.env.JD_OPERATOR_PASSWORD) {
  if (!process.env.JD_OPERATOR_EMAIL || !process.env.JD_OPERATOR_PASSWORD) throw new Error('Cần cấu hình cả email và mật khẩu quản trị hệ thống.')
  await bootstrapAdministrator(store, { email: process.env.JD_OPERATOR_EMAIL, password: process.env.JD_OPERATOR_PASSWORD,
    allowCvRead: process.env.JD_OPERATOR_CV_READ === 'true' })
}
const options = {
  documentProcessing: {},
  sendPasswordReset: resendPasswordReset({ apiKey: process.env.JD_RESET_EMAIL_KEY, from: process.env.JD_RESET_EMAIL_FROM }),
}
if (values.demo) {
  const candidate = await bootstrapDemoCandidate(store, await localCredentials('candidate-access.txt', 'ungvien.demo@jdmatch.local'))
  options.demoAccounts = { candidate, recruiter }
  options.sendPasswordReset = saveDemoReset
}
const app = createWebHandler(createApi(store, options))
const worker = values['no-worker'] ? null : spawn(process.execPath, [fileURLToPath(new URL('./processing/local-worker.mjs', import.meta.url)), '--data', directory], {
  windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'],
})
worker?.on('error', () => console.error('Document worker unavailable. Pending tasks remain stored.'))
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
const server = createServer(async (incoming, outgoing) => {
  function fail(status, error) {
    outgoing.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' })
    outgoing.end(JSON.stringify({ error }))
  }
  if (!hosts.has(incoming.headers.host) || !incoming.url?.startsWith('/') || incoming.url.startsWith('//') || incoming.url.includes('\\')) {
    fail(400, 'Địa chỉ yêu cầu không hợp lệ.')
    return
  }
  if (Number(incoming.headers['content-length']) > maxBodyBytes) {
    fail(413, 'Dữ liệu gửi lên quá lớn.')
    return
  }
  try {
    const chunks = []
    let size = 0
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > maxBodyBytes) {
          fail(413, 'Dữ liệu gửi lên quá lớn.')
          return
        }
        chunks.push(chunk)
      }
    }
    const url = `http://${incoming.headers.host}${incoming.url}`
    const request = new Request(url, {
      method: incoming.method, headers: incoming.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    })
    const response = await app(request, incoming.socket.remoteAddress)
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined)
  } catch (error) {
    console.error('JD Match local:', error?.name ?? 'InternalError')
    if (!outgoing.headersSent) fail(500, 'Có lỗi xảy ra. Vui lòng thử lại.')
    else outgoing.end()
  }
})
server.on('error', () => worker?.kill())
server.requestTimeout = 30_000
server.listen(port, '127.0.0.1', () => console.log(`JD Match CV · http://127.0.0.1:${port}/`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { worker?.kill(); server.close(() => store.close()) })
