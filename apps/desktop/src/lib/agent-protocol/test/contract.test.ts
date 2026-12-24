import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { AGENT_WINDOW_VERBS } from '../src/api'

const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('reaches no other file of the app, only the contracts and the crate', () => {
    const reached = readdirSync(SRC)
      .filter((name) => name.endsWith('.ts') && !name.includes('.test.'))
      .flatMap((name) =>
        [...readFileSync(join(SRC, name), 'utf8').matchAll(/from '([^']*)'/g)].map((found) => found[1]),
      )
    expect([...new Set(reached)].sort()).toEqual([
      '../../crate/src/api',
      './tools',
      './tools.json',
      './verbs',
      '@orden/contracts',
    ])
  })
})
describe('what an agent may do', () => {
  test('every window verb names the scope it needs, or none', () => {
    expect(AGENT_WINDOW_VERBS.list_notes).toBe('notes.read')
    expect(AGENT_WINDOW_VERBS.list_spaces).toBeNull()
    for (const verb of [
      'time_tracker',
      'time_blocks',
      'time_activities',
      'time_summary',
      'time_files',
      'time_settings',
    ]) {
      expect(AGENT_WINDOW_VERBS[verb], verb).toBe('time')
    }
  })
})
