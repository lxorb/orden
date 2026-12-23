import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({
  test: {
    fakeTimers,
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/seeded.ts'],
  },
})
