// Narrow local guard, not a credential detector or penetration test.
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export function sourceFindings(path, source = '') {
  if (/(^|\/)(?:\.env(?:\..*)?|credentials|admin-access\.txt|candidate-access\.txt|recruiting\.sqlite)$/.test(path) || /\.(?:pem|p12|pfx)$/.test(path)) return ['private-file-path']
  const patterns = [
    ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
    ['aws-access-id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
    ['github-token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ]
  return patterns.filter(([, expression]) => expression.test(source)).map(([rule]) => rule)
}

async function main() {
const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const unique = [...new Set(paths)]
let checked = 0
const findings = []
for (const path of unique) {
  if (sourceFindings(path).includes('private-file-path')) {
    findings.push({ path, rule: 'private-file-path' }); continue
  }
  if (!/\.(?:mjs|mts|ts|tsx|json|ya?ml|md|txt|ps1)$/.test(path) || path === 'package-lock.json') continue
  const absolute = resolve(root, path)
  if (relative(root, absolute).startsWith('..')) throw new Error('Path escapes repo')
  let source
  try { source = await readFile(absolute, 'utf8') } catch (error) { if (error.code === 'ENOENT') continue; throw error }
  checked++
  for (const rule of sourceFindings(path, source)) findings.push({ path, rule })
}
console.log(JSON.stringify({ scope: 'tracked-and-nonignored-text', checked, findings, limitations: 'High-confidence patterns only; no secret values printed, no claim of complete security.' }, null, 2))
if (findings.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
