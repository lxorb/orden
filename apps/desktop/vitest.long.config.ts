import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import shared from './vitest.config'

export default defineConfig({
  plugins: shared.plugins,
  define: shared.define,
  test: {
    fakeTimers,
    include: ['src/lib/**/*.long.ts'],
    environment: 'node',
    setupFiles: [
      'test/hashes.ts',
      'test/quick-random.ts',
      'test/invariants.ts',
      'src/lib/backend-ports.ts',
      'test/writes-open.ts',
    ],
    testTimeout: 0,
  },
})
