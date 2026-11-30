import { access, cp, mkdir, readdir, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const artifactRoot = resolve(projectRoot, '.aws-build')
const stagingRoot = resolve(projectRoot, '.aws-build-staging')
const runtimeModules = [
  'backend/lambda.mjs',
  'backend/review-worker.mjs',
  'backend/measurement.mjs',
  'backend/api.mjs',
  'backend/administrator.mjs',
  'backend/storage/paging.mjs',
  'backend/applications/history.mjs',
  'backend/applications/communication.mjs',
  'backend/jobs/lifecycle.mjs',
  'backend/jobs/search.mjs',
  'backend/companies.mjs',
  'backend/profile.mjs',
  'backend/public-job.mjs',
  'backend/web.mjs',
  'backend/fixtures.mjs',
  'backend/sample-job-dates.mjs',
  'shared/job-dates.mjs',
  'shared/application-workflow.mjs',
  'shared/job-eligibility.mjs',
  'backend/auth/reset-delivery.mjs',
  'backend/matching/score.mjs',
  'backend/matching/rubric.mjs',
  'backend/storage/aws-store.mjs',
  'backend/storage/transactions.mjs',
  'backend/documents/contracts.mjs',
  'backend/documents/cvs.mjs',
  'backend/documents/pdf.mjs',
  'backend/documents/docx.mjs',
  'backend/documents/formats.mjs',
  'backend/documents/structured.mjs',
  'backend/documents/ingestion.mjs',
  'backend/documents/job-drafts.mjs',
  'backend/taxonomy/catalog.mjs',
  'backend/taxonomy/skills.mjs',
  'backend/processing/tasks.mjs',
  'backend/processing/results.mjs',
]

function assertWithinProject(path, label) {
  const relative = path.slice(projectRoot.length)
  if (path === projectRoot || !relative.startsWith(sep) || relative.includes(`..${sep}`)) {
    throw new Error(`Refusing unsafe ${label} path: ${path}`)
  }
}

async function exists(path) {
  try { await access(path, constants.F_OK); return true } catch { return false }
}

function run(command, args, cwd) {
  return new Promise((resolvePromise, reject) => {
    const child = process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], { cwd, stdio: 'inherit' })
      : spawn(command, args, { cwd, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => code === 0 ? resolvePromise() : reject(new Error(`${command} exited with ${code}`)))
  })
}

async function clean(path, label) {
  assertWithinProject(path, label)
  if (path !== artifactRoot && path !== stagingRoot) throw new Error(`Refusing to clean unexpected ${label} path`)
  if (await exists(path)) await rm(path, { recursive: true, force: true })
}

await clean(stagingRoot, 'staging')
await clean(artifactRoot, 'artifact')
await mkdir(stagingRoot, { recursive: true })

if (!(await exists(join(projectRoot, 'dist', 'index.html')))) {
  throw new Error('dist/index.html is missing; run the production frontend build first')
}
await cp(join(projectRoot, 'dist'), join(stagingRoot, 'dist'), { recursive: true })
for (const module of runtimeModules) {
  const destination = join(stagingRoot, module)
  await mkdir(dirname(destination), { recursive: true })
  await cp(join(projectRoot, module), destination)
}
await cp(join(projectRoot, 'package.json'), join(stagingRoot, 'package.json'))
await cp(join(projectRoot, 'package-lock.json'), join(stagingRoot, 'package-lock.json'))
if (await exists(join(projectRoot, 'node_modules'))) {
  await cp(join(projectRoot, 'node_modules'), join(stagingRoot, 'node_modules'), { recursive: true })
  await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['prune', '--omit=dev', '--ignore-scripts'], stagingRoot)
} else {
  await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--ignore-scripts'], stagingRoot)
}

await cp(stagingRoot, artifactRoot, { recursive: true })
await clean(stagingRoot, 'staging')

const entries = await readdir(artifactRoot, { withFileTypes: true })
console.log(`AWS artifact ready: ${artifactRoot}`)
console.log(`Top-level entries: ${entries.map((entry) => entry.name).sort().join(', ')}`)
