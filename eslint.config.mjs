import globals from 'globals'
import tseslint from 'typescript-eslint'

export default [
  { ignores: ['node_modules/**', 'dist/**', '.local/**', '.aws*/**', '.npm-cache/**', 'coverage/**', '.reference/**'] },
  { files: ['backend/**/*.mjs', 'shared/**/*.mjs', 'scripts/**/*.mjs', '*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    rules: { 'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-dupe-args': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-unsafe-finally': 'error', 'use-isnan': 'error', 'valid-typeof': 'error' } },
  { files: ['frontend/src/**/*.{ts,tsx}', 'shared/**/*.mts', 'backend/**/*.mts'],
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { '@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
      'no-dupe-keys': 'error', 'no-unreachable': 'error', 'use-isnan': 'error', 'valid-typeof': 'error' } },
]
