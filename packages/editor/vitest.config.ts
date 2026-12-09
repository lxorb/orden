import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { setupFiles: ['test/table-loaded.ts'], testTimeout: 60_000 } })
