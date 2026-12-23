import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({
  test: {
    fakeTimers,
    include: ['test/**/*.drive.ts'],
    environment: 'node',
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
})
