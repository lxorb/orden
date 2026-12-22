import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/lib/sync-client/test/walks/*.long.ts'],
    environment: 'node',
    setupFiles: ['test/invariants.ts', 'src/lib/backend-ports.ts', 'test/writes-open.ts'],
    testTimeout: 0,
  },
})
