import { defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'

export default defineConfig({ test: { fakeTimers, setupFiles: ['test/table-loaded.ts'], testTimeout: 60_000 } })
