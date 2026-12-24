import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { cached, pool } from '../../scripts/test-ends'

export default defineConfig({
  test: {
    fakeTimers,
    pool,
    ...cached,
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/seeded.ts'],
  },
})
