import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { pool } from '../../scripts/test-ends'

export default defineConfig({
  test: {
    fakeTimers,
    pool,
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    setupFiles: ['test/seeded.ts'],
  },
})
