import test from 'node:test'
import assert from 'node:assert/strict'
import { sourceFindings } from '../../scripts/check-source-security.mjs'

test('source guard detects synthetic signatures and private paths without returning secret values', () => {
  for (const path of ['.env', 'nested/.env.local', 'credentials', 'certificate.pem', 'recruiting.sqlite']) {
    assert.deepEqual(sourceFindings(path), ['private-file-path'])
  }
  const fixtures = [
    ['aws-access-id', 'AK' + 'IA' + 'X'.repeat(16)],
    ['github-token', 'gh' + 'p_' + 'x'.repeat(36)],
    ['private-key', '-----BEGIN ' + 'RSA ' + 'PRIVATE KEY' + '-----'],
  ]
  for (const [rule, value] of fixtures) assert.deepEqual(sourceFindings('synthetic.txt', value), [rule])
  assert.deepEqual(sourceFindings('docs/DEPLOYMENT_GUIDE.md', 'Use SSO; never commit credentials.'), [])
  assert.deepEqual(sourceFindings('backend/api.mjs', 'const sessionId = "synthetic"'), [])
})
