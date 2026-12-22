import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const E2E = join(import.meta.dirname, 'e2e')
const DATED = '{activity,quick-add,time,todo,track,week}*.py'
test('a Todo or Track drive takes its days from the day it runs, or sets the clock it runs under', () => {
  const drives = globSync(DATED, { cwd: E2E })
  expect(drives).toContain('todos-repeat-devices.py')
  const passing = drives.filter((name) => {
    const drive = readFileSync(join(E2E, name), 'utf8')
    return /\b20\d\d-\d\d-\d\d\b/.test(drive) && !drive.includes('.clock.install(')
  })
  expect(passing).toEqual([])
})
