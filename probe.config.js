import base from './eslint.config.js'
import { launder } from './scripts/probe-launder.mjs'

export default [
  ...base,
  {
    files: ['apps/desktop/src/**/*.{ts,svelte}', 'packages/**/*.{ts,svelte}'],
    ignores: ['**/*.test.ts', '**/test/**'],
    plugins: { probe: { rules: { launder } } },
    rules: { 'probe/launder': 'warn' },
  },
]
