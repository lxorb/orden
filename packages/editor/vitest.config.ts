import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { cached, pool } from '../../scripts/test-ends'

export default defineConfig({
  test: { fakeTimers, pool, ...cached, setupFiles: ['test/table-loaded.ts'], testTimeout: 60_000 },
})
