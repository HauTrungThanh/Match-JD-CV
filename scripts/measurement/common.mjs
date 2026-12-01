import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'

export const root = resolve(import.meta.dirname, '../..')

export function options(extra = {}) {
  return parseArgs({ options: {
    region: { type: 'string' }, profile: { type: 'string' },
    out: { type: 'string', default: '.local/aws-measurement' }, ...extra,
  } }).values
}

export async function save(path, value) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
}

export async function load(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

export function requireValue(value, name) {
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

export function aws(config, service, operation, args = []) {
  const commandArgs = [service, operation, ...args, '--output', 'json', '--no-cli-pager']
  if (config.region) commandArgs.push('--region', config.region)
  if (config.profile) commandArgs.push('--profile', config.profile)
  return new Promise((resolvePromise, reject) => {
    const child = spawn('aws', commandArgs, {
      windowsHide: true, shell: false,
      env: { ...process.env, AWS_PAGER: '', AWS_CLI_AUTO_PROMPT: 'off', AWS_MAX_ATTEMPTS: '2' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), 60000)
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => { clearTimeout(timer); reject(error) })
    child.on('close', (code) => {
      clearTimeout(timer)
      // Do not expose credentials, CLI debug output, or response bodies on failures.
      if (code !== 0) {
        const category = /AccessDenied|Unauthorized/.test(stderr) ? 'access-denied' :
          /credentials|SSO|token|login/i.test(stderr) ? 'authentication' : 'cli-failure'
        reject(new Error(`${service} ${operation}: ${category}, exit ${code}`))
        return
      }
      try { resolvePromise(JSON.parse(stdout || 'null')) } catch { reject(new Error('AWS CLI returned invalid JSON')) }
    })
  })
}

export function percentile(values, fraction) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

export function sum(values) { return values.reduce((total, value) => total + value, 0) }
