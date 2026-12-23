import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({
  test: {
    fakeTimers,
    include: ['src/lib/sync-client/test/walks/*.long.ts'],
    environment: 'node',
    setupFiles: ['test/invariants.ts', 'src/lib/backend-ports.ts', 'test/writes-open.ts'],
    testTimeout: 0,
  },
})
