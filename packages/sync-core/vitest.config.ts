import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({
  test: {
    fakeTimers,
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    setupFiles: ['test/seeded.ts'],
  },
})
