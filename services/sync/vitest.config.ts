import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { pool } from '../../scripts/test-ends'

export default defineConfig({
  test: {
    fakeTimers,
    pool,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
