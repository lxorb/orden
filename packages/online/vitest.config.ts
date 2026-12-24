import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { pool } from '../../scripts/test-ends'

export default defineConfig({
  test: {
    fakeTimers,
    pool,
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/seeded.ts'],
  },
})
