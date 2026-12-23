import { defineConfig } from 'vitest/config'
import shared from './vitest.config'

export default defineConfig({
  plugins: shared.plugins,
  define: shared.define,
  test: {
    include: ['src/**/*.drive.ts'],
    environment: 'node',
    setupFiles: ['test/invariants.ts', 'src/lib/backend-ports.ts', 'test/writes-open.ts'],
  },
})
