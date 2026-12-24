import { defineConfig } from 'vitest/config'
import { endsWithin } from '../../../../scripts/test-ends'

export default defineConfig({
  test: { root: import.meta.dirname, include: ['*.ts'], exclude: ['*.config.ts'], pool: endsWithin(0.25) },
})
