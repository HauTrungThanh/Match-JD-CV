import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { bootstrapAdmin, bootstrapDemoCandidate } from '../backend/api.mjs'
import { openAwsStore } from '../backend/storage/aws-store.mjs'
import { starterJobs } from '../backend/fixtures.mjs'
import { additionalDemoJobs } from '../backend/demo-jobs.mjs'
import { demoCompanies } from '../backend/demo-companies.mjs'

const { values } = parseArgs({ options: {
  table: { type: 'string' }, bucket: { type: 'string' },
  'admin-email': { type: 'string', default: 'hr.admin@jdmatch.example' },
  'seed-demo': { type: 'boolean', default: false },
} })
if (!values.table || !values.bucket || !process.env.AWS_REGION || !process.env.AWS_PROFILE) {
  throw new Error('Set AWS_REGION, AWS_PROFILE and pass --table and --bucket for the approved stack.')
}

const directory = resolve(import.meta.dirname, '../.local/aws-deploy/private')
await mkdir(directory, { recursive: true, mode: 0o700 })
if (process.platform === 'win32') {
  const secure = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in @($identity, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
      $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    Set-Acl -LiteralPath $env:JD_PRIVATE_DIRECTORY -AclObject $acl
  `], { windowsHide: true, stdio: 'pipe', env: { ...process.env, JD_PRIVATE_DIRECTORY: directory } })
  if (secure.status !== 0) throw new Error('Cannot restrict the credential directory ACL; no credentials were written')
} else {
  await chmod(directory, 0o700)
}
const store = openAwsStore(values.table, values.bucket)
const path = resolve(directory, 'app-access.json')
let access
try { access = JSON.parse(await readFile(path, 'utf8')) }
catch (error) {
  if (error.code !== 'ENOENT') throw error
  if (await store.get('user:' + values['admin-email']) ||
      (values['seed-demo'] && await store.get('user:candidate.demo@jdmatch.example'))) {
    throw new Error('An account already exists but its local access file is missing; use account recovery instead of inventing a replacement password')
  }
  access = {
    recruiter: { email: values['admin-email'], password: randomBytes(24).toString('base64url') },
    candidate: { email: 'candidate.demo@jdmatch.example', password: randomBytes(24).toString('base64url') },
  }
  await writeFile(path, JSON.stringify(access, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
}

if (access.recruiter.email !== values['admin-email']) throw new Error('Existing access file belongs to a different admin email')
const jobs = values['seed-demo'] ? [...starterJobs, ...additionalDemoJobs] : []
await bootstrapAdmin(store, {
  ...access.recruiter, seedJobs: jobs, seedCompanies: values['seed-demo'] ? demoCompanies : [],
})
if (values['seed-demo']) await bootstrapDemoCandidate(store, access.candidate)
console.log(JSON.stringify({ seeded: true, jobs: jobs.length, accessFile: path, credentialsPrinted: false }))
