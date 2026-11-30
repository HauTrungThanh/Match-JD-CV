// Read-only checks. Run build + offline package:aws first. No cloud clients or deployments.
import assert from 'node:assert/strict'
import { readFile, access, readdir } from 'node:fs/promises'
import { resolve, dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const artifact = join(root, '.aws-build')
const requiredDocs = [
  'README', 'PROJECT_SPEC', 'PROJECT_OVERVIEW', 'SYSTEM_ARCHITECTURE', 'GAP_ANALYSIS',
  'REFACTORING_PLAN', 'PROGRESS', 'DATA_MODEL', 'API_DOCUMENTATION', 'CV_PARSING_PIPELINE',
  'JD_PARSING_PIPELINE', 'MATCHING_ALGORITHM', 'AWS_ARCHITECTURE', 'SECURITY_DESIGN',
  'TESTING_STRATEGY', 'MODEL_EVALUATION', 'DEPLOYMENT_GUIDE', 'CHANGELOG',
]
for (const name of requiredDocs) await access(join(root, 'docs', name + '.md'))
assert.ok((await readFile(join(root, 'docs/PROJECT_SPEC.md'), 'utf8')).includes('## 27. Continuous Development & Context Preservation'))

const seen = new Set()
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function checkRuntime(file) {
  if (seen.has(file)) return
  assert.ok(!relative(artifact, file).startsWith('..'), 'Runtime import escapes artifact root')
  seen.add(file)
  const built = await readFile(file)
  const source = await readFile(join(root, relative(artifact, file)))
  assert.equal(hash(built), hash(source), `Stale packaged module: ${relative(artifact, file)}`)
  for (const match of built.toString().matchAll(/from\s+['"](\.[^'"]+\.mjs)['"]/g)) {
    await checkRuntime(resolve(dirname(file), match[1]))
  }
}
for (const entry of ['backend/api.mjs', 'backend/lambda.mjs', 'backend/review-worker.mjs']) {
  await checkRuntime(join(artifact, entry))
}
// Import only the side-effect-free API/policy; never initialize Lambda handlers or call AWS.
const api = await import(pathToFileURL(join(artifact, 'backend/api.mjs')))
const policy = await import(pathToFileURL(join(artifact, 'shared/application-workflow.mjs')))
assert.equal(typeof api.createApi, 'function')
assert.equal(policy.applicationTransition('Đã nộp', 'Mời phỏng vấn'), 'forward')

// Only root/docs/ADR Markdown links; no external URL requests, fragments or anchors checked.
const docs = (await readdir(join(root, 'docs'))).filter((name) => name.endsWith('.md')).map((name) => join(root, 'docs', name))
for (const name of await readdir(join(root, 'docs/adr'))) {
  if (name.endsWith('.md')) docs.push(join(root, 'docs/adr', name))
}
docs.push(join(root, 'README.md'), join(root, 'AGENTS.md'))
let localLinks = 0
for (const doc of docs) {
  for (const match of (await readFile(doc, 'utf8')).matchAll(/\[[^\]]+\]\(([^)\n]+)\)/g)) {
    if (/^(https?:|#)/.test(match[1])) continue
    await access(resolve(dirname(doc), match[1].split('#')[0]))
    localLinks++
  }
}
console.log(JSON.stringify({
  scope: 'local-only', requiredDocumentsPresent: requiredDocs.length, section27Present: true,
  identicalRuntimeModules: seen.size, packagedApiImport: 'passed', sharedPolicy: 'passed',
  localMarkdownLinks: localLinks, markdownFilesChecked: docs.length,
}, null, 2))
