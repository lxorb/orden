import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({
  test: {
    fakeTimers,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
