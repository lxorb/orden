import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ROOT } from './files'

test('only the built files, whose names change with their bytes, are kept by a browser for good', () => {
  const headers = readFileSync(join(ROOT, 'apps/desktop/public/_headers'), 'utf8')
  const rules = headers.split('\n').filter((line) => line.trim() && !line.startsWith('#'))
  expect(rules.map((line) => line.trim())).toEqual(['/assets/*', 'Cache-Control: public, max-age=31536000, immutable'])
  const worker = readFileSync(join(ROOT, 'services/sync/wrangler.jsonc'), 'utf8')
  expect(worker).toContain('"run_worker_first": ["/*", "!/assets/*"]')
})
