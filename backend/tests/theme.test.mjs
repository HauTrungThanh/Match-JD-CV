import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

test('theme bootstrap validates stored values, uses system fallback and tolerates blocked storage', () => {
  const script = readFileSync(new URL('../../frontend/public/theme.js', import.meta.url), 'utf8')
  for (const [stored, systemDark, blocked, expected] of [
    ['dark', false, false, 'dark'], ['light', true, false, 'light'],
    [null, true, false, 'dark'], [null, false, false, 'light'],
    ['invalid', true, false, 'dark'], ['dark', false, true, 'light'],
    [null, true, true, 'dark'],
  ]) {
    const dataset = {}, attributes = {}
    runInNewContext(script, {
      localStorage: { getItem(key) { assert.equal(key, 'jdmatch-theme'); if (blocked) throw new Error('Storage blocked'); return stored } },
      matchMedia(query) { assert.equal(query, '(prefers-color-scheme: dark)'); return { matches: systemDark } },
      document: { documentElement: { dataset }, querySelector: () => ({ setAttribute: (key, value) => { attributes[key] = value } }) },
    })
    assert.equal(dataset.theme, expected)
    assert.equal(attributes.content, expected === 'dark' ? '#121b17' : '#eef1ed')
  }
})
